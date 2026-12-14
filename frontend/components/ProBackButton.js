import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';

export default function ProBackButton({ navigation, label = 'Retour', color = '#202823', style }) {
  const onPress = () => {
    if (navigation?.canGoBack?.()) navigation.goBack();
  };

  if (!navigation?.canGoBack?.()) return null;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      activeOpacity={0.75}
      onPress={onPress}
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      style={[{
        width: 40,
        height: 40,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#E8E4EC',
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
      }, style]}
    >
      <ArrowLeft size={20} color={color} />
    </TouchableOpacity>
  );
}
