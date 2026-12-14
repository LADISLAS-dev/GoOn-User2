import { useCallback } from 'react';
import { StatusBar } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

/**
 * Couleur de la barre d'état liée à l'écran qui a le focus.
 * Sans cela, un écran à en-tête violet laisse la barre en blanc sur
 * les écrans clairs ouverts ensuite.
 */
export default function ScreenStatusBar({ light = false }) {
  useFocusEffect(
    useCallback(() => {
      StatusBar.setBarStyle(light ? 'light-content' : 'dark-content', true);
      return () => StatusBar.setBarStyle('dark-content', true);
    }, [light])
  );

  return null;
}
