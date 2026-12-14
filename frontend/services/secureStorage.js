import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, hexToBytes, utf8ToBytes, bytesToUtf8 } from '@noble/ciphers/utils.js';

const KEY_NAME = 'goon.private-storage.key.v1';
const isPrivateKey = (key) => key === 'user' || key.startsWith('@goon:api-cache:') || key.startsWith('company_cache_') || key.startsWith('firebase:authUser:');

export function createSecureStorage({ storage, keyStore, randomBytes, isNative = true }) {
  const memory = new Map();
  let keyPromise;
  let writes = Promise.resolve();
  const enqueue = (operation) => {
    const result = writes.then(operation);
    writes = result.catch(() => {});
    return result;
  };
  const getKey = () => {
    if (!keyPromise) {
      keyPromise = (async () => {
        const saved = await keyStore.getItemAsync(KEY_NAME);
        if (/^[a-f0-9]{64}$/i.test(saved || '')) return hexToBytes(saved);
        const key = await randomBytes(32);
        await keyStore.setItemAsync(KEY_NAME, bytesToHex(key), { keychainAccessible: keyStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
        return key;
      })().catch((error) => { keyPromise = undefined; throw error; });
    }
    return keyPromise;
  };

  const secure = {
    setItem: (key, value) => enqueue(async () => {
      if (!isNative) { memory.set(key, value); await storage.removeItem(key); return; }
      const encryptionKey = await getKey();
      const nonce = await randomBytes(12);
      const data = gcm(encryptionKey, nonce, utf8ToBytes(key)).encrypt(utf8ToBytes(value));
      await storage.setItem(key, JSON.stringify({ encrypted: 1, nonce: bytesToHex(nonce), data: bytesToHex(data) }));
    }),
    getItem: async (key) => {
      await writes;
      if (!isNative) { await storage.removeItem(key); return memory.get(key) ?? null; }
      const raw = await storage.getItem(key);
      if (raw === null) return null;
      let envelope;
      try { envelope = JSON.parse(raw); } catch (_) { await secure.removeItem(key); return null; }
      if (envelope?.encrypted !== 1) {
        await secure.setItem(key, raw);
        return raw;
      }
      const encryptionKey = await getKey();
      try {
        return bytesToUtf8(gcm(encryptionKey, hexToBytes(envelope.nonce), utf8ToBytes(key)).decrypt(hexToBytes(envelope.data)));
      } catch (_) {
        await secure.removeItem(key);
        return null;
      }
    },
    removeItem: (key) => enqueue(async () => { memory.delete(key); await storage.removeItem(key); }),
    clearPrivateData: () => enqueue(async () => {
      memory.clear();
      const keys = (await storage.getAllKeys()).filter(isPrivateKey);
      if (keys.length) await storage.multiRemove(keys);
    }),
  };
  return secure;
}

const secureStorage = createSecureStorage({
  storage: AsyncStorage,
  keyStore: SecureStore,
  randomBytes: Crypto.getRandomBytesAsync,
  isNative: Platform.OS !== 'web',
});

export const profileStorage = {
  ...AsyncStorage,
  getItem: (key) => key === 'user' ? secureStorage.getItem(key) : AsyncStorage.getItem(key),
  setItem: (key, value) => key === 'user' ? secureStorage.setItem(key, value) : AsyncStorage.setItem(key, value),
  removeItem: (key) => key === 'user' ? secureStorage.removeItem(key) : AsyncStorage.removeItem(key),
};

export default secureStorage;