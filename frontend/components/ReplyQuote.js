import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { resolveReplyPreview } from '../utils/messageReply';

/** Quoted-message block shown inside a reply bubble (bar + author + preview). */
export default function ReplyQuote({ replyTo, isOwn = false, accentColor = '#8B2FC9', t }) {
  if (!replyTo) return null;
  const senderName = String(replyTo.senderName || '').trim();
  const preview = resolveReplyPreview(replyTo, t);

  return (
    <View
      style={[
        styles.box,
        isOwn
          ? styles.boxOwn
          : { backgroundColor: `${accentColor}12`, borderColor: `${accentColor}2E` },
      ]}
    >
      <View style={[styles.accent, { backgroundColor: isOwn ? '#FFFFFF' : accentColor }]} />
      <View style={styles.copy}>
        <Text
          style={[styles.sender, isOwn ? styles.senderOwn : { color: accentColor }]}
          numberOfLines={1}
        >
          {senderName || t('replyingToYou', 'You')}
        </Text>
        <Text style={[styles.preview, isOwn && styles.previewOwn]} numberOfLines={3}>
          {preview}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
    maxWidth: '100%',
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: 10,
    marginBottom: 7,
    overflow: 'hidden',
  },
  boxOwn: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderColor: 'rgba(255,255,255,0.24)',
  },
  accent: {
    width: 3,
    borderRadius: 2,
  },
  copy: {
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '100%',
  },
  sender: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.1,
    marginBottom: 1,
  },
  senderOwn: {
    color: '#FFFFFF',
  },
  preview: {
    fontSize: 12.5,
    lineHeight: 17,
    color: '#4B4358',
  },
  previewOwn: {
    color: 'rgba(255,255,255,0.92)',
  },
});
