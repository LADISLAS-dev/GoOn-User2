import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { ArrowRight, Compass, MapPin, Navigation2, RotateCcw, Search, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { discoverCompanies, getRecommendedBusinesses, hideCompany, unhideCompany, subscribeOfflineApiCache } from '../services/api';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';
import { useDiscoveryLocation } from '../context/DiscoveryLocationContext';
import FollowedBusinessStrip from './FollowedBusinessStrip';
import BusinessDiscoveryFeed from './BusinessDiscoveryFeed';
import { useUser } from '../context/UserContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';

const DEFAULT_RADIUS_KM = 25;

function getBrowserCoordinates() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.reject(new Error('Geolocation is unavailable.'));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      reject,
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
    );
  });
}

function BusinessCard({ item, isFrench, onPress }) {
  const { colors, isDark } = useTheme();
  const styles = createStyles(GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'], colors);
  const firstLetter = String(item.name || 'G').trim().slice(0, 1).toUpperCase() || 'G';
  const distance = Number(item.distanceKm);
  const distanceLabel = Number.isFinite(distance)
    ? `${distance < 10 ? distance.toFixed(1) : Math.round(distance)} km`
    : '';
  const followerCount = Number(item.followerCount) || 0;
  const locationLabel = [item.neighborhood, item.city, item.state].filter(Boolean).join(', ') || item.location || (isFrench ? 'Adresse non renseignée' : 'Address not provided');
  const coverage = item.serviceArea?.visibilityType === 'global' ? 'International' : item.serviceArea?.visibilityType === 'national' ? (isFrench ? 'Tout le pays' : 'Nationwide') : '';
  const metaLabel = [coverage, locationLabel, followerCount ? `${new Intl.NumberFormat(isFrench ? 'fr-FR' : 'en-US').format(followerCount)} ${isFrench ? 'abonnés' : 'followers'}` : ''].filter(Boolean).join(' · ');
  return (
    <Pressable style={styles.businessCard} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${item.name || 'GoOn'}${distanceLabel ? `, ${distanceLabel}` : ''}`}>
      <View style={styles.businessLogo}>
        {item.logo ? <Image source={{ uri: resolveAvatarUri(item.logo, API_URL) }} style={styles.businessLogoImage} /> : <Text style={styles.businessLogoLetter}>{firstLetter}</Text>}
      </View>
      <View style={styles.businessCopy}>
        <Text style={[styles.businessName, styles.businessNameReserved]} numberOfLines={1}>{item.name || (isFrench ? 'Boutique GoOn' : 'GoOn business')}</Text>
        <Text style={styles.businessLocation} numberOfLines={1}>{metaLabel}</Text>
      </View>
      {distanceLabel ? <Text style={styles.distance}>{distanceLabel}</Text> : null}
      <ArrowRight size={14} color={colors.tintText} />
    </Pressable>
  );
}

function DiscoveryStrip({ title, items, loading, isFrench, emptyLabel, actionLabel, onAction, onOpenCompany, children, failed = false, onRetry, compactWhenEmpty = false, emptyActionLabel, onEmptyAction }) {
  const { colors, isDark } = useTheme();
  const styles = createStyles(GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'], colors);
  return (
    <View style={[styles.strip, compactWhenEmpty && !loading && !items.length && styles.stripCompact]}>
      <View style={styles.stripHeading}>
        <Text style={styles.stripTitle}>{title}</Text>
        <Pressable onPress={failed && onRetry ? onRetry : onAction} style={styles.stripAction} accessibilityRole="button" accessibilityLabel={`${failed ? (isFrench ? 'Réessayer' : 'Retry') : actionLabel} · ${title}`}>
          <Text style={styles.stripActionText}>{failed ? (isFrench ? 'Réessayer' : 'Retry') : actionLabel}</Text>
          {failed ? <RotateCcw size={14} color={colors.tintText} /> : <ArrowRight size={14} color={colors.tintText} />}
        </Pressable>
      </View>
      {children}
      {loading ? <ActivityIndicator size="small" color={colors.pink} style={styles.loading} /> : items.length ? (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(item) => String(item._id)}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stripItems}
          renderItem={({ item }) => <BusinessCard item={item} isFrench={isFrench} onPress={() => onOpenCompany(item._id)} />}
        />
      ) : <View style={styles.emptyContent}>
        <Text style={styles.emptyText}>{emptyLabel}</Text>
        {!failed && onEmptyAction ? <Pressable style={styles.emptyAction} onPress={onEmptyAction} accessibilityRole="button"><Text style={styles.stripActionText}>{emptyActionLabel}</Text><ArrowRight size={14} color={colors.tintText} /></Pressable> : null}
      </View>}
    </View>
  );
}

export default function BusinessDiscoveryHomeSection({ onOpenCompany, onOpenDiscovery, onLocationResolved, onOpenEvent, onOpenPromotion, onOpenLocation, highlightsOnly = false, highlightsLabel, onHighlightsLoaded }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const { colors: themeColors, isDark } = useTheme();
  const colors = highlightsOnly ? { ...themeColors, tintText: themeColors.pink } : themeColors;
  const palette = GOON_DESIGN_TOKENS.color[!highlightsOnly && isDark ? 'dark' : 'light'];
  const styles = createStyles(palette, colors);
  const { user, isGuest } = useUser();
  const { location: preferredLocation, ready: locationReady } = useDiscoveryLocation();
  const locationAttempt = useRef(0);
  const wasManual = useRef(false);
  const [location, setLocation] = useState(null);
  const [locationArea, setLocationArea] = useState({ city: '', state: '', country: '' });
  const [locationStatus, setLocationStatus] = useState('loading');
  const [nearby, setNearby] = useState([]);
  const [trending, setTrending] = useState([]);
  const [newBusinesses, setNewBusinesses] = useState([]);
  const [newFailed, setNewFailed] = useState(false);
  const [remote, setRemote] = useState([]);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [nearbyFailed, setNearbyFailed] = useState(false);
  const [radiusKm, setRadiusKm] = useState(DEFAULT_RADIUS_KM);
  const [recommendations, setRecommendations] = useState([]);
  const [recommendationsFailed, setRecommendationsFailed] = useState(false);
  const [loadingBusinesses, setLoadingBusinesses] = useState(true);
  const [trendingFailed, setTrendingFailed] = useState(false);
  const [retryRevision, setRetryRevision] = useState(0);

  const requestLocation = useCallback(async () => {
    const currentAttempt = ++locationAttempt.current;
    setLocationStatus('loading');
    try {
      if (Platform.OS === 'web') {
        const coordinates = await getBrowserCoordinates();
        if (currentAttempt !== locationAttempt.current) return;
        setLocation(coordinates);
        setLocationStatus('granted');
        return;
      }

      const currentPermission = await Location.getForegroundPermissionsAsync();
      const permission = currentPermission.status === 'granted'
        ? currentPermission
        : currentPermission.canAskAgain
          ? await Location.requestForegroundPermissionsAsync()
          : currentPermission;
      if (permission.status !== 'granted') {
        if (currentAttempt !== locationAttempt.current) return;
        setLocationStatus('denied');
        return;
      }

      const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 }).catch(() => null);
      const position = lastKnown || await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      if (currentAttempt !== locationAttempt.current) return;
      setLocation(coordinates);
      setLocationStatus('granted');
      const placemarks = await Location.reverseGeocodeAsync(coordinates).catch(() => []);
      const place = placemarks?.[0];
      if (place && currentAttempt === locationAttempt.current) {
        setLocationArea({
          city: place.city || place.district || place.subregion || '',
          state: place.region || '',
          country: place.country || '',
        });
      }
    } catch (error) {
      if (currentAttempt !== locationAttempt.current) return;
      console.warn('Business discovery location unavailable:', error?.message || error);
      setLocationStatus('unavailable');
    }
  }, []);

  useEffect(() => {
    if (!locationReady) return undefined;
    locationAttempt.current += 1;
    if (preferredLocation) {
      wasManual.current = preferredLocation.source === 'manual';
      setLocation(preferredLocation);
      setLocationArea({ city: preferredLocation.city, state: preferredLocation.state, country: preferredLocation.country });
      setLocationStatus('granted');
    } else {
      setLocation(null);
      setLocationArea({ city: '', state: '', country: '' });
      if (wasManual.current) {
        wasManual.current = false;
        setLocationStatus('unavailable');
      } else if (!highlightsOnly) requestLocation();
      else setLocationStatus('unavailable');
    }
    return () => { locationAttempt.current += 1; };
  }, [locationReady, preferredLocation, requestLocation, highlightsOnly]);

  useEffect(() => {
    onLocationResolved?.(location ? { latitude: location.latitude, longitude: location.longitude, ...locationArea, respectServiceArea: true } : null);
  }, [location, locationArea, onLocationResolved]);

  useEffect(() => {
    let active = true;
    const load = async (silent = false) => {
      if (!silent) setLoadingBusinesses(true);
      try {
        const [nearbyResult, trendingResult, remoteResult, newResult, recommendedResult] = await Promise.allSettled([
          !highlightsOnly && location ? discoverCompanies({ section: 'nearby', latitude: location.latitude, longitude: location.longitude, ...locationArea, radiusKm, limit: 8 }) : Promise.resolve({ data: [] }),
          highlightsOnly ? Promise.resolve({ data: [] }) : discoverCompanies({ section: 'trending', limit: 8, ...(location ? { latitude: location.latitude, longitude: location.longitude, ...locationArea, respectServiceArea: true } : {}) }),
          highlightsOnly ? Promise.resolve({ data: [] }) : discoverCompanies({ section: 'remote', limit: 8, ...(locationArea.country ? { country: locationArea.country } : {}) }),
          highlightsOnly ? Promise.resolve({ data: [] }) : discoverCompanies({ section: 'new', limit: 8, ...(location ? { latitude: location.latitude, longitude: location.longitude, ...locationArea, respectServiceArea: true } : {}) }),
          isGuest || highlightsOnly ? Promise.resolve([]) : getRecommendedBusinesses(8, location ? { latitude: location.latitude, longitude: location.longitude, ...locationArea, respectServiceArea: true } : null),
        ]);
        if (!active) return;
        setNearby(nearbyResult.status === 'fulfilled' ? nearbyResult.value.data || [] : []);
        setNearbyFailed(nearbyResult.status === 'rejected');
        setTrending(trendingResult.status === 'fulfilled' ? trendingResult.value.data || [] : []);
        setTrendingFailed(trendingResult.status === 'rejected');
        setRemote(remoteResult.status === 'fulfilled' ? remoteResult.value.data || [] : []);
        setRemoteFailed(remoteResult.status === 'rejected');
        setNewBusinesses(newResult.status === 'fulfilled' ? newResult.value.data || [] : []);
        setNewFailed(newResult.status === 'rejected');
        setRecommendations(recommendedResult.status === 'fulfilled' ? recommendedResult.value || [] : []);
        setRecommendationsFailed(recommendedResult.status === 'rejected');
      } catch (error) {
        console.warn('Business discovery sections failed:', error?.message || error);
        if (active) {
          setNearby([]);
          setTrending([]);
        }
      } finally {
        if (active) setLoadingBusinesses(false);
      }
    };
    load();
    const unsubscribeCache = subscribeOfflineApiCache(({ url }) => {
      if (url === '/companies/discover' || url === '/recommendations/businesses') void load(true);
    });
    return () => { active = false; unsubscribeCache(); };
  }, [location, locationArea, radiusKm, isGuest, user?._id, highlightsOnly, retryRevision]);

  const retrySections = () => setRetryRevision((revision) => revision + 1);

  const hideRecommendation = async (company) => {
    try {
      await hideCompany(company._id);
      setRecommendations((current) => current.filter((item) => String(item._id) !== String(company._id)));
      Alert.alert(isFrench ? 'Boutique masquée' : 'Business hidden', company.name, [
        { text: isFrench ? 'Annuler' : 'Undo', onPress: async () => {
          try {
            await unhideCompany(company._id);
            const data = await getRecommendedBusinesses(8, location ? { latitude: location.latitude, longitude: location.longitude, ...locationArea, respectServiceArea: true } : null);
            setRecommendations(data || []);
          } catch (_) {
            Alert.alert(isFrench ? 'Erreur' : 'Error', isFrench ? 'Impossible de rétablir cette boutique.' : 'Unable to restore this business.');
          }
        } },
        { text: 'OK', style: 'cancel' },
      ]);
    } catch (_) {
      Alert.alert(isFrench ? 'Erreur' : 'Error', isFrench ? 'Impossible de masquer cette boutique.' : 'Unable to hide this business.');
    }
  };

  const openDiscovery = (initialView = 'list', query = '', initialSection = 'nearby') => {
    onOpenDiscovery?.({
      initialView,
      initialSection,
      radiusKm,
      query,
      ...(location ? { latitude: location.latitude, longitude: location.longitude } : {}),
      ...locationArea,
    });
  };

  const exploreAction = isFrench ? 'Explorer' : 'Explore';
  const discoveryLabel = highlightsOnly
    ? (isFrench ? 'Découvrir les entreprises' : 'Discover businesses')
    : (isFrench ? 'Boutique, ville ou catégorie' : 'Business, city, or category');
  const discoveryAccessibilityLabel = highlightsOnly
    ? discoveryLabel
    : (isFrench ? 'Rechercher une boutique ou une ville' : 'Search businesses or a city');
  const nextRadiusKm = [5, 10, 25, 50, 100].find((radius) => radius > radiusKm);
  return (
    <View style={[styles.container, highlightsOnly && styles.highlightSurface]}>
      <Pressable style={styles.searchButton} onPress={() => openDiscovery('list')} accessibilityRole="button" accessibilityLabel={discoveryAccessibilityLabel}>
        {highlightsOnly ? <Compass size={17} color={palette.textMuted} /> : <Search size={17} color={palette.textMuted} />}
        <Text style={styles.searchPlaceholder}>{discoveryLabel}</Text>
        <ArrowRight size={15} color={colors.tintText} />
      </Pressable>
      {!highlightsOnly ? <FollowedBusinessStrip onOpenCompany={onOpenCompany} onExplore={() => openDiscovery('list')} onViewAll={() => openDiscovery('list', '', 'followed')} /> : null}

      {!highlightsOnly ? <>
      {locationStatus === 'denied' || locationStatus === 'unavailable' ? (
        <Pressable style={styles.locationPrompt} onPress={requestLocation} accessibilityRole="button">
          <Navigation2 size={16} color={colors.tintText} />
          <Text style={styles.locationPromptText}>{isFrench ? 'Activer la localisation pour voir les boutiques proches' : 'Enable location to see nearby businesses'}</Text>
        </Pressable>
      ) : null}

      <DiscoveryStrip
        title={isFrench ? 'Près de vous' : 'Near you'}
        items={nearby}
        loading={loadingBusinesses || locationStatus === 'loading'}
        isFrench={isFrench}
        emptyLabel={nearbyFailed ? (isFrench ? 'Résultats indisponibles.' : 'Results unavailable.') : locationStatus === 'granted' ? (isFrench ? `Aucune boutique à moins de ${radiusKm} km.` : `No businesses within ${radiusKm} km.`) : (isFrench ? 'La recherche par ville reste disponible.' : 'You can still search by city.')}
        actionLabel={isFrench ? 'Carte' : 'Map'}
        failed={nearbyFailed}
        onRetry={retrySections}
        emptyActionLabel={isFrench ? `Élargir à ${nextRadiusKm} km` : `Expand to ${nextRadiusKm} km`}
        onEmptyAction={location && nextRadiusKm ? () => setRadiusKm(nextRadiusKm) : undefined}
        onAction={() => openDiscovery('map')}
        onOpenCompany={onOpenCompany}
      >
        {location ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.radiusScroll} contentContainerStyle={styles.radiusOptions}>
          <Text style={styles.radiusLabel}>{isFrench ? 'Rayon' : 'Radius'}</Text>
          {[5, 10, 25, 50, 100].map((radius) => <Pressable key={radius} style={[styles.radiusOption, radius === radiusKm && styles.radiusActive]} onPress={() => setRadiusKm(radius)} accessibilityRole="radio" accessibilityState={{ checked: radius === radiusKm }} accessibilityLabel={`${radius} km`}>
            <Text style={[styles.radiusText, radius === radiusKm && styles.radiusTextActive]}>{radius} km</Text>
          </Pressable>)}
        </ScrollView> : null}
      </DiscoveryStrip>
      <DiscoveryStrip
        title={isFrench ? 'Tendances' : 'Trending'}
        items={trending}
        loading={loadingBusinesses}
        isFrench={isFrench}
        emptyLabel={trendingFailed ? (isFrench ? 'Impossible de charger les tendances.' : 'Unable to load trending businesses.') : (isFrench ? 'Aucune tendance dans cette zone.' : 'No trending businesses in this area.')}
        failed={trendingFailed}
        onRetry={retrySections}
        compactWhenEmpty
        actionLabel={exploreAction}
        onAction={() => openDiscovery('list', '', 'trending')}
        onOpenCompany={onOpenCompany}
      />
      <DiscoveryStrip
        title={isFrench ? 'National & international' : 'Nationwide & worldwide'}
        items={remote}
        loading={loadingBusinesses}
        isFrench={isFrench}
        emptyLabel={remoteFailed ? (isFrench ? 'Rubrique indisponible.' : 'Section unavailable.') : (isFrench ? 'Aucune boutique avec cette couverture.' : 'No businesses with this coverage.')}
        failed={remoteFailed}
        onRetry={retrySections}
        compactWhenEmpty
        actionLabel={exploreAction}
        onAction={() => openDiscovery('list', '', 'remote')}
        onOpenCompany={onOpenCompany}
      />
      <DiscoveryStrip
        title={isFrench ? 'Nouvelles boutiques' : 'New businesses'}
        items={newBusinesses}
        loading={loadingBusinesses}
        isFrench={isFrench}
        emptyLabel={newFailed ? (isFrench ? 'Rubrique indisponible.' : 'Section unavailable.') : (isFrench ? 'Aucune nouvelle boutique.' : 'No new businesses yet.')}
        failed={newFailed}
        onRetry={retrySections}
        compactWhenEmpty
        actionLabel={isFrench ? 'Tout voir' : 'View all'}
        onAction={() => openDiscovery('list', '', 'new')}
        onOpenCompany={onOpenCompany}
      />
      </> : null}
      {!isGuest && !highlightsOnly ? <View style={styles.strip}>
        <View style={styles.stripHeading}>
          <Text style={styles.stripTitle}>{isFrench ? 'Recommandé pour vous' : 'Recommended for you'}</Text>
          {recommendationsFailed ? <Pressable style={styles.stripAction} onPress={retrySections} accessibilityRole="button"><Text style={styles.stripActionText}>{isFrench ? 'Réessayer' : 'Retry'}</Text><RotateCcw size={14} color={colors.tintText} /></Pressable> : null}
        </View>
        {loadingBusinesses ? <ActivityIndicator style={styles.loading} color={colors.pink} /> : recommendations.length ? <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={recommendations}
          keyExtractor={(item) => String(item._id)}
          contentContainerStyle={styles.stripItems}
          renderItem={({ item }) => <View>
            <BusinessCard item={item} isFrench={isFrench} onPress={() => onOpenCompany?.(item._id)} />
            <Text style={styles.recommendationReason} numberOfLines={2}>{item.recommendation?.reason || (isFrench ? 'Recommandée selon vos intérêts' : 'Recommended based on your interests')}</Text>
            <Pressable style={styles.hideRecommendation} accessibilityRole="button" accessibilityLabel={isFrench ? `Masquer ${item.name}` : `Hide ${item.name}`} onPress={() => hideRecommendation(item)}><X size={14} color={palette.textMuted} /></Pressable>
          </View>}
        /> : <View style={styles.emptyContent}><Text style={styles.emptyText}>{recommendationsFailed ? (isFrench ? 'Recommandations indisponibles.' : 'Recommendations unavailable.') : (isFrench ? 'Aucune recommandation pour le moment.' : 'No recommendations yet.')}</Text></View>}
      </View> : null}
      {!isGuest && highlightsOnly ? <BusinessDiscoveryFeed
        headingLabel={highlightsLabel}
        onEntriesChange={onHighlightsLoaded}
        headingColor={highlightsOnly ? palette.text : undefined}
        locationContext={location ? { latitude: location.latitude, longitude: location.longitude, ...locationArea, respectServiceArea: true } : null}
        onOpenCompany={onOpenCompany}
        onOpenEvent={onOpenEvent}
        onOpenPromotion={onOpenPromotion}
        onOpenLocation={onOpenLocation}
      /> : null}
    </View>
  );
}

function createStyles(palette, colors) {
  return StyleSheet.create({
  recommendationReason: { width: 244, color: palette.textMuted, fontSize: 11, lineHeight: 16, paddingHorizontal: 8, paddingVertical: 6 },
  hideRecommendation: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  businessNameReserved: { paddingRight: 16 },
  radiusScroll: { flexGrow: 0, flexShrink: 0, height: 52 },
  radiusOptions: { alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 4 },
  radiusLabel: { fontSize: 12, color: palette.textMuted, marginRight: 4 },
  radiusOption: { minWidth: 52, height: 44, borderWidth: 1, borderColor: palette.border, borderRadius: 8, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface },
  radiusActive: { backgroundColor: colors.tint, borderColor: colors.pink },
  radiusText: { fontSize: 12, color: palette.textMuted, fontWeight: '600' },
  radiusTextActive: { color: colors.tintText },
  container: { gap: 5, marginTop: 10, marginBottom: 8 },
  highlightSurface: { gap: 0, marginTop: 12, marginBottom: 0, paddingTop: 4, paddingBottom: 0 },
  searchButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  searchPlaceholder: { flex: 1, color: palette.textMuted, fontSize: 13 },
  locationPrompt: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 7, backgroundColor: colors.tint },
  locationPromptText: { flex: 1, color: colors.tintText, fontSize: 10, fontWeight: '700' },
  strip: { marginTop: 16, paddingTop: 8 },
  stripCompact: { marginTop: 8, paddingTop: 8, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
  stripHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginHorizontal: 16, marginBottom: 4 },
  stripTitle: { flex: 1, minWidth: 0, color: palette.text, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  stripAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4 },
  stripActionText: { color: colors.tintText, fontSize: 12, fontWeight: '600' },
  stripItems: { paddingHorizontal: 16, gap: 8 },
  businessCard: { width: 260, minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 9, borderWidth: 1, borderColor: palette.border, borderRadius: 8, backgroundColor: palette.surface },
  businessLogo: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: colors.tint },
  businessLogoImage: { width: 38, height: 38, borderRadius: 19 },
  businessLogoLetter: { color: colors.tintText, fontSize: 15, fontWeight: '800' },
  businessCopy: { flex: 1, minWidth: 0, gap: 3 },
  businessName: { color: palette.text, fontSize: 13, fontWeight: '600' },
  businessLocation: { color: palette.textMuted, fontSize: 11 },
  distance: { color: colors.tintText, fontSize: 11, fontWeight: '600' },
  emptyContent: { paddingHorizontal: 16, gap: 4 },
  emptyAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8 },
  emptyText: { color: palette.textMuted, fontSize: 13, lineHeight: 19 },
  loading: { marginVertical: 8 },
  });
}