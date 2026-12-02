import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ArrowLeft, ArrowRight, List, LocateFixed, Map as MapIcon, MapPin, RotateCcw, Search, Shapes, X } from 'lucide-react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import { useBusinessTypes } from '../hooks/useBusinessTypes';
import { discoverCompanies, recordCategorySearch } from '../services/api';
import { auth } from '../services/firebase';
import MarketplaceMapView from '../components/MarketplaceMapView';
import BusinessLogo from '../components/BusinessLogo';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { useDiscoveryLocation } from '../context/DiscoveryLocationContext';
import { resolveDeviceDiscoveryLocation } from '../utils/discoveryLocation';
import UserLocationSelector from '../components/UserLocationSelector';
import { useUser } from '../context/UserContext';
import BusinessDiscoveryHomeSection from '../components/BusinessDiscoveryHomeSection';

const EMPTY_CATEGORIES = [];
const LIST_LIMIT = 25;

function validCoordinates(latitude, longitude) {
  return latitude !== null && longitude !== null && latitude !== undefined && longitude !== undefined
    && String(latitude).trim() !== '' && String(longitude).trim() !== ''
    && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude))
    && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180;
}

function viewportRadiusKm(region) {
  if (!region) return 25;
  const latitudeRadius = Number(region.latitudeDelta || 0) * 55.66;
  const longitudeRadius = Number(region.longitudeDelta || 0) * 55.66 * Math.max(Math.cos(Number(region.latitude) * Math.PI / 180), 0.05);
  return Math.max(1, Math.min(200, Math.ceil(Math.hypot(latitudeRadius, longitudeRadius))));
}

function discoveryCoordinates(company) {
  const latitude = company?.coordinates?.latitude ?? company?.latitude;
  const longitude = company?.coordinates?.longitude ?? company?.longitude;
  return validCoordinates(latitude, longitude) ? { latitude: Number(latitude), longitude: Number(longitude) } : null;
}

function IconButton({ label, styles, children, style, tooltipAlign = 'right', ...props }) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable {...props} accessibilityRole="button" accessibilityLabel={label} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)} onFocus={() => setHovered(true)} onBlur={() => setHovered(false)} style={(state) => [typeof style === 'function' ? style(state) : style, hovered && styles.hoveredControl]}>
      {children}
      {hovered && Platform.OS === 'web' ? <View style={[styles.tooltip, tooltipAlign === 'left' && styles.tooltipLeft]} pointerEvents="none"><Text style={styles.tooltipText}>{label}</Text></View> : null}
    </Pressable>
  );
}

function BusinessRow({ company, categoryLabel, isFrench, onPress, styles, palette, showDistance = true }) {
  const distance = Number(company.distanceKm);
  const distanceLabel = showDistance && Number.isFinite(distance) ? `${distance < 10 ? distance.toFixed(1) : Math.round(distance)} km` : '';
  const category = categoryLabel || (isFrench ? 'Boutique' : 'Business');
  const followerCount = Number(company.followerCount) || 0;
  const locationLabel = [company.neighborhood, company.city].filter(Boolean).join(', ') || company.location || company.state;
  const coverage = company.serviceArea?.visibilityType === 'global' ? 'International' : company.serviceArea?.visibilityType === 'national' ? (isFrench ? 'Tout le pays' : 'Nationwide') : '';
  const metaLabel = [coverage, category, locationLabel, followerCount ? `${new Intl.NumberFormat(isFrench ? 'fr-FR' : 'en-US').format(followerCount)} ${isFrench ? 'abonnés' : 'followers'}` : ''].filter(Boolean).join(' · ');
  return (
    <Pressable style={({ pressed }) => [styles.businessRow, pressed && styles.pressedSurface]} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${company.name || 'GoOn'}${distanceLabel ? `, ${distanceLabel}` : ''}`}>
      <BusinessLogo logo={company.logo} name={company.name} size={48} />
      <View style={styles.businessDetails}>
        <Text style={styles.businessName} numberOfLines={2}>{company.name || (isFrench ? 'Boutique GoOn' : 'GoOn business')}</Text>
        <Text style={styles.businessMeta} numberOfLines={2}>{metaLabel}</Text>
      </View>
      <View style={styles.businessTrailing}>
        {distanceLabel ? <Text style={styles.distance}>{distanceLabel}</Text> : null}
        <ArrowRight size={16} color={palette.textMuted} />
      </View>
    </Pressable>
  );
}

export default function BusinessDiscoveryScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const { colors, isDark } = useTheme();
  const palette = { ...GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'], accent: colors.pink, accentSoft: colors.tint, accentText: colors.tintText };
  const styles = createStyles(palette);
  const { isGuest } = useUser();
  const sectionScroller = useRef(null);
  const { location: preferredLocation, ready: locationReady, selectLocation } = useDiscoveryLocation();
  const wasManual = useRef(false);
  const categories = useBusinessTypes(EMPTY_CATEGORIES, activeLanguage);
  const initialParams = route.params || {};
  const [overview, setOverview] = useState(!initialParams.initialSection && !initialParams.query && initialParams.initialView !== 'map');
  const openedFromOverview = useRef(false);
  const [query, setQuery] = useState(String(initialParams.query || ''));
  const [submittedQuery, setSubmittedQuery] = useState(String(initialParams.query || '').trim());
  const [activeSection, setActiveSection] = useState(initialParams.initialSection || 'nearby');
  const [viewMode, setViewMode] = useState(initialParams.initialView === 'map' && !['followed', 'remote'].includes(initialParams.initialSection) ? 'map' : 'list');
  const [discoveryRadiusKm, setDiscoveryRadiusKm] = useState([5, 10, 25, 50, 100].includes(Number(initialParams.radiusKm)) ? Number(initialParams.radiusKm) : 25);
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [coordinates, setCoordinates] = useState(() => validCoordinates(initialParams.latitude, initialParams.longitude)
    ? { latitude: Number(initialParams.latitude), longitude: Number(initialParams.longitude) }
    : null);
  const [locationArea, setLocationArea] = useState({
    city: String(initialParams.city || ''),
    state: String(initialParams.state || ''),
    country: String(initialParams.country || ''),
  });
  const [mapRegion, setMapRegion] = useState(() => validCoordinates(initialParams.latitude, initialParams.longitude)
    ? { latitude: Number(initialParams.latitude), longitude: Number(initialParams.longitude), latitudeDelta: 0.18, longitudeDelta: 0.18 }
    : null);
  const [companies, setCompanies] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [locationLoading, setLocationLoading] = useState(false);
  const mapMoveTimer = useRef(null);
  const gpsRequest = useRef(0);
  const companyRequest = useRef(0);

  useEffect(() => {
    if (!locationReady) return;
    if (preferredLocation) {
      gpsRequest.current += 1;
      setLocationLoading(false);
      companyRequest.current += 1;
      wasManual.current = preferredLocation.source === 'manual';
      clearTimeout(mapMoveTimer.current);
      setCoordinates({ latitude: preferredLocation.latitude, longitude: preferredLocation.longitude });
      setLocationArea({ city: preferredLocation.city, state: preferredLocation.state, country: preferredLocation.country });
      setMapRegion({ latitude: preferredLocation.latitude, longitude: preferredLocation.longitude, latitudeDelta: 0.18, longitudeDelta: 0.18 });
      setCompanies([]);
      setNextCursor(null);
      setHasMore(false);
      setError('');
    } else if (wasManual.current) {
      gpsRequest.current += 1;
      setLocationLoading(false);
      clearTimeout(mapMoveTimer.current);
      companyRequest.current += 1;
      wasManual.current = false;
      setCoordinates(null);
      setLocationArea({ city: '', state: '', country: '' });
      setMapRegion(null);
    }
  }, [locationReady, preferredLocation]);

  const requestLocation = useCallback(async () => {
    const currentRequest = ++gpsRequest.current;
    setLocationLoading(true);
    try {
      const nextLocation = await resolveDeviceDiscoveryLocation();
      if (currentRequest !== gpsRequest.current) return;
      await selectLocation(nextLocation);
      setCoordinates({ latitude: nextLocation.latitude, longitude: nextLocation.longitude });
      setLocationArea({ city: nextLocation.city, state: nextLocation.state, country: nextLocation.country });
      setMapRegion({ latitude: nextLocation.latitude, longitude: nextLocation.longitude, latitudeDelta: 0.18, longitudeDelta: 0.18 });
      setError('');
    } catch (locationError) {
      if (currentRequest !== gpsRequest.current) return;
      setError(locationError?.message === 'LOCATION_PERMISSION_DENIED'
        ? (isFrench ? 'Autorise la localisation ou recherche directement une ville.' : 'Allow location or search directly for a city.')
        : (isFrench ? 'Localisation indisponible. La recherche par ville reste possible.' : 'Location is unavailable. You can still search by city.'));
    } finally {
      if (currentRequest === gpsRequest.current) setLocationLoading(false);
    }
  }, [isFrench, selectLocation]);

  const loadCompanies = useCallback(async ({ append = false, cursor = null, region = null } = {}) => {
    if (append && !cursor) return;
    const currentRequest = ++companyRequest.current;
    if (append) setLoadingMore(true);
    else {
      setLoading(true);
      setLoadingMore(false);
    }
    setError('');
    const searching = Boolean(submittedQuery.trim());
    const searchRegion = region || (viewMode === 'map' ? mapRegion : null);
    const mapSearchWithoutCenter = viewMode === 'map' && searching && !searchRegion && !coordinates;
    const section = mapSearchWithoutCenter ? 'search' : viewMode === 'map' ? 'map' : searching ? 'search' : activeSection;
    const requestCoordinates = section === 'map'
      ? searchRegion && validCoordinates(searchRegion.latitude, searchRegion.longitude)
        ? { latitude: Number(searchRegion.latitude), longitude: Number(searchRegion.longitude) }
        : searching ? null : coordinates
      : section === 'nearby' ? coordinates : null;
    const params = {
      section,
      limit: LIST_LIMIT,
      ...(submittedQuery.trim() ? { q: submittedQuery.trim() } : {}),
      ...(selectedCategoryId ? { categoryId: selectedCategoryId } : {}),
      ...(cursor ? { cursor } : {}),
      ...(section === 'remote' && locationArea.country ? { country: locationArea.country } : {}),
      ...(!searching && ['new', 'trending'].includes(section) && coordinates ? { ...coordinates, ...locationArea, respectServiceArea: true } : {}),
      ...(requestCoordinates ? {
        ...requestCoordinates,
        radiusKm: section === 'map' ? viewportRadiusKm(searchRegion) : discoveryRadiusKm,
        ...(!searching ? locationArea : {}),
      } : {}),
    };
    try {
      const result = await discoverCompanies(params);
      if (currentRequest !== companyRequest.current) return;
      setCompanies((current) => append ? [...current, ...result.data] : result.data);
      setNextCursor(result.nextCursor);
      setHasMore(result.hasMore);
      if (result.locationRequired) setError(isFrench ? 'Active la localisation pour afficher les commerces sur la carte.' : 'Enable location to search businesses on the map.');
    } catch (loadError) {
      if (currentRequest !== companyRequest.current) return;
      setError(loadError?.response?.data?.error || loadError?.message || (isFrench ? 'Impossible de charger la découverte.' : 'Unable to load discovery.'));
      if (!append) setCompanies([]);
    } finally {
      if (currentRequest === companyRequest.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [activeSection, coordinates, discoveryRadiusKm, isFrench, locationArea, mapRegion, selectedCategoryId, submittedQuery, viewMode]);

  useEffect(() => {
    if (overview) return undefined;
    if (viewMode === 'map') {
      if (!mapRegion && !coordinates && !submittedQuery.trim()) return undefined;
      const timer = setTimeout(() => loadCompanies({ region: mapRegion }), 450);
      return () => clearTimeout(timer);
    }
    loadCompanies();
    return undefined;
  }, [coordinates, loadCompanies, mapRegion, overview, viewMode]);

  useEffect(() => () => clearTimeout(mapMoveTimer.current), []);

  useEffect(() => {
    if (viewMode !== 'map' || mapRegion || !companies.length) return;
    const firstLocated = companies.find((company) => discoveryCoordinates(company));
    const firstPoint = discoveryCoordinates(firstLocated);
    if (firstPoint) setMapRegion({ ...firstPoint, latitudeDelta: 0.18, longitudeDelta: 0.18 });
  }, [companies, mapRegion, viewMode]);

  const onMapRegionChange = useCallback((region) => {
    if (!validCoordinates(region?.latitude, region?.longitude)) return;
    clearTimeout(mapMoveTimer.current);
    mapMoveTimer.current = setTimeout(() => {
      setMapRegion({
        latitude: Number(region.latitude),
        longitude: Number(region.longitude),
        latitudeDelta: Number(region.latitudeDelta) || 0.18,
        longitudeDelta: Number(region.longitudeDelta) || 0.18,
      });
    }, 350);
  }, []);

  const mapBusinesses = useMemo(() => companies.map((company) => {
    const category = categories.find((item) => String(item.id) === String(company.businessTypeId || company.categoryId));
    return {
      ...company,
      title: company.name || '',
      category: category?.label || company.businessTypeId || company.categoryId || '',
      coordinates: discoveryCoordinates(company),
    };
  }).filter((company) => company.coordinates), [categories, companies]);

  const openCompany = (companyId) => navigation.navigate('MainTabs', {
    screen: 'CompanyHome',
    params: { companyId: String(companyId), currentUserId: undefined },
  });

  const recordSearchInterest = (categoryId) => {
    if (!categoryId || !auth.currentUser) return;
    recordCategorySearch(categoryId).catch(() => null);
  };

  const selectCategory = (categoryId) => {
    setSelectedCategoryId(categoryId);
    recordSearchInterest(categoryId);
  };

  const submitSearch = () => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const matchingCategory = categories.find((category) => String(category.label || '').trim().toLocaleLowerCase() === normalizedQuery
      || String(category.id) === normalizedQuery);
    recordSearchInterest(selectedCategoryId || matchingCategory?.id);
    setViewMode('list');
    setSubmittedQuery(query.trim());
    setCompanies([]);
    setNextCursor(null);
    setMapRegion(null);
  };

  const openMapView = () => {
    if (['followed', 'remote'].includes(activeSection) && !submittedQuery) return;
    if (submittedQuery.trim()) {
      const firstLocated = companies.find((company) => discoveryCoordinates(company));
      const firstPoint = discoveryCoordinates(firstLocated);
      setMapRegion(firstPoint ? { ...firstPoint, latitudeDelta: 0.18, longitudeDelta: 0.18 } : null);
    } else if (!mapRegion && coordinates) {
      setMapRegion({ ...coordinates, latitudeDelta: 0.18, longitudeDelta: 0.18 });
    }
    setViewMode('map');
  };

  const sectionLabels = [
    ...(!isGuest ? [{ key: 'followed', label: isFrench ? 'Mes boutiques' : 'My businesses' }] : []),
    { key: 'nearby', label: isFrench ? 'Près de vous' : 'Nearby' },
    { key: 'new', label: isFrench ? 'Nouvelles' : 'New' },
    { key: 'trending', label: isFrench ? 'Tendances' : 'Trending' },
    { key: 'remote', label: isFrench ? 'Couverture élargie' : 'Wider coverage' },
  ];
  const displayRegion = mapRegion || (coordinates ? { ...coordinates, latitudeDelta: 0.18, longitudeDelta: 0.18 } : null);
  const locationMissing = activeSection === 'nearby' && !submittedQuery && !coordinates;
  const filtersActive = Boolean(submittedQuery || selectedCategoryId);
  const resultsTitle = submittedQuery
    ? (isFrench ? 'Résultats de recherche' : 'Search results')
    : sectionLabels.find((section) => section.key === activeSection)?.label;
  const resetFilters = () => {
    setQuery('');
    setSubmittedQuery('');
    setSelectedCategoryId('');
    setDiscoveryRadiusKm(25);
  };
  const updateOverviewLocation = useCallback((value) => {
    if (!value) return;
    setCoordinates((current) => current?.latitude === value.latitude && current?.longitude === value.longitude
      ? current : { latitude: value.latitude, longitude: value.longitude });
    setLocationArea((current) => current.city === value.city && current.state === value.state && current.country === value.country
      ? current : { city: value.city || '', state: value.state || '', country: value.country || '' });
  }, []);
  const openOverviewSection = (params) => {
    openedFromOverview.current = true;
    setActiveSection(params.initialSection || 'nearby');
    setViewMode(params.initialView === 'map' && !['followed', 'remote'].includes(params.initialSection) ? 'map' : 'list');
    setDiscoveryRadiusKm(params.radiusKm || 25);
    setQuery(params.query || '');
    setSubmittedQuery(params.query || '');
    setSelectedCategoryId('');
    if (validCoordinates(params.latitude, params.longitude)) {
      setCoordinates({ latitude: params.latitude, longitude: params.longitude });
      setLocationArea({ city: params.city || '', state: params.state || '', country: params.country || '' });
      setMapRegion({ latitude: params.latitude, longitude: params.longitude, latitudeDelta: 0.18, longitudeDelta: 0.18 });
    }
    setOverview(false);
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.header}>
        <IconButton styles={styles} tooltipAlign="left" label={isFrench ? 'Retour' : 'Back'} style={({ pressed }) => [styles.iconButton, pressed && styles.pressedSurface]} onPress={() => { if (!overview && openedFromOverview.current) { companyRequest.current += 1; clearTimeout(mapMoveTimer.current); setOverview(true); } else navigation.goBack(); }}>
          <ArrowLeft size={21} color={palette.text} />
        </IconButton>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>GOON</Text>
          <Text style={styles.title}>{isFrench ? 'Découvrir' : 'Discover'}</Text>
        </View>
        <IconButton styles={styles} label={isFrench ? 'Utiliser ma position' : 'Use my location'} style={({ pressed }) => [styles.locationButton, pressed && styles.pressedSurface]} onPress={requestLocation} disabled={locationLoading} accessibilityState={{ busy: locationLoading, disabled: locationLoading }}>
          {locationLoading ? <ActivityIndicator size="small" color={palette.accentText} /> : <LocateFixed size={21} color={palette.accentText} />}
        </IconButton>
      </View>

      <UserLocationSelector currentLocation={coordinates ? { ...coordinates, ...locationArea } : null} area />

      {overview ? <ScrollView style={styles.overviewScroll} contentContainerStyle={styles.overviewContent} keyboardShouldPersistTaps="handled">
        <BusinessDiscoveryHomeSection
          onLocationResolved={updateOverviewLocation}
          onOpenCompany={openCompany}
          onOpenDiscovery={openOverviewSection}
          onOpenLocation={(companyId) => navigation.navigate('BusinessLocation', { companyId })}
          onOpenPromotion={(promotionId) => navigation.navigate('PromotionDetail', { promotionId, source: 'discovery' })}
          onOpenEvent={(eventId, item) => navigation.navigate('BusinessEventDetail', {
            eventId,
            targetId: eventId,
            businessId: String(item.company?._id || ''),
            companyName: item.company?.name || '',
            language: isFrench ? 'fr' : 'en',
            event: { ...item.snapshot, companyName: item.company?.name || '' },
          })}
        />
      </ScrollView> : <>
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Search size={19} color={palette.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={submitSearch}
            maxLength={100}
            placeholder={isFrench ? 'Boutique, ville, quartier…' : 'Business, city, neighborhood…'}
            placeholderTextColor={palette.textMuted}
            style={styles.searchInput}
            returnKeyType="search"
            accessibilityLabel={isFrench ? 'Rechercher des boutiques' : 'Search businesses'}
          />
          {query ? <Pressable style={styles.clearButton} onPress={() => { setQuery(''); setSubmittedQuery(''); }} accessibilityRole="button" accessibilityLabel={isFrench ? 'Effacer la recherche' : 'Clear search'}><X size={18} color={palette.textMuted} /></Pressable> : null}
        </View>
        <IconButton styles={styles} label={isFrench ? 'Rechercher' : 'Search'} style={({ pressed }) => [styles.searchSubmit, pressed && styles.pressed]} onPress={submitSearch}>
          <ArrowRight size={21} color="#FFFFFF" />
        </IconButton>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoryScroll} contentContainerStyle={styles.categoryFilters} keyboardShouldPersistTaps="handled">
        <Pressable style={[styles.categoryChip, !selectedCategoryId && styles.categoryChipActive]} onPress={() => selectCategory('')} accessibilityRole="button" accessibilityState={{ selected: !selectedCategoryId}}>
          <Shapes size={16} color={!selectedCategoryId ? palette.accentText : palette.textMuted} />
          <Text style={[styles.categoryChipText, !selectedCategoryId && styles.categoryChipTextActive]}>{isFrench ? 'Toutes' : 'All'}</Text>
        </Pressable>
        {categories.map((category) => {
          const selected = String(selectedCategoryId) === String(category.id);
          return <Pressable key={category.id} style={[styles.categoryChip, selected && styles.categoryChipActive]} onPress={() => selectCategory(selected ? '' : String(category.id))} accessibilityRole="button" accessibilityState={{ selected }}>
            <Text style={[styles.categoryChipText, selected && styles.categoryChipTextActive]} numberOfLines={1}>{category.label}</Text>
          </Pressable>;
        })}
      </ScrollView>

      <View style={styles.toolbar}>
        <ScrollView ref={sectionScroller} horizontal showsHorizontalScrollIndicator={false} style={styles.sectionTabs} contentContainerStyle={styles.sectionTabsContent}>
          {sectionLabels.map((section) => <Pressable key={section.key} onLayout={(event) => { if (activeSection === section.key) sectionScroller.current?.scrollTo({ x: event.nativeEvent.layout.x, animated: false }); }} style={[styles.sectionTab, activeSection === section.key && !submittedQuery && styles.sectionTabActive]} onPress={() => { setSubmittedQuery(''); setQuery(''); setActiveSection(section.key); setViewMode('list'); }} accessibilityRole="tab" accessibilityState={{ selected: activeSection === section.key && !submittedQuery }}>
            <Text style={[styles.sectionTabText, activeSection === section.key && !submittedQuery && styles.sectionTabTextActive]} numberOfLines={1}>{section.label}</Text>
          </Pressable>)}
        </ScrollView>
        <View style={styles.viewToggle}>
          <IconButton styles={styles} label={isFrench ? 'Vue liste' : 'List view'} onPress={() => setViewMode('list')} style={[styles.viewButton, viewMode === 'list' && styles.viewButtonActive]} accessibilityState={{ selected: viewMode === 'list' }}>
            <List size={19} color={viewMode === 'list' ? palette.accentText : palette.textMuted} />
          </IconButton>
          <IconButton styles={styles} label={isFrench ? 'Vue carte' : 'Map view'} onPress={openMapView} disabled={['followed', 'remote'].includes(activeSection) && !submittedQuery} style={[styles.viewButton, viewMode === 'map' && styles.viewButtonActive, ['followed', 'remote'].includes(activeSection) && !submittedQuery && { opacity: 0.4 }]} accessibilityState={{ selected: viewMode === 'map', disabled: ['followed', 'remote'].includes(activeSection) && !submittedQuery }}>
            <MapIcon size={19} color={viewMode === 'map' ? palette.accentText : palette.textMuted} />
          </IconButton>
        </View>
      </View>

      {viewMode === 'list' && activeSection === 'nearby' && !submittedQuery ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.radiusScroll} contentContainerStyle={styles.radiusRow} keyboardShouldPersistTaps="handled">
        <MapPin size={15} color={palette.textMuted} />
        <Text style={styles.radiusLabel}>{isFrench ? 'Rayon' : 'Radius'}</Text>
        {[5, 10, 25, 50, 100].map((radius) => <Pressable key={radius} style={[styles.radiusChip, discoveryRadiusKm === radius && styles.radiusChipActive]} onPress={() => setDiscoveryRadiusKm(radius)} accessibilityRole="button" accessibilityState={{ selected: discoveryRadiusKm === radius }}>
          <Text style={[styles.radiusChipText, discoveryRadiusKm === radius && styles.radiusChipTextActive]}>{radius} km</Text>
        </Pressable>)}
      </ScrollView> : null}

      {viewMode === 'list' ? <View style={styles.resultsHeading}>
        <Text style={styles.resultsHeadingText}>{resultsTitle}</Text>
        <Text style={styles.resultsCount}>{loading ? (isFrench ? 'Recherche…' : 'Searching…') : `${companies.length}${hasMore ? '+' : ''}`}</Text>
      </View> : null}

      {viewMode === 'map' ? (
        displayRegion ? <View style={styles.mapCanvas}><MarketplaceMapView
          key={`${coordinates?.latitude}:${coordinates?.longitude}`}
          listings={mapBusinesses}
          region={displayRegion}
          onRegionChange={onMapRegionChange}
          onSelect={(company) => openCompany(company?._id)}
          viewerCoordinates={coordinates}
          viewerLabel={preferredLocation?.source === 'manual' ? (isFrench ? 'Lieu choisi' : 'Selected location') : (isFrench ? 'Votre position' : 'Your location')}
          openListingLabel={isFrench ? 'Ouvrir la boutique' : 'Open business'}
          showBusinessIdentity
        />{loading || error || !mapBusinesses.length ? <View style={styles.mapStatus} pointerEvents="none" accessibilityLiveRegion="polite">
          {loading ? <ActivityIndicator size="small" color={palette.accent} /> : <MapPin size={16} color={palette.textMuted} />}
          <Text style={styles.mapStatusText}>{loading ? (isFrench ? 'Recherche en cours…' : 'Searching this area…') : error ? (isFrench ? 'Résultats indisponibles' : 'Results unavailable') : (isFrench ? 'Aucune boutique dans cette zone' : 'No businesses in this area')}</Text>
        </View> : null}</View> : <View style={styles.emptyState}>
          <View style={styles.emptyIcon}><MapPin size={28} color={palette.accent} /></View>
          <Text style={styles.emptyTitle}>{isFrench ? 'Carte indisponible' : 'Map unavailable'}</Text>
          <Text style={styles.emptyText}>{error || (isFrench ? 'Autorisez la localisation ou recherchez une ville pour afficher les boutiques sur la carte.' : 'Allow location or search for a city to see businesses on the map.')}</Text>
          <Pressable style={styles.emptyAction} onPress={requestLocation} accessibilityRole="button"><LocateFixed size={18} color="#FFFFFF" /><Text style={styles.emptyActionText}>{isFrench ? 'Ma position' : 'My location'}</Text></Pressable>
        </View>
      ) : (
        <FlatList
          data={companies}
          keyExtractor={(company) => String(company._id)}
          renderItem={({ item }) => <BusinessRow company={item} categoryLabel={categories.find((category) => String(category.id) === String(item.businessTypeId || item.categoryId))?.label} isFrench={isFrench} onPress={() => openCompany(item._id)} styles={styles} palette={palette} showDistance={!['followed', 'remote'].includes(activeSection) || Boolean(submittedQuery)} />}
          contentContainerStyle={styles.resultsList}
          keyboardShouldPersistTaps="handled"
          onEndReached={() => { if (!loading && !loadingMore && hasMore && nextCursor) loadCompanies({ append: true, cursor: nextCursor }); }}
          onEndReachedThreshold={0.45}
          ListHeaderComponent={submittedQuery ? <Text style={styles.resultsLabel}>{isFrench ? `Résultats pour « ${submittedQuery} »` : `Results for “${submittedQuery}”`}</Text> : null}
          ListEmptyComponent={loading ? null : <View style={styles.emptyState}>
            <View style={styles.emptyIcon}>{locationMissing ? <LocateFixed size={28} color={palette.accent} /> : <Search size={28} color={palette.textMuted} />}</View>
            <Text style={styles.emptyTitle}>{locationMissing ? (isFrench ? 'Position indisponible' : 'Location unavailable') : error ? (isFrench ? 'Recherche indisponible' : 'Search unavailable') : (isFrench ? 'Aucune boutique trouvée' : 'No businesses found')}</Text>
            <Text style={styles.emptyText}>{locationMissing ? (isFrench ? 'Votre position n’est pas encore disponible.' : 'Your location is not available yet.') : error || (submittedQuery ? (isFrench ? `Aucun résultat pour « ${submittedQuery} ».` : `No results for “${submittedQuery}”.`) : (isFrench ? 'Aucun résultat avec ces critères.' : 'No results match these filters.'))}</Text>
            <Pressable style={styles.emptyAction} accessibilityRole="button" onPress={locationMissing ? requestLocation : filtersActive ? resetFilters : () => loadCompanies()}>
              {locationMissing ? <LocateFixed size={18} color="#FFFFFF" /> : <RotateCcw size={18} color="#FFFFFF" />}
              <Text style={styles.emptyActionText}>{locationMissing ? (isFrench ? 'Ma position' : 'My location') : filtersActive ? (isFrench ? 'Effacer les filtres' : 'Clear filters') : (isFrench ? 'Réessayer' : 'Retry')}</Text>
            </Pressable>
          </View>}
          ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.footerLoader} color={palette.accent} /> : null}
          refreshing={loading && companies.length > 0}
          onRefresh={() => loadCompanies()}
        />
      )}
      {loading && !companies.length && viewMode === 'list' ? <ActivityIndicator style={styles.initialLoader} color={palette.accent} /> : null}
      </>}
    </SafeAreaView>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
    overviewScroll: { flex: 1 },
    overviewContent: { paddingBottom: 32 },
    root: { flex: 1, backgroundColor: palette.background },
    header: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: palette.surface },
    headerCopy: { flex: 1, minWidth: 0, gap: 2 },
    eyebrow: { color: palette.accentText, fontSize: 11, lineHeight: 14, fontWeight: '700' },
    title: { color: palette.text, fontSize: 23, lineHeight: 29, fontWeight: '700' },
    locationButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: palette.accentSoft },
    pressed: { opacity: 0.75 },
    pressedSurface: { backgroundColor: palette.surfaceRaised },
    hoveredControl: { zIndex: 20 },
    tooltip: { position: 'absolute', top: '100%', right: 0, marginTop: 6, minWidth: 100, maxWidth: 180, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: palette.text },
    tooltipLeft: { left: 0, right: 'auto' },
    tooltipText: { color: palette.surface, fontSize: 12, lineHeight: 16, textAlign: 'center' },
    searchRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 4 },
    searchBox: { height: 48, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingRight: 4, borderWidth: 1, borderColor: palette.border, borderRadius: 8, backgroundColor: palette.surface },
    searchInput: { minWidth: 0, flex: 1, color: palette.text, fontSize: 14, paddingVertical: 10 },
    clearButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    searchSubmit: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: palette.accent },
    categoryScroll: { flexGrow: 0, flexShrink: 0, height: 60 },
    categoryFilters: { alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
    categoryChip: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, borderWidth: 1, borderColor: palette.border, borderRadius: 8, backgroundColor: palette.surface },
    categoryChipActive: { borderColor: palette.accent, backgroundColor: palette.accentSoft },
    categoryChipText: { color: palette.textMuted, fontSize: 12, fontWeight: '600' },
    categoryChipTextActive: { color: palette.accentText },
    toolbar: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
    sectionTabs: { flex: 1, maxWidth: 360, height: 48 },
    sectionTabsContent: { alignItems: 'center', gap: 4 },
    sectionTab: { minWidth: 72, height: 44, justifyContent: 'center', paddingHorizontal: 8, borderBottomWidth: 2, borderBottomColor: 'transparent' },
    sectionTabActive: { borderBottomColor: palette.accent },
    sectionTabText: { color: palette.textMuted, fontSize: 12, lineHeight: 16, fontWeight: '600', textAlign: 'center' },
    sectionTabTextActive: { color: palette.accentText, fontWeight: '700' },
    viewToggle: { flexDirection: 'row', padding: 2, borderWidth: 1, borderColor: palette.border, borderRadius: 8, backgroundColor: palette.surface },
    viewButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
    viewButtonActive: { backgroundColor: palette.accentSoft },
    radiusScroll: { flexGrow: 0, flexShrink: 0, height: 60 },
    radiusRow: { alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
    radiusLabel: { marginRight: 4, color: palette.textMuted, fontSize: 12, fontWeight: '500' },
    radiusChip: { minWidth: 52, height: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: palette.border, borderRadius: 8, backgroundColor: palette.surface },
    radiusChipActive: { borderColor: palette.accent, backgroundColor: palette.accentSoft },
    radiusChipText: { color: palette.textMuted, fontSize: 12, fontWeight: '600' },
    radiusChipTextActive: { color: palette.accentText },
    resultsHeading: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 20 },
    resultsHeadingText: { flex: 1, color: palette.text, fontSize: 14, fontWeight: '600' },
    resultsCount: { color: palette.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] },
    resultsList: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 24 },
    resultsLabel: { paddingVertical: 8, color: palette.textMuted, fontSize: 12, lineHeight: 18 },
    businessRow: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
    businessDetails: { flex: 1, minWidth: 0, gap: 5 },
    businessTrailing: { alignItems: 'flex-end', gap: 8 },
    businessName: { color: palette.text, fontSize: 15, lineHeight: 20, fontWeight: '600' },
    businessMeta: { color: palette.textMuted, fontSize: 12, lineHeight: 18 },
    distance: { color: palette.accentText, fontSize: 12, fontWeight: '600' },
    footerLoader: { marginVertical: 16 },
    initialLoader: { position: 'absolute', top: '65%', alignSelf: 'center' },
    emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 32, paddingVertical: 32 },
    emptyIcon: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 32, backgroundColor: palette.surfaceRaised, marginBottom: 4 },
    emptyTitle: { color: palette.text, fontSize: 19, lineHeight: 25, fontWeight: '600', textAlign: 'center' },
    emptyText: { maxWidth: 320, color: palette.textMuted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
    emptyAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 8, backgroundColor: palette.accent },
    emptyActionText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
    mapCanvas: { flex: 1, overflow: 'hidden' },
    mapStatus: { position: 'absolute', bottom: 24, left: 16, right: 16, maxWidth: 320, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: palette.border, borderRadius: 8, backgroundColor: palette.surface },
    mapStatusText: { flex: 1, color: palette.text, fontSize: 12, lineHeight: 18 },
  });
}