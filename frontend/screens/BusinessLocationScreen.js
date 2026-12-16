import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Platform, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { ArrowLeft, ArrowUpRight, Bike, Car, Footprints, LocateFixed, MapPin, Navigation, TrainFront } from 'lucide-react-native';
import * as Location from 'expo-location';
import MarketplaceMapView from '../components/MarketplaceMapView';
import BusinessLogo from '../components/BusinessLogo';
import { useLanguage } from '../context/LanguageContext';
import { getCompanyById, getNearbyCompanies } from '../services/api';
import { acceptRouteSharing, getEstimatedRoutePreview, getRoutePreview, getRoutingServiceUrl, hasRouteSharingConsent } from '../services/routeService';
import { getBusinessCoordinates, getBusinessDirectionsUrl, getBusinessMapRegion, getBusinessMapsUrl, getDistanceKm, shouldUpdateViewerPosition } from '../utils/businessLocation';

function formatDistance(distanceKm, isFrench) {
  const locale = isFrench ? 'fr-FR' : 'en-US';
  if (distanceKm < 1) return `${new Intl.NumberFormat(locale).format(Math.round(distanceKm * 1000 / 10) * 10)} m`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(distanceKm)} km`;
}

function formatDuration(seconds, isFrench) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (!hours) return `${minutes} min`;
  return remainingMinutes ? `${hours} h ${remainingMinutes} min` : `${hours} h`;
}

const EMPTY_ROUTE = [];

export default function BusinessLocationScreen({ route, navigation }) {
  const { activeLanguage } = useLanguage();
  const isFocused = useIsFocused();
  const isFrench = activeLanguage === 'fr';
  const companyId = String(route?.params?.companyId || '');
  const [company, setCompany] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [viewerCoordinates, setViewerCoordinates] = useState(null);
  const [locationState, setLocationState] = useState('loading');
  const [nearbyCompanies, setNearbyCompanies] = useState([]);
  const [nearbyState, setNearbyState] = useState('idle');
  const [nearbyRetry, setNearbyRetry] = useState(0);
  const [travelMode, setTravelMode] = useState('driving');
  const [routePreview, setRoutePreview] = useState(null);
  const [routeState, setRouteState] = useState('idle');
  const [routeError, setRouteError] = useState('');
  const [routeConsent, setRouteConsent] = useState(() => hasRouteSharingConsent() ? 'accepted' : 'unknown');
  const [routeRetry, setRouteRetry] = useState(0);
  const [appState, setAppState] = useState(AppState.currentState);
  const locationRequestId = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener('change', setAppState);
    return () => { mounted.current = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    setCompany(null);
    getCompanyById(companyId)
      .then((result) => { if (active) setCompany(result); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [companyId]);

  const locateViewer = useCallback(async (requestPermission = false) => {
    const requestId = ++locationRequestId.current;
    setLocationState('loading');
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (permission.status !== 'granted' && requestPermission) {
        if (permission.canAskAgain === false && Platform.OS !== 'web') {
          await Linking.openSettings();
        } else {
          permission = await Location.requestForegroundPermissionsAsync();
        }
      }
      if (requestId !== locationRequestId.current) return;
      if (permission.status !== 'granted') {
        setViewerCoordinates(null);
        setLocationState('permission');
        return;
      }
      const lastKnown = Platform.OS === 'web' ? null : await Location.getLastKnownPositionAsync({ maxAge: 60 * 1000, requiredAccuracy: 100 }).catch(() => null);
      const position = lastKnown || await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (requestId !== locationRequestId.current) return;
      const viewer = getBusinessCoordinates(position?.coords);
      setViewerCoordinates(viewer);
      setLocationState(viewer ? 'ready' : 'unavailable');
    } catch (_) {
      if (requestId === locationRequestId.current) {
        setViewerCoordinates(null);
        setLocationState('unavailable');
      }
    }
  }, []);

  useEffect(() => {
    setViewerCoordinates(null);
    if (company) locateViewer();
    return () => { locationRequestId.current += 1; };
  }, [company, locateViewer]);

  useEffect(() => {
    if (!isFocused || appState !== 'active' || locationState !== 'ready' || Platform.OS === 'web') return undefined;
    let active = true;
    let subscription;
    Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 100, timeInterval: 30000 }, (position) => {
      const next = getBusinessCoordinates(position?.coords);
      if (!next) return;
      setViewerCoordinates((previous) => shouldUpdateViewerPosition(previous, position.coords) ? next : previous);
    }).then((watcher) => {
      if (active) subscription = watcher;
      else watcher.remove();
    }).catch(() => {});
    return () => { active = false; subscription?.remove(); };
  }, [appState, isFocused, locationState]);

  useEffect(() => {
    let active = true;
    setNearbyCompanies([]);
    if (!viewerCoordinates) {
      setNearbyState('idle');
      return () => { active = false; };
    }
    setNearbyState('loading');
    getNearbyCompanies(viewerCoordinates)
      .then((rows) => {
        if (!active) return;
        setNearbyCompanies(rows.filter((item) => String(item._id) !== companyId
          && getBusinessCoordinates(item) && Number.isFinite(item.distanceKm) && item.distanceKm >= 0));
        setNearbyState('ready');
      })
      .catch(() => { if (active) setNearbyState('error'); });
    return () => { active = false; };
  }, [companyId, nearbyRetry, viewerCoordinates]);

  const coordinates = String(company?._id || '') === companyId ? getBusinessCoordinates(company) : null;
  const hasCoordinates = Boolean(coordinates);
  const address = String(company?.location || '').trim();
  const region = getBusinessMapRegion(coordinates, viewerCoordinates);
  const distanceKm = getDistanceKm(viewerCoordinates, coordinates);
  const distanceLabel = distanceKm === null ? '' : formatDistance(distanceKm, isFrench);
  const mapListings = [
    ...(coordinates ? [{ _id: companyId, title: company?.name || '', logo: company?.logo, location: address, coordinates, isPrimary: true }] : []),
    ...nearbyCompanies.map((item) => ({
      _id: String(item._id),
      title: item.name || '',
      logo: item.logo,
      category: isFrench ? `À ${formatDistance(item.distanceKm, isFrench)} de vous` : `${formatDistance(item.distanceKm, isFrench)} away`,
      coordinates: getBusinessCoordinates(item),
    })),
  ];

  const requestRouteConsent = () => {
    setRouteConsent('pending');
    Alert.alert(
      isFrench ? 'Calcul automatique des trajets' : 'Automatic route calculation',
      isFrench
        ? 'Votre position et la destination seront envoyées au service Valhalla pour calculer les trajets pendant cette session. En développement, ce service gratuit est une démonstration sans garantie de disponibilité.'
        : 'Your location and destination will be sent to the Valhalla service to calculate routes during this session. In development, this free service is a demo without a reliability guarantee.',
      [
        { text: isFrench ? 'Pas maintenant' : 'Not now', style: 'cancel', onPress: () => { if (mounted.current) setRouteConsent('denied'); } },
        { text: isFrench ? 'Autoriser' : 'Allow', onPress: () => { acceptRouteSharing(); if (mounted.current) setRouteConsent('accepted'); } },
      ],
      { cancelable: false },
    );
  };

  useEffect(() => {
    if (!isFocused || appState !== 'active' || !hasCoordinates || !viewerCoordinates) return;
    if (hasRouteSharingConsent()) {
      if (routeConsent !== 'accepted') setRouteConsent('accepted');
    } else if (routeConsent === 'unknown' && getRoutingServiceUrl()) {
      requestRouteConsent();
    }
  }, [isFocused, appState, hasCoordinates, viewerCoordinates, routeConsent, isFrench]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setRoutePreview(null);
    setRouteError('');
    if (!isFocused || appState !== 'active' || !hasCoordinates || !viewerCoordinates) {
      setRouteState('idle');
      return () => { active = false; controller.abort(); };
    }
    const routingUrl = getRoutingServiceUrl();
    if (!routingUrl || routeConsent === 'denied') {
      try {
        setRoutePreview(getEstimatedRoutePreview(viewerCoordinates, coordinates, travelMode));
        setRouteError(routingUrl ? '' : 'LOCAL_ESTIMATE');
        setRouteState('ready');
      } catch (_) {
        setRouteError('ROUTING_UNAVAILABLE');
        setRouteState('error');
      }
      return () => { active = false; controller.abort(); };
    }
    if (routeConsent !== 'accepted') {
      setRouteState('idle');
      return () => { active = false; controller.abort(); };
    }
    setRouteState('loading');
    getRoutePreview(viewerCoordinates, coordinates, travelMode, { signal: controller.signal })
      .then((result) => { if (active) { setRoutePreview(result); setRouteError(''); setRouteState('ready'); } })
      .catch((failure) => {
        if (!active) return;
        const code = failure?.code || 'ROUTING_UNAVAILABLE';
        if (['NO_ROUTE', 'DISTANCE_EXCEEDED'].includes(code)) {
          setRouteError(code);
          setRouteState('error');
          return;
        }
        try {
          setRoutePreview(getEstimatedRoutePreview(viewerCoordinates, coordinates, travelMode));
          setRouteError('ESTIMATED_FALLBACK');
          setRouteState('ready');
        } catch (_) {
          setRouteError(code);
          setRouteState('error');
        }
      });
    return () => { active = false; controller.abort(); };
  }, [isFocused, appState, companyId, company?.latitude, company?.longitude, viewerCoordinates?.latitude, viewerCoordinates?.longitude, travelMode, routeConsent, routeRetry]);

  const openMaps = async () => {
    const url = getBusinessMapsUrl(company, Platform.OS);
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch (openError) {
      Alert.alert(isFrench ? 'Carte indisponible' : 'Map unavailable', isFrench ? 'Impossible d’ouvrir l’application de cartes.' : 'Unable to open the maps application.');
    }
  };

  const openDirections = async () => {
    const url = getBusinessDirectionsUrl(company, travelMode);
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch (_) {
      Alert.alert(isFrench ? 'Itinéraire indisponible' : 'Directions unavailable', isFrench ? 'Impossible d’ouvrir Google Maps.' : 'Unable to open Google Maps.');
    }
  };

  const travelModes = [
    { key: 'driving', Icon: Car, label: isFrench ? 'Voiture' : 'Drive' },
    { key: 'bicycling', Icon: Bike, label: isFrench ? 'Vélo' : 'Bike' },
    { key: 'walking', Icon: Footprints, label: isFrench ? 'À pied' : 'Walk' },
    { key: 'transit', Icon: TrainFront, label: isFrench ? 'Transports' : 'Transit' },
  ];

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour' : 'Back'}><ArrowLeft size={21} color="#19171D" /></TouchableOpacity>
        <Text style={styles.headerTitle}>{isFrench ? 'Localisation' : 'Location'}</Text>
        <View style={styles.headerSpacer} />
      </View>
      {loading ? <View style={styles.center}><ActivityIndicator color="#8B2FC9" /></View> : error || !company ? (
        <View style={styles.center}><Text style={styles.emptyTitle}>{isFrench ? 'Localisation indisponible' : 'Location unavailable'}</Text><Text style={styles.emptyText}>{isFrench ? 'Impossible de charger cette entreprise.' : 'Unable to load this business.'}</Text></View>
      ) : (
        <>
          <View style={styles.mapArea}>
            <MarketplaceMapView region={region} listings={mapListings} viewerCoordinates={viewerCoordinates} viewerLabel={isFrench ? 'Votre position' : 'Your location'} routeCoordinates={routePreview?.coordinates || EMPTY_ROUTE} showBusinessIdentity fitMarkers openListingLabel={isFrench ? 'Voir la localisation' : 'View location'} onSelect={(listing) => {
              if (!listing?._id) return;
              if (String(listing._id) === companyId) navigation.navigate('MainTabs', { screen: 'CompanyHome', params: { screen: 'CompanyOverview', params: { companyId } } });
              else navigation.push('BusinessLocation', { companyId: String(listing._id) });
            }} />
            {routePreview ? (
              <View style={styles.routeAttribution}>
                <Text style={styles.routeAttributionText}>{routePreview.estimated
                  ? (isFrench ? '© OpenStreetMap · Estimation directe' : '© OpenStreetMap · Direct estimate')
                  : '© OpenStreetMap contributors · Valhalla'}</Text>
              </View>
            ) : null}
            {!hasCoordinates ? (
              <View style={styles.mapNotice} pointerEvents="none">
                <MapPin size={18} color="#9A5B00" />
                <Text style={styles.mapNoticeText}>{viewerCoordinates
                  ? (isFrench ? 'Position de l’entreprise non vérifiée. La carte montre votre zone.' : 'Business location not verified. The map shows your area.')
                  : (isFrench ? 'Position de l’entreprise non vérifiée. La carte n’est pas centrée sur cette entreprise.' : 'Business location not verified. The map is not centered on this business.')}</Text>
              </View>
            ) : null}
          </View>
          <ScrollView style={styles.lower} contentContainerStyle={styles.lowerContent} showsVerticalScrollIndicator={false}>
          <View style={styles.details}>
            <View style={styles.businessRow}>
              <BusinessLogo logo={company.logo} name={company.name} size={48} />
              <View style={styles.businessCopy}>
                <Text style={styles.name} numberOfLines={2}>{company.name || (isFrench ? 'Entreprise' : 'Business')}</Text>
                <Text style={styles.address} numberOfLines={2}>{address || (isFrench ? 'Adresse non renseignée' : 'No address provided')}</Text>
              </View>
            </View>
            {!hasCoordinates ? (
              <Text style={styles.distanceUnavailable}>{isFrench ? 'Distance indisponible : position de l’entreprise non confirmée.' : 'Distance unavailable: business location is not verified.'}</Text>
            ) : distanceKm !== null ? (
              <View style={styles.distanceRow}>
                <LocateFixed size={16} color="#6A1FA0" />
                <Text style={styles.distanceText}>{isFrench ? `À ${distanceLabel} de vous` : `${distanceLabel} away`}</Text>
              </View>
            ) : locationState === 'loading' ? (
              <Text style={styles.distanceUnavailable}>{isFrench ? 'Calcul de la distance...' : 'Calculating distance...'}</Text>
            ) : (
              <TouchableOpacity style={styles.locationAction} onPress={() => locateViewer(true)} accessibilityRole="button">
                <LocateFixed size={16} color="#6A1FA0" />
                <Text style={styles.locationActionText}>{locationState === 'permission'
                  ? (isFrench ? 'Activer la localisation pour voir la distance' : 'Enable location to see distance')
                  : (isFrench ? 'Réessayer la localisation' : 'Retry location')}</Text>
              </TouchableOpacity>
            )}
            {routePreview ? (
              <>
                <View style={styles.routeSummary}>
                  <Text style={styles.routeDuration}>{formatDuration(routePreview.durationSeconds, isFrench)}</Text>
                  <Text style={styles.routeDistance}>{formatDistance(routePreview.distanceMeters / 1000, isFrench)} · {routePreview.estimated
                    ? (isFrench ? 'Estimation directe' : 'Direct estimate')
                    : (isFrench ? 'Estimation' : 'Estimated')}</Text>
                </View>
                {routePreview.estimated && routeError === 'ESTIMATED_FALLBACK' ? (
                  <Text style={styles.routeCaption}>{isFrench
                    ? 'Le service d’itinéraire ne répond pas. Une estimation directe est affichée.'
                    : 'The routing service did not respond. A direct estimate is shown.'}</Text>
                ) : null}
              </>
            ) : routeState === 'loading' ? (
              <View style={styles.routeSummary}><ActivityIndicator size="small" color="#8B2FC9" /><Text style={styles.routeDistance}>{isFrench ? 'Calcul de l’itinéraire...' : 'Calculating route...'}</Text></View>
            ) : routeState === 'error' ? (
              <Text style={styles.routeError}>{routeError === 'NO_ROUTE'
                ? (isFrench ? 'Aucun trajet disponible pour ce mode.' : 'No route available for this mode.')
                : routeError === 'DISTANCE_EXCEEDED'
                  ? (isFrench ? 'Ce trajet dépasse la limite du service gratuit. Ouvrez Google Maps.' : 'This route exceeds the free service limit. Open Google Maps.')
                : (isFrench ? 'Calcul indisponible. Vous pouvez ouvrir Google Maps.' : 'Route calculation unavailable. You can open Google Maps.')}</Text>
            ) : null}
            {hasCoordinates ? (
              <View style={styles.travelModes} accessibilityRole="radiogroup" accessibilityLabel={isFrench ? 'Mode de déplacement' : 'Travel mode'}>
                {travelModes.map(({ key, Icon, label }) => {
                  const selected = travelMode === key;
                  return (
                    <TouchableOpacity key={key} style={[styles.travelMode, selected && styles.travelModeSelected]} onPress={() => setTravelMode(key)} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={label}>
                      <Icon size={17} color={selected ? '#6A1FA0' : '#68636F'} />
                      <Text style={[styles.travelModeText, selected && styles.travelModeTextSelected]} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
            {hasCoordinates && routeConsent === 'denied' && getRoutingServiceUrl() && Platform.OS !== 'web' ? (
              <TouchableOpacity style={styles.previewButton} onPress={requestRouteConsent} accessibilityRole="button"><Text style={styles.previewButtonText}>{isFrench ? 'Autoriser le calcul du trajet' : 'Allow route calculation'}</Text></TouchableOpacity>
            ) : hasCoordinates && ((routeState === 'error' && !['NO_ROUTE', 'DISTANCE_EXCEEDED'].includes(routeError)) || (routeState === 'ready' && routePreview?.estimated && routeError === 'ESTIMATED_FALLBACK' && getRoutingServiceUrl() && routeConsent === 'accepted')) ? (
              <TouchableOpacity style={styles.previewButton} onPress={() => setRouteRetry((value) => value + 1)} accessibilityRole="button"><Text style={styles.previewButtonText}>{isFrench ? 'Réessayer' : 'Retry'}</Text></TouchableOpacity>
            ) : null}
            {address || hasCoordinates ? (
              <TouchableOpacity style={styles.primary} onPress={hasCoordinates ? openDirections : openMaps} accessibilityRole="button">
                <Navigation size={17} color="#FFFFFF" />
                <Text style={styles.primaryText}>{hasCoordinates ? (isFrench ? 'Itinéraire dans Google Maps' : 'Directions in Google Maps') : (isFrench ? 'Rechercher cette adresse' : 'Search this address')}</Text>
                <ArrowUpRight size={16} color="#FFFFFF" />
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={styles.nearbySection}>
            <View style={styles.nearbyHeading}>
              <Text style={styles.nearbyTitle}>{isFrench ? 'Autour de vous' : 'Near you'}</Text>
              <Text style={styles.nearbyRadius}>{isFrench ? '5 km · À vol d’oiseau' : '5 km · Straight-line distance'}</Text>
            </View>
            {nearbyState === 'loading' ? <ActivityIndicator size="small" color="#8B2FC9" style={styles.nearbyIndicator} />
              : nearbyState === 'error' ? (
                <TouchableOpacity onPress={() => setNearbyRetry((value) => value + 1)} style={styles.nearbyMessage} accessibilityRole="button"><Text style={styles.locationActionText}>{isFrench ? 'Impossible de charger. Réessayer' : 'Unable to load. Retry'}</Text></TouchableOpacity>
              ) : !viewerCoordinates ? (
                <TouchableOpacity onPress={() => locateViewer(true)} style={styles.nearbyMessage} disabled={locationState === 'loading'} accessibilityRole="button"><Text style={styles.locationActionText}>{locationState === 'loading' ? (isFrench ? 'Recherche de votre position...' : 'Finding your location...') : (isFrench ? 'Activer la localisation' : 'Enable location')}</Text></TouchableOpacity>
              ) : nearbyCompanies.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.nearbyList}>
                  {nearbyCompanies.map((item) => (
                    <TouchableOpacity key={String(item._id)} style={styles.nearbyItem} onPress={() => navigation.push('BusinessLocation', { companyId: String(item._id) })} accessibilityRole="button" accessibilityLabel={`${item.name || ''}, ${formatDistance(item.distanceKm, isFrench)}`}>
                      <BusinessLogo logo={item.logo} name={item.name} size={36} />
                      <View style={styles.nearbyCopy}>
                        <Text style={styles.nearbyName} numberOfLines={2}>{item.name || (isFrench ? 'Entreprise' : 'Business')}</Text>
                        <Text style={styles.nearbyDistance}>{formatDistance(item.distanceKm, isFrench)}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : <Text style={styles.nearbyEmpty}>{isFrench ? 'Aucune autre entreprise localisée à proximité.' : 'No other located businesses nearby.'}</Text>}
          </View>
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FFFFFF' },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#E3E0E7' },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#19171D' },
  headerSpacer: { width: 44 },
  mapArea: { flex: 1, minHeight: 180, backgroundColor: '#F0EEF2' },
  lower: { flexGrow: 0, flexShrink: 1, backgroundColor: '#FFFFFF' },
  lowerContent: { paddingBottom: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  mapNotice: { position: 'absolute', top: 16, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 8, backgroundColor: '#FFF4E4', borderWidth: 1, borderColor: '#E8D2AF' },
  mapNoticeText: { flex: 1, color: '#794900', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  emptyTitle: { color: '#19171D', fontWeight: '700', fontSize: 17, textAlign: 'center' },
  emptyText: { color: '#68636F', fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 8 },
  nearbySection: { paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderTopColor: '#E3E0E7', backgroundColor: '#FFFFFF', marginTop: 4 },
  nearbyHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4, paddingHorizontal: 20 },
  nearbyTitle: { color: '#19171D', fontSize: 14, fontWeight: '700' },
  nearbyRadius: { color: '#68636F', fontSize: 11 },
  nearbyList: { paddingHorizontal: 20, paddingTop: 10, gap: 8 },
  nearbyItem: { width: 190, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: '#E3E0E7', backgroundColor: '#F6F5F7' },
  nearbyCopy: { flex: 1, minWidth: 0 },
  nearbyName: { color: '#19171D', fontSize: 12, fontWeight: '700' },
  nearbyDistance: { color: '#6A1FA0', fontSize: 12, fontWeight: '700', marginTop: 4 },
  nearbyIndicator: { marginTop: 10 },
  nearbyMessage: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 20 },
  nearbyEmpty: { color: '#68636F', fontSize: 12, lineHeight: 17, paddingHorizontal: 20, paddingTop: 8 },
  details: { padding: 20, borderTopWidth: 1, borderTopColor: '#E3E0E7', backgroundColor: '#FFFFFF' },
  businessRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 18 },
  businessCopy: { flex: 1 },
  name: { color: '#19171D', fontSize: 17, fontWeight: '700' },
  address: { color: '#68636F', fontSize: 14, lineHeight: 20, marginTop: 4 },
  distanceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, marginBottom: 16 },
  distanceText: { color: '#19171D', fontSize: 13, fontWeight: '700' },
  distanceCaption: { color: '#68636F', fontSize: 12 },
  distanceUnavailable: { color: '#68636F', fontSize: 12, lineHeight: 18, marginBottom: 16 },
  locationAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  locationActionText: { color: '#6A1FA0', fontSize: 13, fontWeight: '700', flexShrink: 1 },
  routeAttribution: { position: 'absolute', right: 8, bottom: 8, paddingHorizontal: 6, paddingVertical: 3, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 4 },
  routeAttributionText: { color: '#343039', fontSize: 10 },
  routeSummary: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  routeDuration: { color: '#19171D', fontSize: 17, fontWeight: '800' },
  routeDistance: { color: '#68636F', fontSize: 12 },
  routeError: { color: '#9A5B00', fontSize: 12, lineHeight: 17, marginBottom: 10 },
  routeCaption: { color: '#7B7285', fontSize: 11, lineHeight: 16, marginTop: -4, marginBottom: 10 },
  previewButton: { minHeight: 44, borderRadius: 8, borderWidth: 1, borderColor: '#D5B6E9', flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginBottom: 8 },
  previewButtonDisabled: { opacity: 0.6 },
  previewButtonText: { color: '#6A1FA0', fontSize: 13, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  travelModes: { flexDirection: 'row', backgroundColor: '#F6F5F7', borderRadius: 8, padding: 3, marginBottom: 12, gap: 2 },
  travelMode: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 3, borderRadius: 6 },
  travelModeSelected: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E3D1EE' },
  travelModeText: { color: '#68636F', fontSize: 11, fontWeight: '600', flexShrink: 1 },
  travelModeTextSelected: { color: '#6A1FA0', fontWeight: '700' },
  primary: { minHeight: 48, borderRadius: 8, backgroundColor: '#8B2FC9', flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
});