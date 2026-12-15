import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, ArrowRight, Bookmark, Briefcase, Car, Check, ChevronLeft, ChevronRight, FileText, House, LockKeyhole, MapPin, Package, Search, Tag, Upload, User, Wrench, X } from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../context/LanguageContext';
import { useUser } from '../context/UserContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import AuthPromptModal from '../components/AuthPromptModal';
import MarketplaceMapView from '../components/MarketplaceMapView';
import { applyToMarketplaceJob, getMarketplaceFavorites, getPublicMarketplaceListings, recordMarketplaceListingView, toggleMarketplaceFavorite, subscribeOfflineApiCache } from '../services/api';
import { getDemoMarketplaceListings } from '../utils/marketplaceDemoListings';
import { buildMarketplaceVisitNavigation } from '../utils/marketplaceContact';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';

const TYPES = ['property', 'vehicle', 'job', 'service', 'item'];
const DEMO_START_KEY = '@goon:marketplace-demo-start:v1';

async function resolveDemoStartAt() {
  try {
    const stored = Number(await AsyncStorage.getItem(DEMO_START_KEY));
    if (Number.isFinite(stored) && stored > 0) return stored;
    const now = Date.now();
    await AsyncStorage.setItem(DEMO_START_KEY, String(now));
    return now;
  } catch (_) {
    return Date.now();
  }
}
const LISTING_VISUALS = {
  property: { Icon: House, color: '#236E62', background: '#E4F3ED' },
  vehicle: { Icon: Car, color: '#25639B', background: '#E6F1FB' },
  job: { Icon: Briefcase, color: '#8B2FC9', background: '#F3E8FF' },
  service: { Icon: Wrench, color: '#A25C20', background: '#FFF0DE' },
  item: { Icon: Package, color: '#A13B5B', background: '#FCEBF0' },
  other: { Icon: Tag, color: '#526057', background: '#EDF1EE' },
};

export default function MarketplaceBrowseScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const initialSearch = String(route?.params?.search || '').trim();
  const { isGuest, user } = useUser();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isFrench = activeLanguage === 'fr';
  const [listings, setListings] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [query, setQuery] = useState(initialSearch);
  const [submittedQuery, setSubmittedQuery] = useState(initialSearch);
  const [type, setType] = useState('');
  const [transaction, setTransaction] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [demoFallback, setDemoFallback] = useState(false);
  const [selected, setSelected] = useState(null);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const [busyFavoriteId, setBusyFavoriteId] = useState('');
  const [viewMode, setViewMode] = useState('list');
  const [applying, setApplying] = useState(false);
  const [application, setApplication] = useState({ name: '', email: '', phone: '', message: '' });
  const [resume, setResume] = useState(null);
  const [applicationError, setApplicationError] = useState('');
  const [applicationSent, setApplicationSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [demoContact, setDemoContact] = useState(false);
  const [demoMessage, setDemoMessage] = useState('');
  const [demoContactSent, setDemoContactSent] = useState(false);
  const [demoContactError, setDemoContactError] = useState('');
  const [galleryWidth, setGalleryWidth] = useState(0);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [viewerIndex, setViewerIndex] = useState(null);
  const [failedPhotos, setFailedPhotos] = useState({});
  const galleryRef = useRef(null);
  const styles = useMemo(() => createStyles(), []);

  const copy = isFrench
    ? { title: 'Petites annonces', search: 'Rechercher une annonce', all: 'Tout', property: 'Immobilier', vehicle: 'Véhicules', job: 'Emploi', service: 'Services', item: 'Objets', empty: 'Aucune annonce trouvée.', noCoordinates: 'Aucune annonce géolocalisée pour le moment.', error: 'Impossible de charger les annonces.', location: 'Localisation', priceOnRequest: 'Sur demande', contact: 'Voir le profil', message: 'Contacter par message', map: 'Ouvrir dans Plans', favorite: 'Enregistrer l’annonce', unfavorite: 'Retirer des annonces enregistrées', close: 'Fermer', listView: 'Liste', mapView: 'Carte', profile: 'Profil', promptTitle: 'À la recherche d’une opportunité ?', promptDetail: 'Parcourez les offres d’emploi et les annonces près de vous.', browseJobs: 'Voir les offres d’emploi', preferences: 'Vos préférences', allCategories: 'Toutes les catégories', listTitle: 'Annonces pour vous', recent: 'Nouveau', viewListing: 'Voir l’annonce', unknownCompany: 'Annonce GoOn', demo: 'TEST', demoNotice: 'Annonce fictive de démonstration; aucun contact réel n’est envoyé.', demoFallbackNotice: 'Serveur momentanément indisponible : annonces de démonstration affichées.' }
    : { title: 'Classifieds', search: 'Search listings', all: 'All', property: 'Property', vehicle: 'Vehicles', job: 'Jobs', service: 'Services', item: 'Items', empty: 'No listings found.', noCoordinates: 'No located listings yet.', error: 'Unable to load listings.', location: 'Location', priceOnRequest: 'On request', contact: 'View profile', message: 'Message seller', map: 'Open in maps', favorite: 'Save listing', unfavorite: 'Remove saved listing', close: 'Close', listView: 'List', mapView: 'Map', profile: 'Profile', promptTitle: 'Looking for your next opportunity?', promptDetail: 'Explore job openings and local listings.', browseJobs: 'Browse job listings', preferences: 'Your preferences', allCategories: 'All categories', listTitle: 'Listings for you', recent: 'New', viewListing: 'View listing', unknownCompany: 'GoOn listing', demo: 'TEST', demoNotice: 'Fictional demo listing; no real contact is sent.', demoFallbackNotice: 'Server temporarily unavailable: demo listings shown.' };

  const load = useCallback(async (silent = false, overrides = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getPublicMarketplaceListings({
        limit: 30,
        search: overrides.q ?? submittedQuery,
        listingType: overrides.type ?? type,
        transaction: ['property', 'vehicle'].includes(overrides.type ?? type) ? transaction : '',
      });
      const apiListings = result?.data || [];
      const demoStartedAt = __DEV__ ? await resolveDemoStartAt() : null;
      const currentListings = __DEV__
        ? [...apiListings, ...getDemoMarketplaceListings({ listingType: overrides.type ?? type, transaction, query: overrides.q ?? submittedQuery, isFrench, startedAt: demoStartedAt })]
        : apiListings;
      setListings(currentListings);
      try {
        const seenKeyPrefix = __DEV__
          ? '@goon:marketplace-demo-seen-listings:v1:'
          : '@goon:marketplace-seen-listings:';
        const seenKey = `${seenKeyPrefix}${user?._id || 'guest'}`;
        const savedIds = await AsyncStorage.getItem(seenKey);
        let seenIds = [];
        try {
          const parsedIds = JSON.parse(savedIds || '[]');
          if (Array.isArray(parsedIds)) seenIds = parsedIds.map(String);
        } catch (_) {}
        const currentIds = currentListings.map((listing) => String(listing?._id || '')).filter(Boolean);
        await AsyncStorage.setItem(seenKey, JSON.stringify([...new Set([...seenIds, ...currentIds])].slice(-300)));
      } catch (storageError) {
        console.warn('marketplace seen listings could not be saved:', storageError?.message || storageError);
      }
      setError('');
      setDemoFallback(false);
    } catch (loadError) {
      const demoStartedAt = __DEV__ ? await resolveDemoStartAt() : null;
      const demoListings = __DEV__
        ? getDemoMarketplaceListings({ listingType: overrides.type ?? type, transaction, query: overrides.q ?? submittedQuery, isFrench, startedAt: demoStartedAt })
        : [];
      setListings(demoListings);
      if (demoListings.length) {
        // Demo cards stay visible, so show a discreet notice instead of a red error.
        setDemoFallback(true);
        setError('');
      } else {
        setDemoFallback(false);
        setError(loadError?.response?.data?.error || copy.error);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    if (!isGuest) {
      try { setFavorites(await getMarketplaceFavorites()); } catch (_) { setFavorites([]); }
    }
  }, [copy.error, isFrench, isGuest, submittedQuery, transaction, type, user?._id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => subscribeOfflineApiCache(({ url }) => {
    if (url === '/marketplace/public' || url === '/marketplace/public/favorites') void load(true);
  }), [load]);
  useEffect(() => { setGalleryIndex(0); setViewerIndex(null); setFailedPhotos({}); }, [selected?._id]);
  useEffect(() => {
    if (!selected?._id || selected.testOnly || isGuest) return;
    recordMarketplaceListingView(selected._id).catch(() => {});
  }, [selected?._id, selected?.testOnly, isGuest]);

  const locatedListings = useMemo(() => listings.filter((listing) => (
    Number.isFinite(Number(listing.coordinates?.latitude))
    && Number.isFinite(Number(listing.coordinates?.longitude))
  )), [listings]);
  const mapRegion = useMemo(() => {
    if (!locatedListings.length) return { latitude: 0, longitude: 0, latitudeDelta: 120, longitudeDelta: 120 };
    const latitudes = locatedListings.map((listing) => Number(listing.coordinates.latitude));
    const longitudes = locatedListings.map((listing) => Number(listing.coordinates.longitude));
    return {
      latitude: (Math.max(...latitudes) + Math.min(...latitudes)) / 2,
      longitude: (Math.max(...longitudes) + Math.min(...longitudes)) / 2,
      latitudeDelta: Math.min(80, Math.max(0.08, Math.max(...latitudes) - Math.min(...latitudes)) * 1.6),
      longitudeDelta: Math.min(160, Math.max(0.08, Math.max(...longitudes) - Math.min(...longitudes)) * 1.6),
    };
  }, [locatedListings]);

  const toggleFavorite = async (listing) => {
    const id = String(listing._id);
    if (isGuest) {
      setSelected(null);
      setShowAuthPrompt(true);
      return;
    }
    if (busyFavoriteId) return;
    setBusyFavoriteId(id);
    try {
      const result = await toggleMarketplaceFavorite(id);
      setFavorites((current) => result.liked
        ? [...new Set([...current, id])]
        : current.filter((entry) => entry !== id));
    } catch (favoriteError) {
      setError(favoriteError?.response?.data?.error || favoriteError?.message || copy.error);
    } finally {
      setBusyFavoriteId('');
    }
  };

  const openSeller = (listing) => {
    const companyId = listing.companyId?._id || listing.companyId;
    setSelected(null);
    if (companyId) navigation.navigate('MainTabs', { companyId: String(companyId) });
  };

  const messageSeller = (listing) => {
    const companyId = listing?.companyId?._id || listing?.companyId;
    setSelected(null);
    if (companyId) navigation.navigate('MainTabs', { screen: 'Messages', params: { companyId: String(companyId), openOwnerConversation: true } });
  };

  const requestPropertyViewing = (listing) => {
    if (isGuest) {
      setSelected(null);
      setShowAuthPrompt(true);
      return;
    }
    const destination = buildMarketplaceVisitNavigation(listing, isFrench);
    if (!destination) return;
    setSelected(null);
    navigation.navigate('MainTabs', destination);
  };

  const startDemoContact = () => {
    setDemoMessage('');
    setDemoContactError('');
    setDemoContactSent(false);
    setDemoContact(true);
  };

  const submitDemoContact = () => {
    if (!demoMessage.trim()) {
      setDemoContactError(isFrench ? 'Ajoutez un message pour continuer.' : 'Enter a message to continue.');
      return;
    }
    setDemoContactError('');
    setDemoContactSent(true);
  };

  const openMap = (listing) => {
    const coordinates = listing.coordinates;
    if (!coordinates) return;
    const queryValue = `${coordinates.latitude},${coordinates.longitude}`;
    Linking.openURL(`https://maps.google.com/?q=${encodeURIComponent(queryValue)}`).catch(() => {});
  };

  const firstName = String(user?.name || '').trim().split(/\s+/)[0];
  const greeting = `${isFrench ? 'Bonjour' : 'Hello'}${firstName ? `, ${firstName}` : ''}`;

  const transactionLabel = (listing) => {
    const transaction = listing?.listingType === 'property' ? listing.propertyTransaction : listing?.listingType === 'vehicle' ? listing.vehicleTransaction : '';
    return transaction === 'sale' ? (isFrench ? 'À vendre' : 'For sale') : transaction === 'rent' ? (isFrench ? 'À louer' : 'For rent') : '';
  };
  const formatPrice = (listing) => {
    if (listing?.priceMinor == null) return copy.priceOnRequest;
    const price = (listing.priceMinor / 100).toLocaleString(isFrench ? 'fr-FR' : 'en-US', { style: 'currency', currency: listing.currency || 'USD' });
    const rental = listing?.propertyTransaction === 'rent' || listing?.vehicleTransaction === 'rent';
    const periods = isFrench ? { day: '/ jour', month: '/ mois', year: '/ an' } : { day: '/ day', month: '/ month', year: '/ year' };
    return rental && periods[listing.rentalPeriod] ? `${price} ${periods[listing.rentalPeriod]}` : price;
  };
  const contactLabel = (listing) => {
    if (listing?.listingType === 'property') return isFrench ? 'Contacter l’annonceur' : 'Contact advertiser';
    if (listing?.listingType === 'vehicle') return isFrench ? 'Contacter pour ce véhicule' : 'Ask about this vehicle';
    if (listing?.listingType === 'service') return isFrench ? 'Demander un devis' : 'Request a quote';
    return isFrench ? 'Contacter l’annonceur' : 'Contact advertiser';
  };

  const renderListing = ({ item }) => {
    const id = String(item._id);
    const liked = favorites.includes(id);
    const company = item.companyId || {};
    const image = item.images?.[0];
    const price = formatPrice(item);
    const publishedAt = item.publishedAt || item.createdAt;
    const publishedTime = publishedAt ? new Date(publishedAt).getTime() : 0;
    const isRecent = publishedTime > 0 && Date.now() - publishedTime < 7 * 24 * 60 * 60 * 1000;
    const thumbnail = item.listingType === 'job' ? company.logo || image : image || company.logo;
    const listingVisual = LISTING_VISUALS[item.listingType] || LISTING_VISUALS.other;
    const ListingIcon = listingVisual.Icon;
    return (
      <View style={styles.card}>
        <View style={styles.cardTop}>
          <View style={styles.badges}>
            <Text style={styles.categoryBadge} numberOfLines={1}>{item.category || copy[item.listingType] || copy.all}</Text>
            {isRecent ? <Text style={styles.recentBadge}>{copy.recent}</Text> : null}
            {item.testOnly ? <Text style={styles.demoBadge}>{copy.demo}</Text> : null}
          </View>
          <TouchableOpacity style={styles.favoriteButton} onPress={() => toggleFavorite(item)} disabled={item.testOnly || busyFavoriteId === id} accessibilityRole="button" accessibilityLabel={liked ? copy.unfavorite : copy.favorite}>
            <Bookmark size={20} color={liked ? '#8B2FC9' : '#303A32'} fill={liked ? '#8B2FC9' : 'transparent'} />
          </TouchableOpacity>
        </View>
        <Pressable onPress={() => setSelected(item)} accessibilityRole="button" accessibilityLabel={`${copy.viewListing}: ${item.title}`}>
          <View style={styles.listingRow}>
            {thumbnail ? <Image source={{ uri: resolveAvatarUri(thumbnail, API_URL) }} style={styles.companyLogo} /> : <View style={[styles.companyLogoFallback, { backgroundColor: listingVisual.background }]}><ListingIcon size={19} color={listingVisual.color} /></View>}
            <View style={styles.listingCopy}>
              <Text style={styles.listingTitle} numberOfLines={2}>{item.title}</Text>
              <Text style={styles.company} numberOfLines={1}>{company.name || copy.unknownCompany}</Text>
              {transactionLabel(item) ? <Text style={styles.transactionLabel}>{transactionLabel(item)}</Text> : null}
            </View>
          </View>
          <View style={styles.metaRow}>
            {item.location ? <View style={styles.locationRow}><MapPin size={14} color="#667085" /><Text style={styles.locationText} numberOfLines={1}>{item.location}</Text></View> : <View />}
            <Text style={styles.price} numberOfLines={1}>{price}</Text>
          </View>
          {item.description ? <Text style={styles.descriptionPreview} numberOfLines={2}>{item.description}</Text> : null}
        </Pressable>
        <TouchableOpacity style={styles.viewListingButton} onPress={() => setSelected(item)} accessibilityRole="button" activeOpacity={0.85}>
          <Text style={styles.viewListingText}>{copy.viewListing}</Text>
          <ArrowRight size={14} color="#FFFFFF" strokeWidth={2.4} />
        </TouchableOpacity>
      </View>
    );
  };

  const selectedPrice = formatPrice(selected);
  const jobLabels = isFrench
    ? { full_time: 'Temps plein', part_time: 'Temps partiel', contract: 'Contrat', internship: 'Stage', onsite: 'Sur site', hybrid: 'Hybride', remote: 'À distance', hour: 'par heure', month: 'par mois', year: 'par an' }
    : { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', internship: 'Internship', onsite: 'On-site', hybrid: 'Hybrid', remote: 'Remote', hour: 'per hour', month: 'per month', year: 'per year' };

  const startApplication = () => {
    if (isGuest && !selected?.testOnly) {
      setSelected(null);
      setShowAuthPrompt(true);
      return;
    }
    setApplication({ name: user?.name || '', email: user?.email || '', phone: user?.phone || '', message: '' });
    setResume(null);
    setApplicationError('');
    setApplicationSent(false);
    setApplying(true);
  };

  const pickResume = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'text/plain'], copyToCacheDirectory: true });
      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        if (asset.size > 20 * 1024 * 1024) {
          setApplicationError(isFrench ? 'Le CV doit faire moins de 20 Mo.' : 'Your resume must be under 20 MB.');
          return;
        }
        setResume({ ...asset, mimeType: asset.mimeType || (asset.name?.toLowerCase().endsWith('.txt') ? 'text/plain' : 'application/pdf') });
        setApplicationError('');
      }
    } catch (_) {
      setApplicationError(isFrench ? 'Impossible de sélectionner le CV.' : 'Unable to select your resume.');
    }
  };

  const submitApplication = async () => {
    if (!application.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(application.email.trim()) || !application.phone.trim() || !resume) {
      setApplicationError(isFrench ? 'Renseignez votre nom, un email valide, votre téléphone et votre CV.' : 'Enter your name, a valid email, phone number and resume.');
      return;
    }
    setSubmitting(true);
    setApplicationError('');
    try {
      if (!selected?.testOnly) await applyToMarketplaceJob(selected._id, application, resume);
      setApplicationSent(true);
    } catch (submitError) {
      setApplicationError(submitError?.response?.data?.error || (isFrench ? 'Impossible d’envoyer votre candidature.' : 'Unable to submit your application.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.hero} edges={['top']}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <TouchableOpacity
              style={styles.headerIconButton}
              onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('UserHome')}
              accessibilityRole="button"
              accessibilityLabel={isFrench ? 'Retour' : 'Back'}
            >
              <ArrowLeft size={21} color="#202823" />
            </TouchableOpacity>
            <Text style={styles.title}>{greeting}</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity style={styles.headerIconButton} onPress={() => isGuest ? setShowAuthPrompt(true) : navigation.navigate('Profile')} accessibilityRole="button" accessibilityLabel={copy.profile}>
              <User size={20} color="#202823" />
            </TouchableOpacity>
          </View>
        </View>
        <View style={styles.opportunityPanel}>
          <View style={styles.opportunityHead}>
            <View style={styles.opportunityIcon}>
              <Briefcase size={18} color="#8B2FC9" strokeWidth={2.2} />
            </View>
            <View style={styles.opportunityCopy}>
              <Text style={styles.opportunityTitle}>{copy.promptTitle}</Text>
              <Text style={styles.opportunityDetail}>{copy.promptDetail}</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.opportunityButton} onPress={() => { setTransaction(''); setType('job'); }} accessibilityRole="button" activeOpacity={0.85}>
            <Text style={styles.opportunityButtonText}>{copy.browseJobs}</Text>
            <ArrowRight size={15} color="#FFFFFF" strokeWidth={2.4} />
          </TouchableOpacity>
        </View>
        <View style={styles.preferencesHeader}>
          <Text style={styles.preferencesTitle}>{copy.preferences}</Text>
          <Text style={styles.preferencesHint}>{copy.allCategories}</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {['', ...TYPES].map((filter) => (
            <TouchableOpacity key={filter || 'all'} style={[styles.filterChip, type === filter && styles.filterChipActive]} onPress={() => { setTransaction(''); setType(filter); }} accessibilityRole="button" accessibilityState={{ selected: type === filter }}>
              <Text style={[styles.filterText, type === filter && styles.filterTextActive]}>{filter ? copy[filter] : copy.all}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </SafeAreaView>
      <View style={styles.searchRow}>
        <View style={styles.searchBox}><Search size={16} color="#647067" /><TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => query === submittedQuery ? load(false, { q: query }) : setSubmittedQuery(query)} placeholder={copy.search} placeholderTextColor="#818A82" style={styles.searchInput} returnKeyType="search" /></View>
        <TouchableOpacity style={styles.searchButton} onPress={() => query === submittedQuery ? load(false, { q: query }) : setSubmittedQuery(query)} accessibilityRole="button" accessibilityLabel={copy.search}><Search size={17} color="#FFFFFF" /></TouchableOpacity>
      </View>
      {['property', 'vehicle'].includes(type) ? <View style={styles.transactionFilters}>{[['', isFrench ? 'Tout' : 'All'], ['sale', isFrench ? 'À vendre' : 'For sale'], ['rent', isFrench ? 'À louer' : 'For rent']].map(([value, label]) => <TouchableOpacity key={value || 'all'} onPress={() => setTransaction(value)} style={[styles.transactionFilter, transaction === value && styles.transactionFilterActive]} accessibilityRole="button" accessibilityState={{ selected: transaction === value }}><Text style={[styles.transactionFilterText, transaction === value && styles.transactionFilterTextActive]}>{label}</Text></TouchableOpacity>)}</View> : null}
      <View style={styles.feedHeader}><Text style={styles.feedTitle}>{copy.listTitle}</Text><Text style={styles.feedCount}>{listings.length}</Text></View>
      <View style={styles.viewToggle}>
        {['list', 'map'].map((mode) => (
          <TouchableOpacity key={mode} style={[styles.viewToggleButton, viewMode === mode && styles.viewToggleButtonActive]} onPress={() => setViewMode(mode)} accessibilityRole="button" accessibilityState={{ selected: viewMode === mode }}>
            <Text style={[styles.viewToggleText, viewMode === mode && styles.viewToggleTextActive]}>{mode === 'list' ? copy.listView : copy.mapView}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {demoFallback ? <Text style={styles.demoNotice}>{copy.demoFallbackNotice}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <ActivityIndicator color="#8B2FC9" style={styles.loader} /> : (
        viewMode === 'list' ? (
          <FlatList
            data={listings}
            keyExtractor={(item) => String(item._id)}
            renderItem={renderListing}
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#8B2FC9" />}
            ListEmptyComponent={<Text style={styles.empty}>{copy.empty}</Text>}
          />
        ) : Platform.OS === 'web' ? (
          <FlatList
            data={locatedListings}
            keyExtractor={(item) => String(item._id)}
            renderItem={renderListing}
            contentContainerStyle={styles.list}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#8B2FC9" />}
            ListEmptyComponent={<Text style={styles.empty}>{copy.noCoordinates}</Text>}
          />
        ) : (
          <View style={styles.mapContainer}>
            <MarketplaceMapView
              listings={locatedListings}
              region={mapRegion}
              onSelect={setSelected}
              openListingLabel={isFrench ? 'Voir l’annonce' : 'Open listing'}
            />
            {!locatedListings.length ? <View style={styles.mapEmpty}><Text style={styles.empty}>{copy.noCoordinates}</Text></View> : null}
          </View>
        )
      )}
      <Modal visible={Boolean(selected)} animationType="slide" transparent onRequestClose={() => { if (viewerIndex !== null) setViewerIndex(null); else if (!submitting) { setSelected(null); setApplying(false); setDemoContact(false); } }}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.modalSheet, applying && styles.applicationSheet]}>
            <View style={[styles.modalHeader, applying && styles.applicationHeader]}>
              {demoContact ? <TouchableOpacity style={styles.applicationHeaderButton} onPress={() => setDemoContact(false)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour à l’annonce' : 'Back to listing'}><ArrowLeft size={20} color="#252A30" /></TouchableOpacity> : null}
              {applying && !applicationSent ? <TouchableOpacity style={styles.applicationHeaderButton} onPress={() => setApplying(false)} disabled={submitting} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour à l’offre' : 'Back to job'}><ArrowLeft size={20} color="#252A30" /></TouchableOpacity> : null}
              <Text style={styles.modalTitle} numberOfLines={2}>{demoContact ? (isFrench ? 'Contact de test' : 'Demo contact') : applying ? (isFrench ? 'Candidature' : 'Application') : selected?.title}</Text>
              {!applying && selected?.listingType === 'job' && !selected?.testOnly ? <TouchableOpacity onPress={() => toggleFavorite(selected)} disabled={Boolean(busyFavoriteId)} accessibilityRole="button" accessibilityLabel={favorites.includes(String(selected?._id)) ? copy.unfavorite : copy.favorite}><Bookmark size={20} color="#8B2FC9" fill={favorites.includes(String(selected?._id)) ? '#8B2FC9' : 'transparent'} /></TouchableOpacity> : null}
              <TouchableOpacity style={applying && styles.applicationHeaderButton} onPress={() => { setSelected(null); setApplying(false); setDemoContact(false); }} disabled={submitting} accessibilityRole="button" accessibilityLabel={copy.close}><X size={20} color="#26302A" /></TouchableOpacity>
            </View>
            {demoContact ? <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.jobCompany}>{selected?.title}</Text>
              {demoContactSent ? <View style={styles.jobSection}>
                <Text style={styles.jobSectionTitle}>{isFrench ? 'Simulation terminée' : 'Demo completed'}</Text>
                <Text style={styles.description}>{isFrench ? 'Aucun message n’a été envoyé à un annonceur.' : 'No message was sent to an advertiser.'}</Text>
                <TouchableOpacity style={styles.contactButton} onPress={() => setDemoContact(false)} accessibilityRole="button"><Text style={styles.contactText}>{isFrench ? 'Retour à l’annonce' : 'Back to listing'}</Text></TouchableOpacity>
              </View> : <>
                <Text style={styles.demoNotice}>{isFrench ? 'Simulation uniquement : aucun message ne sera envoyé.' : 'Demo only: no message will be sent.'}</Text>
                <View style={styles.formField}><Text style={styles.fieldLabel}>{isFrench ? 'Votre message' : 'Your message'}</Text><TextInput value={demoMessage} onChangeText={setDemoMessage} multiline maxLength={2000} style={[styles.fieldInput, styles.fieldMultiline]} accessibilityLabel={isFrench ? 'Votre message' : 'Your message'} /></View>
                {demoContactError ? <Text style={styles.demoContactError} accessibilityRole="alert">{demoContactError}</Text> : null}
                <TouchableOpacity style={styles.contactButton} onPress={submitDemoContact} accessibilityRole="button"><Text style={styles.contactText}>{isFrench ? 'Tester l’envoi' : 'Try sending'}</Text></TouchableOpacity>
              </>}
            </ScrollView> : applying ? (
              <>
                <ScrollView style={styles.applicationScroll} contentContainerStyle={styles.applicationContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  {applicationSent ? <View style={styles.successContent}>
                    <View style={styles.successIcon}><Check size={26} color="#8B2FC9" /></View>
                    <Text style={styles.successTitle}>{selected?.testOnly ? (isFrench ? 'Simulation terminée' : 'Demo completed') : (isFrench ? 'Candidature envoyée' : 'Application sent')}</Text>
                    <Text style={styles.successDescription}>{selected?.testOnly ? (isFrench ? 'Aucune candidature ni aucun CV n’a été envoyé.' : 'No application or resume was sent.') : (isFrench ? 'Votre candidature a été transmise à l’entreprise.' : 'Your application has been sent to the company.')}</Text>
                  </View> : <>
                    <View style={styles.applicationJob}>
                      {selected?.companyId?.logo ? <Image source={{ uri: resolveAvatarUri(selected.companyId.logo, API_URL) }} style={styles.applicationJobLogo} /> : <View style={styles.applicationJobLogoFallback}><Briefcase size={21} color="#8B2FC9" /></View>}
                      <View style={styles.applicationJobCopy}>
                        <Text style={styles.applicationJobTitle}>{selected?.title}</Text>
                        <Text style={styles.applicationJobCompany}>{selected?.companyId?.name || copy.unknownCompany}</Text>
                        {selected?.location ? <View style={styles.applicationJobLocation}><MapPin size={13} color="#69716E" /><Text style={styles.applicationJobLocationText}>{selected.location}</Text></View> : null}
                      </View>
                    </View>
                    {selected?.testOnly ? <View style={styles.applicationDemo}><Text style={styles.applicationDemoText}>{isFrench ? 'SIMULATION' : 'DEMO'}</Text><Text style={styles.applicationDemoDetail}>{isFrench ? 'Aucune information ne sera envoyée.' : 'Your information will not be sent.'}</Text></View> : null}
                    <View style={styles.applicationSectionHeading}><Text style={styles.applicationSectionTitle}>{isFrench ? 'Vos coordonnées' : 'Contact details'}</Text><Text style={styles.applicationRequired}>{isFrench ? 'Obligatoire' : 'Required'}</Text></View>
                    {[
                      { key: 'name', label: isFrench ? 'Nom complet' : 'Full name', autoComplete: 'name', placeholder: isFrench ? 'Votre nom complet' : 'Your full name' },
                      { key: 'email', label: 'Email', keyboardType: 'email-address', autoComplete: 'email', autoCapitalize: 'none', placeholder: 'name@example.com' },
                      { key: 'phone', label: isFrench ? 'Téléphone' : 'Phone', keyboardType: 'phone-pad', autoComplete: 'tel', placeholder: isFrench ? 'Votre numéro de téléphone' : 'Your phone number' },
                    ].map(({ key, label, ...props }) => <View key={key} style={styles.formField}><Text style={styles.fieldLabel}>{label}</Text><TextInput {...props} accessibilityLabel={label} placeholderTextColor="#929994" editable={!submitting} value={application[key]} onChangeText={(value) => setApplication((current) => ({ ...current, [key]: value }))} style={styles.fieldInput} maxLength={key === 'email' ? 254 : key === 'phone' ? 40 : 120} /></View>)}
                    <View style={styles.applicationSectionHeading}><Text style={styles.applicationSectionTitle}>{isFrench ? 'Votre CV' : 'Your resume'}</Text><Text style={styles.applicationRequired}>{isFrench ? 'Obligatoire' : 'Required'}</Text></View>
                    <TouchableOpacity style={[styles.resumePicker, resume && styles.resumePickerSelected]} onPress={pickResume} disabled={submitting} accessibilityRole="button" accessibilityLabel={resume ? (isFrench ? 'Modifier le CV' : 'Change resume') : (isFrench ? 'Ajouter un CV' : 'Add resume')}>
                      <View style={styles.resumeIcon}>{resume ? <FileText size={20} color="#8B2FC9" /> : <Upload size={20} color="#8B2FC9" />}</View>
                      <View style={styles.resumeCopy}><Text style={styles.resumeTitle} numberOfLines={2}>{resume?.name || (isFrench ? 'Ajouter votre CV' : 'Add your resume')}</Text><Text style={styles.resumeMeta}>{resume ? (isFrench ? 'Appuyer pour remplacer' : 'Tap to replace') : 'PDF / TXT · 20 MB max'}</Text></View>
                      {resume ? <Check size={19} color="#8B2FC9" /> : <ArrowRight size={19} color="#8B2FC9" />}
                    </TouchableOpacity>
                    <View style={styles.applicationSectionHeading}><Text style={styles.applicationSectionTitle}>{isFrench ? 'Message' : 'Message'}</Text><Text style={styles.applicationRequired}>{isFrench ? 'Facultatif' : 'Optional'}</Text></View>
                    <TextInput value={application.message} onChangeText={(message) => setApplication((current) => ({ ...current, message }))} editable={!submitting} style={[styles.fieldInput, styles.fieldMultiline]} multiline maxLength={2000} placeholder={isFrench ? 'Ajoutez un message à l’entreprise' : 'Add a message to the company'} placeholderTextColor="#929994" accessibilityLabel={isFrench ? 'Message facultatif' : 'Optional message'} />
                    <View style={styles.privacyRow}><LockKeyhole size={15} color="#65716A" /><Text style={styles.privacyNote}>{selected?.testOnly ? (isFrench ? 'Simulation : vos informations et votre CV ne seront pas envoyés.' : 'Demo: your details and resume will not be sent.') : (isFrench ? 'Vos informations et votre CV seront partagés avec cette entreprise.' : 'Your details and resume will be shared with this company.')}</Text></View>
                  </>}
                </ScrollView>
                <View style={[styles.applicationFooter, { paddingBottom: Math.max(insets.bottom, 14) }]}>
                  {applicationError && !applicationSent ? <Text style={styles.applicationError} accessibilityRole="alert">{applicationError}</Text> : null}
                  <TouchableOpacity style={[styles.applicationSubmit, submitting && styles.disabled]} onPress={applicationSent ? () => { setSelected(null); setApplying(false); } : submitApplication} disabled={submitting} accessibilityRole="button">
                    {submitting ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={styles.applicationSubmitText}>{applicationSent ? (isFrench ? 'Terminé' : 'Done') : selected?.testOnly ? (isFrench ? 'Tester la candidature' : 'Try application') : (isFrench ? 'Envoyer ma candidature' : 'Submit application')}</Text>{!applicationSent ? <ArrowRight size={18} color="#FFFFFF" /> : null}</>}
                  </TouchableOpacity>
                </View>
              </>
            ) : <>
            <ScrollView>
              {selected?.listingType === 'job' ? (
                <>
                  <Text style={styles.jobCompany}>{selected?.companyId?.name || copy.unknownCompany}</Text>
                  <View style={styles.jobSection}>
                    <Text style={styles.jobSectionTitle}>{isFrench ? 'Détails du poste' : 'Job details'}</Text>
                    {selected?.priceMinor != null ? <Text style={styles.jobDetail}>{selectedPrice}{selected.salaryPeriod ? ` ${jobLabels[selected.salaryPeriod] || ''}` : ''}</Text> : null}
                    {selected?.jobType ? <Text style={styles.jobDetail}>{jobLabels[selected.jobType]}</Text> : null}
                    {selected?.workMode ? <Text style={styles.jobDetail}>{jobLabels[selected.workMode]}</Text> : null}
                    {selected?.location ? <View style={styles.jobLocation}><MapPin size={18} color="#8B2FC9" /><Text style={styles.jobDetail}>{selected.location}</Text></View> : null}
                    {selected?.category ? <Text style={styles.jobDetail}>{selected.category}</Text> : null}
                  </View>
                  {selected?.description ? <View style={styles.jobSection}><Text style={styles.jobSectionTitle}>{isFrench ? 'Description du poste' : 'Job description'}</Text><Text style={styles.description}>{selected.description}</Text></View> : null}
                </>
              ) : <>
              {selected?.images?.length ? <View style={styles.gallery} onLayout={(event) => setGalleryWidth(event.nativeEvent.layout.width)}>
                <ScrollView ref={galleryRef} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={(event) => { const width = galleryWidth || Math.max(windowWidth - 36, 1); setGalleryIndex(Math.max(0, Math.min(selected.images.length - 1, Math.round(event.nativeEvent.contentOffset.x / width)))); }} scrollEventThrottle={32}>
                  {selected.images.map((image, index) => <TouchableOpacity key={`${image}-${index}`} style={[styles.galleryImage, { width: galleryWidth || Math.max(windowWidth - 36, 1) }]} onPress={() => setViewerIndex(index)} disabled={Boolean(failedPhotos[index])} accessibilityRole="button" accessibilityLabel={`${isFrench ? 'Agrandir la photo' : 'Enlarge photo'} ${index + 1} / ${selected.images.length}`}>
                    {failedPhotos[index] ? <View style={styles.photoUnavailable}><Text style={styles.photoUnavailableText}>{isFrench ? 'Photo indisponible' : 'Photo unavailable'}</Text></View> : <Image source={{ uri: resolveAvatarUri(image, API_URL) }} style={styles.galleryPhoto} resizeMode="cover" onError={() => setFailedPhotos((current) => ({ ...current, [index]: true }))} />}
                  </TouchableOpacity>)}
                </ScrollView>
                {selected.images.length > 1 ? <>
                  {galleryIndex > 0 ? <TouchableOpacity style={[styles.galleryArrow, styles.galleryArrowLeft]} onPress={() => galleryRef.current?.scrollTo({ x: (galleryIndex - 1) * galleryWidth, animated: true })} accessibilityRole="button" accessibilityLabel={isFrench ? 'Photo précédente' : 'Previous photo'}><ChevronLeft size={20} color="#FFFFFF" /></TouchableOpacity> : null}
                  {galleryIndex < selected.images.length - 1 ? <TouchableOpacity style={[styles.galleryArrow, styles.galleryArrowRight]} onPress={() => galleryRef.current?.scrollTo({ x: (galleryIndex + 1) * galleryWidth, animated: true })} accessibilityRole="button" accessibilityLabel={isFrench ? 'Photo suivante' : 'Next photo'}><ChevronRight size={20} color="#FFFFFF" /></TouchableOpacity> : null}
                  <Text style={styles.galleryCount}>{galleryIndex + 1} / {selected.images.length}</Text>
                </> : null}
              </View> : null}
              {selected?.listingType === 'property' && !selected?.images?.length ? <Text style={styles.noPhotos}>{isFrench ? 'Aucune photo publiée pour cette annonce.' : 'No photos have been published for this listing.'}</Text> : null}
              <Text style={styles.category}>{selected?.category || copy[selected?.listingType] || copy.all}</Text>
              {transactionLabel(selected) ? <Text style={styles.transactionLabel}>{transactionLabel(selected)}</Text> : null}
              <Text style={styles.modalPrice}>{selectedPrice}</Text>
              {selected?.location ? <Text style={styles.modalLocation}>{copy.location}: {selected.location}</Text> : null}
              {selected?.description ? <View style={styles.jobSection}><Text style={styles.jobSectionTitle}>{isFrench ? 'Description de l’annonce' : 'Listing description'}</Text><Text style={styles.description}>{selected.description}</Text></View> : null}
              <Text style={styles.company}>{isFrench ? 'Annonceur' : 'Listed by'}: {selected?.companyId?.name || copy.unknownCompany}</Text>
              </>}
              {selected?.testOnly ? <Text style={styles.demoNotice}>{copy.demoNotice}</Text> : null}
              {selected?.testOnly && selected?.listingType !== 'job' ? <TouchableOpacity style={styles.contactButton} onPress={startDemoContact} accessibilityRole="button"><Text style={styles.contactText}>{isFrench ? `Tester : ${contactLabel(selected)}` : `Try: ${contactLabel(selected)}`}</Text></TouchableOpacity> : null}
              {!selected?.testOnly && selected?.coordinates && Platform.OS === 'web' ? <TouchableOpacity style={styles.outlineButton} onPress={() => openMap(selected)}><MapPin size={16} color="#8B2FC9" /><Text style={styles.outlineButtonText}>{copy.map}</Text></TouchableOpacity> : null}
              {!selected?.testOnly ? <TouchableOpacity style={styles.outlineButton} onPress={() => messageSeller(selected)}><Text style={styles.outlineButtonText}>{selected?.listingType === 'job' ? copy.message : contactLabel(selected)}</Text></TouchableOpacity> : null}
              {!selected?.testOnly ? <TouchableOpacity style={styles.contactButton} onPress={() => openSeller(selected)}><Text style={styles.contactText}>{copy.contact}</Text></TouchableOpacity> : null}
            </ScrollView>
            {selected?.listingType === 'job' ? <TouchableOpacity style={styles.applyButton} onPress={startApplication} accessibilityRole="button"><Text style={styles.contactText}>{selected?.testOnly ? (isFrench ? 'Tester la candidature' : 'Try applying') : (isFrench ? 'Postuler avec GoOn' : 'Apply with GoOn')}</Text></TouchableOpacity> : null}
            {selected?.listingType === 'property' && !selected?.testOnly ? <TouchableOpacity style={styles.applyButton} onPress={() => requestPropertyViewing(selected)} accessibilityRole="button"><Text style={styles.contactText}>{isFrench ? 'Demander une visite' : 'Request a viewing'}</Text></TouchableOpacity> : null}
            </>}
          </View>
          {viewerIndex !== null && selected?.images?.[viewerIndex] ? <View style={[styles.photoViewer, { paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 44 : 16), paddingBottom: Math.max(insets.bottom, 16) }]} accessibilityViewIsModal>
            <View style={styles.photoViewerHeader}><Text style={styles.photoViewerCount}>{viewerIndex + 1} / {selected.images.length}</Text><TouchableOpacity style={styles.photoViewerClose} onPress={() => { galleryRef.current?.scrollTo({ x: viewerIndex * galleryWidth, animated: false }); setGalleryIndex(viewerIndex); setViewerIndex(null); }} accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer les photos' : 'Close photos'}><X size={24} color="#FFFFFF" /></TouchableOpacity></View>
            {failedPhotos[viewerIndex] ? <View style={styles.photoViewerImage}><Text style={styles.photoViewerCount}>{isFrench ? 'Photo indisponible' : 'Photo unavailable'}</Text></View> : <Image source={{ uri: resolveAvatarUri(selected.images[viewerIndex], API_URL) }} style={styles.photoViewerImage} resizeMode="contain" onError={() => setFailedPhotos((current) => ({ ...current, [viewerIndex]: true }))} accessibilityLabel={`${isFrench ? 'Photo' : 'Photo'} ${viewerIndex + 1} / ${selected.images.length}`} />}
            <View style={styles.photoViewerControls}>
              <TouchableOpacity style={[styles.photoViewerArrow, viewerIndex === 0 && styles.disabled]} onPress={() => setViewerIndex((index) => Math.max(0, index - 1))} disabled={viewerIndex === 0} accessibilityRole="button" accessibilityLabel={isFrench ? 'Photo précédente' : 'Previous photo'}><ChevronLeft size={24} color="#FFFFFF" /></TouchableOpacity>
              <TouchableOpacity style={[styles.photoViewerArrow, viewerIndex === selected.images.length - 1 && styles.disabled]} onPress={() => setViewerIndex((index) => Math.min(selected.images.length - 1, index + 1))} disabled={viewerIndex === selected.images.length - 1} accessibilityRole="button" accessibilityLabel={isFrench ? 'Photo suivante' : 'Next photo'}><ChevronRight size={24} color="#FFFFFF" /></TouchableOpacity>
            </View>
          </View> : null}
        </KeyboardAvoidingView>
      </Modal>
      <AuthPromptModal visible={showAuthPrompt} onClose={() => setShowAuthPrompt(false)} onSignIn={() => { setShowAuthPrompt(false); navigation.navigate('Login'); }} onSignUp={() => { setShowAuthPrompt(false); navigation.navigate('Register'); }} onContinueAsGuest={() => setShowAuthPrompt(false)} />
    </SafeAreaView>
  );
}

function createStyles() {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: '#FAF7FD' },
    hero: { backgroundColor: '#F3E9FB', paddingBottom: 14, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
    header: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 4, paddingBottom: 8 },
    title: { color: '#1B1A22', fontSize: 21, fontWeight: '800', letterSpacing: -0.2 },
    headerActions: { flexDirection: 'row', gap: 4 },
    headerIconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    opportunityPanel: { marginHorizontal: 16, marginTop: 4, padding: 14, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#EFE2F9' },
    opportunityHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
    opportunityIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3E8FF' },
    opportunityCopy: { flex: 1, minWidth: 0 },
    opportunityTitle: { color: '#6A1FA0', fontSize: 14.5, fontWeight: '800' },
    opportunityDetail: { color: '#4B4657', fontSize: 13, lineHeight: 18, marginTop: 3 },
    opportunityButton: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 999, backgroundColor: '#8B2FC9' },
    opportunityButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
    preferencesHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginHorizontal: 16 },
    preferencesTitle: { color: '#1B1A22', fontSize: 13.5, fontWeight: '800' },
    preferencesHint: { color: '#8B2FC9', fontSize: 11.5, fontWeight: '600' },
    filters: { gap: 8, paddingHorizontal: 16, paddingTop: 9, paddingBottom: 4 },
    filterChip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#EADCF7' },
    filterChipActive: { backgroundColor: '#8B2FC9', borderColor: '#8B2FC9' },
    filterText: { color: '#514B5E', fontSize: 12.5, fontWeight: '700' },
    filterTextActive: { color: '#FFFFFF' },
    searchRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 14 },
    searchBox: { flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#EFE6F6' },
    searchInput: { flex: 1, color: '#1B1A22', fontSize: 14 },
    searchButton: { width: 46, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: '#8B2FC9' },
    transactionFilters: { flexDirection: 'row', alignSelf: 'flex-start', marginHorizontal: 16, marginTop: 12, padding: 3, borderRadius: 999, backgroundColor: '#F1E5FA' },
    transactionFilter: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999 },
    transactionFilterActive: { backgroundColor: '#FFFFFF' },
    transactionFilterText: { color: '#6A5F76', fontSize: 12, fontWeight: '700' },
    transactionFilterTextActive: { color: '#6A1FA0' },
    feedHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 20, marginBottom: 10 },
    feedTitle: { color: '#1B1A22', fontSize: 18, fontWeight: '800', letterSpacing: -0.2 },
    feedCount: { overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: '#F3E8FF', color: '#6A1FA0', fontSize: 11.5, fontWeight: '800' },
    viewToggle: { flexDirection: 'row', alignSelf: 'flex-start', marginHorizontal: 16, marginBottom: 10, padding: 3, borderRadius: 999, backgroundColor: '#F1E5FA' },
    viewToggleButton: { minWidth: 78, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
    viewToggleButtonActive: { backgroundColor: '#FFFFFF' },
    viewToggleText: { color: '#6A5F76', fontSize: 12.5, fontWeight: '700' },
    viewToggleTextActive: { color: '#8B2FC9' },
    loader: { marginTop: 36 },
    list: { paddingHorizontal: 16, paddingBottom: 28, flexGrow: 1 },
    mapContainer: { flex: 1, position: 'relative', margin: 10, overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: '#DCE2EF' },
    map: { flex: 1 },
    mapEmpty: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(255,255,255,0.78)' },
    card: { marginBottom: 12, padding: 15, borderRadius: 20, borderWidth: 1, borderColor: '#EFE6F6', backgroundColor: '#FFFFFF' },
    cardTop: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    badges: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
    categoryBadge: { maxWidth: '75%', overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#F3E8FF', color: '#6A1FA0', fontSize: 11, fontWeight: '800' },
    recentBadge: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: '#FFEFE4', color: '#B4480E', fontSize: 11, fontWeight: '800' },
    demoBadge: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, backgroundColor: '#FFF0E8', color: '#A5410A', fontSize: 11, fontWeight: '800' },
    favoriteButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    listingRow: { flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 4 },
    companyLogo: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#F5EFFA' },
    companyLogoFallback: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#F3E8FF' },
    listingCopy: { flex: 1, minWidth: 0 },
    category: { color: '#8B2FC9', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
    listingTitle: { color: '#1B1A22', fontSize: 16.5, lineHeight: 21, fontWeight: '800' },
    company: { color: '#60646C', fontSize: 13, marginTop: 3 },
    transactionLabel: { color: '#176B55', fontSize: 12, fontWeight: '700', marginTop: 5 },
    metaRow: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
    price: { maxWidth: '58%', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#FFF0E7', color: '#B4480E', fontSize: 12, fontWeight: '800', overflow: 'hidden' },
    locationRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
    locationText: { flex: 1, color: '#667085', fontSize: 12 },
    descriptionPreview: { color: '#51565F', fontSize: 13, lineHeight: 18, marginTop: 7 },
    viewListingButton: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, backgroundColor: '#8B2FC9' },
    viewListingText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
    error: { color: '#A83232', paddingHorizontal: 14, paddingVertical: 5, fontSize: 12 },
    demoNotice: { color: '#8A5A12', backgroundColor: '#FFF4DC', marginHorizontal: 14, marginTop: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, fontSize: 12 },
    empty: { color: '#6B6478', textAlign: 'center', marginTop: 42, fontSize: 14 },
    modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.42)' },
    modalSheet: { maxHeight: '90%', padding: 18, paddingBottom: Platform.OS === 'ios' ? 34 : 18, borderTopLeftRadius: 18, borderTopRightRadius: 18, backgroundColor: '#FFFFFF' },
    applicationSheet: { width: '100%', maxWidth: 600, alignSelf: 'center', height: '94%', maxHeight: '94%', padding: 0, backgroundColor: '#FFFFFF', overflow: 'hidden' },
    applicationHeader: { minHeight: 58, paddingHorizontal: 12, marginBottom: 0, borderBottomWidth: 1, borderBottomColor: '#EEF0EE' },
    applicationHeaderButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    applicationScroll: { flex: 1 },
    applicationContent: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 26 },
    applicationJob: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: '#E8EBE9' },
    applicationJobLogo: { width: 48, height: 48, borderRadius: 8, backgroundColor: '#F1F2F1' },
    applicationJobLogoFallback: { width: 48, height: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4EBFA' },
    applicationJobCopy: { flex: 1, minWidth: 0 },
    applicationJobTitle: { color: '#202620', fontSize: 17, lineHeight: 23, fontWeight: '800' },
    applicationJobCompany: { color: '#606963', fontSize: 14, lineHeight: 20, marginTop: 2 },
    applicationJobLocation: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 },
    applicationJobLocationText: { flex: 1, color: '#69716E', fontSize: 12, lineHeight: 17 },
    applicationDemo: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 18, padding: 11, backgroundColor: '#FFF5E9', borderRadius: 8 },
    applicationDemoText: { color: '#99541A', fontSize: 10, fontWeight: '800' },
    applicationDemoDetail: { flex: 1, minWidth: 160, color: '#765F4D', fontSize: 12, lineHeight: 17 },
    applicationSectionHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginTop: 24, marginBottom: 3 },
    applicationSectionTitle: { flex: 1, color: '#252B27', fontSize: 16, fontWeight: '800' },
    applicationRequired: { color: '#7A837D', fontSize: 11 },
    resumePicker: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, padding: 12, borderWidth: 1, borderColor: '#DADFDA', borderRadius: 8, backgroundColor: '#FAFBFA' },
    resumePickerSelected: { borderColor: '#B9D8C6', backgroundColor: '#F5FAF6' },
    resumeIcon: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1E9F8' },
    resumeCopy: { flex: 1, minWidth: 0 },
    resumeTitle: { color: '#252B27', fontSize: 14, lineHeight: 19, fontWeight: '700' },
    resumeMeta: { color: '#7A837D', fontSize: 12, marginTop: 3 },
    privacyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 20 },
    applicationFooter: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#E8EBE9', backgroundColor: '#FFFFFF' },
    applicationSubmit: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 8, backgroundColor: '#252A30' },
    applicationSubmitText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    successContent: { alignItems: 'center', paddingVertical: 50 },
    successIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E5F3E9' },
    successTitle: { color: '#202620', fontSize: 20, fontWeight: '800', textAlign: 'center', marginTop: 18 },
    successDescription: { color: '#606963', fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8 },
    modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
    modalTitle: { flex: 1, color: '#202823', fontSize: 18, fontWeight: '800' },
    gallery: { width: '100%', aspectRatio: 1.4, borderRadius: 8, overflow: 'hidden', marginBottom: 12, backgroundColor: '#EEF0EE' },
    galleryImage: { height: '100%' },
    galleryPhoto: { width: '100%', height: '100%' },
    photoUnavailable: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
    photoUnavailableText: { color: '#68756B', fontSize: 13, textAlign: 'center' },
    noPhotos: { color: '#68756B', fontSize: 13, lineHeight: 19, paddingVertical: 12 },
    galleryArrow: { position: 'absolute', top: '42%', width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
    galleryArrowLeft: { left: 8 },
    galleryArrowRight: { right: 8 },
    galleryCount: { position: 'absolute', bottom: 8, right: 8, color: '#FFFFFF', backgroundColor: 'rgba(0,0,0,0.65)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, fontSize: 12, fontWeight: '700', overflow: 'hidden' },
    photoViewer: { ...StyleSheet.absoluteFillObject, backgroundColor: '#19151D', paddingHorizontal: 16 },
    photoViewerHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    photoViewerCount: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
    photoViewerClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    photoViewerImage: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' },
    photoViewerControls: { minHeight: 56, flexDirection: 'row', justifyContent: 'center', gap: 24 },
    photoViewerArrow: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#333333' },
    modalPrice: { color: '#8B2FC9', fontSize: 18, fontWeight: '800', marginTop: 6 },
    modalLocation: { color: '#657267', fontSize: 13, marginTop: 8 },
    jobCompany: { color: '#60646C', fontSize: 16, marginBottom: 8 },
    jobSection: { paddingVertical: 18, borderTopWidth: 1, borderTopColor: '#E8ECE8' },
    jobSectionTitle: { color: '#202823', fontSize: 18, fontWeight: '800', marginBottom: 4 },
    jobDetail: { color: '#39443C', fontSize: 14, lineHeight: 21, marginTop: 8 },
    jobLocation: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    applyButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 10, borderRadius: 8, backgroundColor: '#176B55' },
    formField: { marginTop: 14, gap: 6 },
    fieldLabel: { color: '#39443C', fontWeight: '700', fontSize: 13 },
    fieldInput: { minHeight: 48, borderWidth: 1, borderColor: '#DADFDA', borderRadius: 8, paddingHorizontal: 12, backgroundColor: '#FAFBFA', color: '#202823', fontSize: 14 },
    fieldMultiline: { minHeight: 90, paddingTop: 10, textAlignVertical: 'top' },
    privacyNote: { flex: 1, color: '#68756B', fontSize: 12, lineHeight: 18 },
    applicationError: { color: '#A83232', fontSize: 12, lineHeight: 17, marginBottom: 10 },
    disabled: { opacity: 0.6 },
    description: { color: '#39443C', fontSize: 14, lineHeight: 21, marginTop: 12 },
    demoNotice: { color: '#8B2FC9', fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 12 },
    demoContactError: { color: '#A83232', fontSize: 13, lineHeight: 18, marginTop: 10 },
    outlineButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 14, borderWidth: 1, borderColor: '#8B2FC9', borderRadius: 8 },
    outlineButtonText: { color: '#8B2FC9', fontSize: 13, fontWeight: '800' },
    contactButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 9, marginBottom: 12, borderRadius: 8, backgroundColor: '#8B2FC9' },
    contactText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  });
}