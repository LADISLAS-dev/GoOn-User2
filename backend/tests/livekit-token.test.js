const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createLiveKitAccessToken,
  getLiveKitConfig,
  isValidRoomName,
  normalizeLiveKitUrl,
} = require('../services/livekitTokenService');

const ENV = {
  LIVEKIT_API_KEY: 'lk_test_key',
  LIVEKIT_API_SECRET: 'lk_test_secret',
  LIVEKIT_URL: 'https://goon-test.livekit.cloud',
};

test('LiveKit URL and room names are normalized and validated', () => {
  assert.equal(normalizeLiveKitUrl('https://goon.livekit.cloud/'), 'wss://goon.livekit.cloud');
  assert.equal(normalizeLiveKitUrl('wss://goon.livekit.cloud'), 'wss://goon.livekit.cloud');
  assert.equal(normalizeLiveKitUrl('not a url'), '');
  assert.equal(normalizeLiveKitUrl('ftp://goon.livekit.cloud'), '');
  assert.equal(isValidRoomName('goon-507f1f77bcf86cd799439011-ab12cd34'), true);
  assert.equal(isValidRoomName('Goon-ABC12345'), true);
  assert.equal(isValidRoomName('evil-room'), false);
  assert.equal(isValidRoomName('goon-'), false);
});

test('LiveKit configuration requires key, secret and URL', () => {
  assert.equal(getLiveKitConfig({}).configured, false);
  assert.equal(getLiveKitConfig({ LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's' }).configured, false);
  const config = getLiveKitConfig({ ...ENV, LIVEKIT_HOST: 'https://fallback.livekit.cloud' });
  assert.equal(config.configured, true);
  assert.equal(config.url, 'wss://goon-test.livekit.cloud');
  assert.equal(getLiveKitConfig({ ...ENV, LIVEKIT_URL: '' }).url, '');
});

test('LiveKit access token includes room grants and user identity', async () => {
  const calls = [];
  class FakeAccessToken {
    constructor(key, secret, options) {
      calls.push({ type: 'constructor', key, secret, options });
    }
    addGrant(grant) {
      calls.push({ type: 'grant', grant });
    }
    async toJwt() {
      return 'signed.jwt.token';
    }
  }

  const result = await createLiveKitAccessToken({
    identity: 'user-123',
    name: 'Ramp',
    roomName: 'Goon-507F1F77-AB12CD34',
    callType: 'audio',
    env: ENV,
    AccessTokenClass: FakeAccessToken,
  });

  assert.deepEqual(result, {
    token: 'signed.jwt.token',
    url: 'wss://goon-test.livekit.cloud',
    roomName: 'goon-507f1f77-ab12cd34',
    callType: 'audio',
  });
  assert.equal(calls[0].type, 'constructor');
  assert.equal(calls[0].key, ENV.LIVEKIT_API_KEY);
  assert.equal(calls[0].secret, ENV.LIVEKIT_API_SECRET);
  assert.equal(calls[0].options.identity, 'user-123');
  assert.equal(calls[0].options.name, 'Ramp');
  assert.equal(calls[0].options.ttl, '2h');
  assert.deepEqual(calls[1], {
    type: 'grant',
    grant: {
      roomJoin: true,
      room: 'goon-507f1f77-ab12cd34',
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    },
  });
});

test('LiveKit token rejects invalid input and missing configuration', async () => {
  await assert.rejects(
    createLiveKitAccessToken({ identity: 'u', roomName: 'bad room', env: ENV }),
    (error) => error.status === 400 && error.code === 'LIVEKIT_INVALID_ROOM'
  );
  await assert.rejects(
    createLiveKitAccessToken({ identity: '', roomName: 'goon-abc12345', env: ENV }),
    (error) => error.status === 400 && error.code === 'LIVEKIT_IDENTITY_REQUIRED'
  );
  await assert.rejects(
    createLiveKitAccessToken({ identity: 'u', roomName: 'goon-abc12345', env: {} }),
    (error) => error.status === 503 && error.code === 'LIVEKIT_NOT_CONFIGURED'
  );
});
