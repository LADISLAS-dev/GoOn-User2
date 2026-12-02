import { Alert, Platform } from 'react-native';
import * as Location from 'expo-location';
import { getBusinessCoordinates } from './businessLocation';

export async function prepareCompanyAddressForSave({ address, previousAddress, existingCoordinates, confirmedCoordinates, isFrench }) {
  const text = String(address || '').trim();
  const confirmed = getBusinessCoordinates(confirmedCoordinates);
  if (!text || confirmed || (text === String(previousAddress || '').trim() && getBusinessCoordinates(existingCoordinates))) {
    return { address: text, coordinates: confirmed };
  }
  const result = await confirmCompanyAddress(text, isFrench);
  return result ? {
    address: result.address,
    coordinates: { latitude: result.latitude, longitude: result.longitude },
    locationFields: {
      neighborhood: result.neighborhood,
      city: result.city,
      state: result.state,
      country: result.country,
    },
  } : null;
}

export async function confirmCompanyAddress(address, isFrench) {
  const text = String(address || '').trim();
  const errorMessage = isFrench
    ? 'Adresse introuvable. Indiquez le numero, la rue, la ville, la region et le code postal.'
    : 'Address not found. Enter the street number, street, city, region and postal code.';
  if (!text || Platform.OS === 'web') throw new Error(errorMessage);

  if (Platform.OS === 'android') {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      throw new Error(isFrench ? 'Autorisez la localisation pour rechercher une adresse.' : 'Allow location access to search for an address.');
    }
  }

  const results = await Location.geocodeAsync(text);
  if (results.length !== 1) throw new Error(errorMessage);
  const { latitude, longitude } = results[0];
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new Error(errorMessage);
  const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
  if (!place || !(place.streetNumber || /\d/.test(String(place.name || ''))) || !place.street || !place.city) {
    throw new Error(errorMessage);
  }
  const street = place.streetNumber
    ? [place.streetNumber, place.street].join(' ')
    : String(place.name).trim();
  const formatted = [...new Set([street, place.city, place.region, place.postalCode, place.country].filter(Boolean))].join(', ');

  const locationFields = {
    neighborhood: String(place.district || place.subregion || place.suburb || '').trim(),
    city: String(place.city || '').trim(),
    state: String(place.region || '').trim(),
    country: String(place.country || '').trim(),
  };

  return new Promise((resolve) => {
    Alert.alert(
      isFrench ? 'Confirmer l’adresse' : 'Confirm address',
      formatted,
      [
        { text: isFrench ? 'Annuler' : 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        { text: isFrench ? 'Confirmer' : 'Confirm', onPress: () => resolve({ latitude, longitude, address: formatted, ...locationFields }) },
      ],
      { cancelable: false },
    );
  });
}