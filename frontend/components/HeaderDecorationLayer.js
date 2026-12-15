import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';

const RESIZE_MODE = { cover: 'cover', contain: 'contain', stretch: 'stretch' };
const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value)));

// Decorates the purple home header with an image or a GIF set from the admin web.
// The layer stays behind the header content and never catches touches.
export default function HeaderDecorationLayer({ decoration }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const imageUrl = decoration?.imageUrl ? resolveAvatarUri(decoration.imageUrl, API_URL) : '';

  if (!imageUrl) return null;

  const opacity = clamp(decoration.opacity ?? 1, 0.05, 1);
  const resizeMode = RESIZE_MODE[decoration.fit] || 'cover';
  const isCover = decoration.displayMode !== 'custom';
  const measure = (event) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) => (
      Math.abs(current.width - width) > 1 || Math.abs(current.height - height) > 1
        ? { width, height }
        : current
    ));
  };

  let imageStyle = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
    opacity,
  };

  if (!isCover) {
    if (size.width < 1 || size.height < 1) {
      return (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          onLayout={measure}
        />
      );
    }
    const width = (clamp(decoration.widthPercent ?? 100, 5, 200) / 100) * size.width;
    const height = (clamp(decoration.heightPercent ?? 100, 5, 300) / 100) * size.height;
    const left = (size.width - width) / 2 + (clamp(decoration.offsetXPercent ?? 0, -100, 100) / 100) * size.width;
    const top = (size.height - height) / 2 + (clamp(decoration.offsetYPercent ?? 0, -100, 100) / 100) * size.height;
    const rotateDeg = clamp(decoration.rotateDeg ?? 0, -180, 180);
    imageStyle = {
      position: 'absolute',
      left,
      top,
      width,
      height,
      opacity,
      transform: [{ rotate: `${rotateDeg}deg` }],
    };
  }

  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      onLayout={measure}
    >
      <Image source={{ uri: imageUrl }} style={imageStyle} resizeMode={resizeMode} accessible={false} />
    </View>
  );
}
