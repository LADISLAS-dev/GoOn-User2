import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildVideoHtml({ uri, contentFit, muted, looping, autoPlay, controls }) {
  const fit = contentFit === 'cover' ? 'cover' : 'contain';
  const escapedUri = escapeHtml(uri);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}video{width:100%;height:100%;object-fit:${fit};background:#000;display:block}</style></head><body><video id="goon-video" src="${escapedUri}" playsinline webkit-playsinline preload="metadata" ${controls ? 'controls' : ''} ${looping ? 'loop' : ''}></video><script>(function(){var v=document.getElementById('goon-video');window.__goonVideo={setMuted:function(m){v.muted=!!m;},setActive:function(active,autoplay){if(active&&autoplay){var p=v.play();if(p&&p.catch)p.catch(function(){});}else{v.pause();}}};v.muted=${muted ? 'true' : 'false'};v.addEventListener('loadedmetadata',function(){if(${autoPlay ? 'true' : 'false'}){var p=v.play();if(p&&p.catch)p.catch(function(){});}});})();</script></body></html>`;
}

export default function FallbackVideoPlayer({
  uri,
  style,
  contentFit = 'contain',
  muted = true,
  looping = true,
  autoPlay = true,
  controls = false,
  isActive = true,
  pointerEvents,
}) {
  const webViewRef = useRef(null);
  const [ready, setReady] = useState(false);
  const initialMuted = useRef(muted).current;
  const initialActive = useRef(Boolean(autoPlay && isActive)).current;
  const initialControls = useRef(controls).current;

  const html = useMemo(() => buildVideoHtml({
    uri,
    contentFit,
    muted: initialMuted,
    looping,
    autoPlay: initialActive,
    controls: initialControls,
  }), [uri, contentFit, looping, initialMuted, initialActive, initialControls]);

  const runScript = (script) => {
    try {
      webViewRef.current?.injectJavaScript(`${script}; true;`);
    } catch (_) {
      // The WebView can be gone while a modal closes.
    }
  };

  useEffect(() => {
    if (!ready) return;
    runScript(`window.__goonVideo && window.__goonVideo.setMuted(${muted ? 'true' : 'false'})`);
  }, [muted, ready]);

  useEffect(() => {
    if (!ready) return;
    runScript(`window.__goonVideo && window.__goonVideo.setActive(${isActive ? 'true' : 'false'}, ${autoPlay ? 'true' : 'false'})`);
  }, [autoPlay, isActive, ready]);

  if (!uri) return null;

  return (
    <View style={[styles.container, style]} pointerEvents={pointerEvents}>
      <WebView
        ref={webViewRef}
        source={{ html }}
        style={styles.webview}
        originWhitelist={['*']}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        javaScriptEnabled
        domStorageEnabled={false}
        scrollEnabled={false}
        bounces={false}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        setSupportMultipleWindows={false}
        onLoadEnd={() => setReady(true)}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden', backgroundColor: '#000000' },
  webview: { flex: 1, backgroundColor: '#000000' },
});
