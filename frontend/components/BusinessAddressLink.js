import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { MapPin } from 'lucide-react-native';

export default function BusinessAddressLink({ address, onPress, isFrench, style, textStyle, iconColor, iconSize = 14 }) {
  if (!address) return null;
  return (
    <TouchableOpacity
      style={style}
      disabled={!onPress}
      onPress={(event) => { event?.stopPropagation?.(); onPress?.(); }}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${address}, ${isFrench ? 'Voir l’itinéraire' : 'View directions'}`}
    >
      <MapPin size={iconSize} color={iconColor} />
      <Text style={textStyle} numberOfLines={1}>{address}</Text>
    </TouchableOpacity>
  );
}