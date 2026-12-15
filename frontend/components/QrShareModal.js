import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Check, Copy, Share2, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';

const ACCENT = '#8B2FC9';
const INK = '#211A2E';
const MUTED = '#6E667C';

export default function QrShareModal({ visible, title, subtitle, hint, qrImageUrl, shareUrl, shareMessage, onClose }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const copy = isFrench
    ? {
        defaultTitle: 'QR code',
        defaultHint: 'Scannez ce code avec l’appareil photo du téléphone.',
        loading: 'Chargement du QR code...',
        error: 'Impossible de charger le QR code.',
        retry: 'Réessayer',
        linkLabel: 'Lien à partager',
        copyLink: 'Copier le lien',
        copied: 'Lien copié',
        share: 'Partager',
        close: 'Fermer',
      }
    : {
        defaultTitle: 'QR code',
        defaultHint: 'Scan this code with your phone camera.',
        loading: 'Loading QR code...',
        error: 'Unable to load the QR code.',
        retry: 'Retry',
        linkLabel: 'Share link',
        copyLink: 'Copy link',
        copied: 'Link copied',
        share: 'Share',
        close: 'Close',
      };
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    if (!visible) return;
    setCopied(false);
    setFailed(false);
    setLoading(true);
    setReloadKey((key) => key + 1);
  }, [visible, qrImageUrl]);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const copyLink = useCallback(async () => {
    if (!shareUrl) return;
    try {
      await Clipboard.setStringAsync(shareUrl);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 1800);
    } catch (_) {}
  }, [shareUrl]);

  const share = useCallback(async () => {
    if (!shareUrl) return;
    try {
      await Share.share({ message: shareMessage || shareUrl, title: title || copy.defaultTitle });
    } catch (_) {}
  }, [shareMessage, shareUrl, title, copy.defaultTitle]);

  const retry = () => {
    setFailed(false);
    setLoading(true);
    setReloadKey((key) => key + 1);
  };

  return (
    <Modal visible={Boolean(visible)} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={copy.close} />
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>{title || copy.defaultTitle}</Text>
              {subtitle ? <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text> : null}
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={10} accessibilityRole="button" accessibilityLabel={copy.close}>
              <X size={18} color={MUTED} strokeWidth={2.3} />
            </Pressable>
          </View>

          <Text style={styles.hint}>{hint || copy.defaultHint}</Text>

          <View style={styles.qrFrame}>
            {qrImageUrl ? (
              <Image
                key={`${qrImageUrl}-${reloadKey}`}
                source={{ uri: qrImageUrl }}
                style={styles.qrImage}
                resizeMode="contain"
                onLoadStart={() => { setLoading(true); setFailed(false); }}
                onLoadEnd={() => setLoading(false)}
                onError={() => { setLoading(false); setFailed(true); }}
              />
            ) : null}
            {loading && !failed ? (
              <View style={styles.qrOverlay}>
                <ActivityIndicator color={ACCENT} />
                <Text style={styles.overlayText}>{copy.loading}</Text>
              </View>
            ) : null}
            {failed ? (
              <View style={styles.qrOverlay}>
                <Text style={styles.errorText}>{copy.error}</Text>
                <Pressable style={styles.retryBtn} onPress={retry} accessibilityRole="button" accessibilityLabel={copy.retry}>
                  <Text style={styles.retryText}>{copy.retry}</Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          {shareUrl ? (
            <View style={styles.linkBox}>
              <Text style={styles.linkLabel}>{copy.linkLabel}</Text>
              <Text style={styles.linkText} numberOfLines={1} selectable>{shareUrl}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [styles.actionBtn, styles.secondaryBtn, pressed && styles.pressed]}
              onPress={copyLink}
              accessibilityRole="button"
              accessibilityLabel={copy.copyLink}
            >
              {copied ? <Check size={16} color="#0E9F6E" strokeWidth={2.4} /> : <Copy size={16} color={ACCENT} strokeWidth={2.3} />}
              <Text style={[styles.secondaryText, copied && styles.copiedText]}>{copied ? copy.copied : copy.copyLink}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.actionBtn, styles.primaryBtn, pressed && styles.pressed]}
              onPress={share}
              accessibilityRole="button"
              accessibilityLabel={copy.share}
            >
              <Share2 size={16} color="#FFFFFF" strokeWidth={2.3} />
              <Text style={styles.primaryText}>{copy.share}</Text>
            </Pressable>
          </View>

          <Pressable
            style={({ pressed }) => [styles.closeFullBtn, pressed && styles.pressed]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={copy.close}
          >
            <Text style={styles.closeFullText}>{copy.close}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(17, 10, 27, 0.52)' },
  card: { width: '100%', maxWidth: 390, backgroundColor: '#FFFFFF', borderRadius: 26, padding: 18, shadowColor: '#160A24', shadowOpacity: 0.22, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 20 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { color: INK, fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
  subtitle: { color: MUTED, fontSize: 13, lineHeight: 18, marginTop: 3, fontWeight: '600' },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4F1F8' },
  hint: { color: MUTED, fontSize: 12.5, lineHeight: 18, marginTop: 10 },
  qrFrame: { alignSelf: 'center', width: 230, height: 230, alignItems: 'center', justifyContent: 'center', marginTop: 14, borderRadius: 22, borderWidth: 1, borderColor: '#EFEAF6', backgroundColor: '#FFFFFF', overflow: 'hidden' },
  qrImage: { width: 218, height: 218 },
  qrOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#FAF8FD', padding: 16 },
  overlayText: { color: MUTED, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  errorText: { color: '#D92D20', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  retryBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: '#F1E8FD' },
  retryText: { color: ACCENT, fontSize: 12, fontWeight: '800' },
  linkBox: { marginTop: 14, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: '#F8F6FC', borderWidth: 1, borderColor: '#EFEAF6' },
  linkLabel: { color: MUTED, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  linkText: { color: '#3D3550', fontSize: 12, marginTop: 3, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  actionBtn: { flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 14, paddingHorizontal: 10 },
  secondaryBtn: { backgroundColor: '#F7F2FE', borderWidth: 1, borderColor: '#E8DCFA' },
  primaryBtn: { backgroundColor: ACCENT },
  secondaryText: { color: ACCENT, fontSize: 13, fontWeight: '800' },
  copiedText: { color: '#0E9F6E' },
  primaryText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  closeFullBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 14, backgroundColor: '#F4F1F8' },
  closeFullText: { color: '#4A4358', fontSize: 14, fontWeight: '800' },
  pressed: { opacity: 0.78 },
});
