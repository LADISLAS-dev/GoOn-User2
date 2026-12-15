import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Archive, ArrowLeft, Briefcase, Car, ChevronDown, ChevronUp, Ellipsis, Eye, House, ImagePlus, LocateFixed, MapPin, Package, Plus, Wrench, X } from 'lucide-react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useLanguage } from '../context/LanguageContext';
import CurrencyPickerModal from '../components/CurrencyPickerModal';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { archiveMarketplaceListing, createMarketplaceListing, getMarketplaceApplicationResume, getMarketplaceApplications, getMarketplaceListings, getMarketplaceViewings, renewMarketplaceListing, updateAppointmentStatus, updateMarketplaceApplication, updateMarketplaceListing, uploadMarketplaceImage } from '../services/api';
import { formatMarketplaceLocation, updateMarketplaceLocation, validateMarketplaceListingForm } from '../utils/marketplaceListingForm';
import { resolveAvatarUri } from '../utils/profileUtils';
import { API_URL } from '../env';

const EMPTY_FORM = {
  title: '', description: '', category: '', listingType: '', price: '', currency: 'USD',
  location: '', latitude: '', longitude: '', image: '', images: [], status: 'draft', jobType: '', workMode: '', salaryPeriod: '', propertyTransaction: '', vehicleTransaction: '', rentalPeriod: '',
};
const TYPE_ICONS = { job: Briefcase, property: House, vehicle: Car, service: Wrench, item: Package, other: Ellipsis };
const BRAND = GOON_DESIGN_TOKENS.color.brand;

export default function ProMarketplaceListingsScreen({ companyId, navigation, initialListingId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [listings, setListings] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [canPublishOtherTypes, setCanPublishOtherTypes] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [busyRenewId, setBusyRenewId] = useState('');
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [currencyPickerVisible, setCurrencyPickerVisible] = useState(false);
  const [applicationsListing, setApplicationsListing] = useState(null);
  const [applications, setApplications] = useState([]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [applicationsPage, setApplicationsPage] = useState(1);
  const [applicationsPages, setApplicationsPages] = useState(0);
  const [applicationsError, setApplicationsError] = useState('');
  const [busyApplication, setBusyApplication] = useState('');
  const [viewingsListing, setViewingsListing] = useState(null);
  const [viewings, setViewings] = useState([]);
  const [viewingsPage, setViewingsPage] = useState(1);
  const [viewingsPages, setViewingsPages] = useState(0);
  const [viewingsLoading, setViewingsLoading] = useState(false);
  const [viewingsError, setViewingsError] = useState('');
  const [canManageViewings, setCanManageViewings] = useState(false);
  const [busyViewing, setBusyViewing] = useState('');

  const copy = isFrench
    ? { title: 'Annonces Marketplace', subtitle: 'Publiez des offres et annonces pour vos clients.', add: 'Nouvelle annonce', empty: 'Aucune annonce pour le moment.', draft: 'Brouillon', active: 'Publiée', archived: 'Archivée', expired: 'Expirée', publish: 'Publier', saveDraft: 'Enregistrer brouillon', edit: 'Modifier', archive: 'Archiver', renew: 'Renouveler', expiresOn: 'Expire le', titleField: 'Titre', description: 'Description', category: 'Catégorie', type: 'Type', price: 'Prix', currency: 'Devise', location: 'Lieu', latitude: 'Latitude', longitude: 'Longitude', image: 'Image (URL)', save: 'Enregistrer', cancel: 'Annuler', property: 'Immobilier', vehicle: 'Véhicule', job: 'Emploi', service: 'Service', item: 'Objet', other: 'Autre', error: 'Impossible de charger les annonces.' }
    : { title: 'Marketplace listings', subtitle: 'Publish offers and listings for your customers.', add: 'New listing', empty: 'No listings yet.', draft: 'Draft', active: 'Published', archived: 'Archived', expired: 'Expired', publish: 'Publish', saveDraft: 'Save draft', edit: 'Edit', archive: 'Archive', renew: 'Renew', expiresOn: 'Expires on', titleField: 'Title', description: 'Description', category: 'Category', type: 'Type', price: 'Price', currency: 'Currency', location: 'Location', latitude: 'Latitude', longitude: 'Longitude', image: 'Image (URL)', save: 'Save', cancel: 'Cancel', property: 'Property', vehicle: 'Vehicle', job: 'Job', service: 'Service', item: 'Item', other: 'Other', error: 'Unable to load listings.' };
  const styles = useMemo(() => createStyles(), []);
  const listingImages = Array.isArray(form.images) ? form.images : [];
  const listingTypes = canPublishOtherTypes ? ['job', 'property', 'vehicle', 'service', 'item', 'other'] : ['job'];

  const load = useCallback(async (silent = false) => {
    if (!companyId) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getMarketplaceListings(companyId, { limit: 50 });
      setListings(result?.data || []);
      setCanManage(Boolean(result?.capabilities?.canManage));
      setCanPublishOtherTypes(Boolean(result?.capabilities?.canPublishOtherTypes));
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [companyId, copy.error]);

  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  useEffect(() => {
    if (!companyId) setLoading(false);
  }, [companyId]);

  const openNew = () => {
    setError('');
    setEditingId('');
    setForm(EMPTY_FORM);
    setShowAdvanced(false);
    setEditorVisible(true);
  };

  const openEdit = (listing) => {
    setError('');
    setEditingId(String(listing._id));
    setShowAdvanced(Boolean(listing.coordinates?.latitude != null || listing.coordinates?.longitude != null || listing.images?.length));
    setForm({
      ...EMPTY_FORM,
      ...listing,
      price: listing.priceMinor == null ? '' : (listing.priceMinor / 100).toString(),
      latitude: listing.coordinates?.latitude == null ? '' : String(listing.coordinates.latitude),
      longitude: listing.coordinates?.longitude == null ? '' : String(listing.coordinates.longitude),
      image: '',
      images: Array.isArray(listing.images) ? [...listing.images] : [],
      status: listing.status || 'draft',
    });
    setEditorVisible(true);
  };

  const pickListingImage = async () => {
    try {
      const available = 10 - listingImages.length - (String(form.image || '').trim() ? 1 : 0);
      if (available <= 0) {
        setError(isFrench ? 'Ajoutez au maximum 10 photos.' : 'Add up to 10 photos.');
        return;
      }
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError(isFrench ? 'Autorisez l’accès aux photos pour ajouter une image.' : 'Allow photo access to add an image.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: available, quality: 0.85, exif: false });
      if (result.canceled || !result.assets?.[0]) return;
      if (result.assets.length > available) {
        setError(isFrench ? 'Ajoutez au maximum 10 photos.' : 'Add up to 10 photos.');
        return;
      }
      if (result.assets.some((asset) => (asset.fileSize || asset.file?.size || 0) > 10 * 1024 * 1024)) {
        setError(isFrench ? 'L’image doit faire moins de 10 Mo.' : 'The image must be under 10 MB.');
        return;
      }
      setUploadingImage(true);
      setError('');
      for (const asset of result.assets) {
        const image = await uploadMarketplaceImage(companyId, asset);
        if (!image) throw new Error(isFrench ? 'Image indisponible.' : 'Image unavailable.');
        setForm((current) => ({ ...current, images: [...(Array.isArray(current.images) ? current.images : []), image] }));
      }
    } catch (uploadError) {
      setError(uploadError?.response?.data?.error || (isFrench ? 'Impossible d’ajouter l’image.' : 'Unable to add the image.'));
    } finally {
      setUploadingImage(false);
    }
  };

  const useCurrentLocation = async () => {
    setLocating(true);
    setError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') throw new Error(isFrench ? 'Autorisez l’accès à votre position.' : 'Allow access to your location.');
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      let address = '';
      try {
        const places = await Location.reverseGeocodeAsync({ latitude, longitude });
        address = formatMarketplaceLocation(places?.[0]);
      } catch (_) {}
      setForm((current) => ({ ...current, location: (address || (isFrench ? 'Position actuelle' : 'Current location')).slice(0, 160), latitude: String(latitude), longitude: String(longitude) }));
    } catch (locationError) {
      setError(locationError?.message || (isFrench ? 'Impossible d’obtenir la position.' : 'Unable to get your location.'));
    } finally {
      setLocating(false);
    }
  };

  const locateListingAddress = async () => {
    if (!form.location.trim()) {
      setError(isFrench ? 'Saisissez une adresse ou une ville.' : 'Enter an address or city.');
      return;
    }
    setLocating(true);
    setError('');
    try {
      if (Platform.OS === 'web') throw new Error(isFrench ? 'La recherche d’adresse est disponible sur mobile.' : 'Address lookup is available on mobile.');
      if (Platform.OS === 'android') {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.status !== 'granted') throw new Error(isFrench ? 'Autorisez l’accès à la localisation.' : 'Allow location access.');
      }
      const results = await Location.geocodeAsync(form.location.trim());
      if (results.length !== 1 || !Number.isFinite(results[0].latitude) || !Number.isFinite(results[0].longitude)) throw new Error(isFrench ? 'Adresse introuvable ou imprécise. Précisez la ville et la rue.' : 'Address not found or ambiguous. Include the city and street.');
      setForm((current) => ({ ...current, latitude: String(results[0].latitude), longitude: String(results[0].longitude) }));
    } catch (locationError) {
      setError(locationError?.message || (isFrench ? 'Impossible de localiser cette adresse.' : 'Unable to locate this address.'));
    } finally {
      setLocating(false);
    }
  };

  const save = async () => {
    const validated = validateMarketplaceListingForm(form, isFrench);
    if (validated.error) {
      setError(validated.error);
      return;
    }
    setSaving(true);
    setError('');
    const payload = {
      title: form.title,
      description: form.description,
      category: form.category,
      listingType: form.listingType,
      jobType: form.jobType,
      workMode: form.workMode,
      salaryPeriod: form.salaryPeriod,
      propertyTransaction: form.propertyTransaction,
      vehicleTransaction: form.vehicleTransaction,
      rentalPeriod: form.rentalPeriod,
      priceMinor: validated.priceMinor,
      currency: validated.currency,
      location: form.location,
      coordinates: validated.coordinates || null,
      images: validated.images,
      status: form.status,
    };
    try {
      if (editingId) await updateMarketplaceListing(editingId, payload);
      else await createMarketplaceListing(companyId, payload);
      setEditorVisible(false);
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || (isFrench ? 'Impossible d’enregistrer l’annonce.' : 'Unable to save listing.'));
    } finally {
      setSaving(false);
    }
  };

  const archive = (listing) => Alert.alert(
    copy.archive,
    isFrench ? `Archiver « ${listing.title} » ?` : `Archive “${listing.title}”?`,
    [
      { text: copy.cancel, style: 'cancel' },
      { text: copy.archive, style: 'destructive', onPress: async () => {
        try {
          await archiveMarketplaceListing(listing._id);
          await load(true);
        } catch (archiveError) {
          setError(archiveError?.response?.data?.error || archiveError?.message || copy.error);
        }
      } },
    ],
  );

  const renew = async (listing) => {
    if (!listing?._id || busyRenewId) return;
    setBusyRenewId(String(listing._id));
    setError('');
    try {
      await renewMarketplaceListing(listing._id);
      await load(true);
    } catch (renewError) {
      setError(renewError?.response?.data?.error || renewError?.message || copy.error);
    } finally {
      setBusyRenewId('');
    }
  };

  const isExpiredListing = (item) => Boolean(item?.status === 'active' && item?.expiresAt && new Date(item.expiresAt).getTime() <= Date.now());
  const formatExpiryDate = (value) => new Date(value).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US', { day: '2-digit', month: 'short', year: 'numeric' });
  const statusLabel = (status) => copy[status] || status;
  const applicationStatuses = isFrench
    ? { received: 'Reçue', reviewing: 'En cours', accepted: 'Retenue', declined: 'Non retenue' }
    : { received: 'Received', reviewing: 'In review', accepted: 'Shortlisted', declined: 'Not selected' };
  const viewingStatuses = isFrench
    ? { pending: 'En attente', accepted: 'Confirmée', rejected: 'Refusée', cancelled: 'Annulée', completed: 'Terminée' }
    : { pending: 'Pending', accepted: 'Confirmed', rejected: 'Declined', cancelled: 'Cancelled', completed: 'Completed' };
  const jobOptions = isFrench
    ? { jobType: ['Type de contrat', [['full_time', 'Temps plein'], ['part_time', 'Temps partiel'], ['contract', 'Contrat'], ['internship', 'Stage']]], workMode: ['Mode de travail', [['onsite', 'Sur site'], ['hybrid', 'Hybride'], ['remote', 'À distance']]], salaryPeriod: ['Période de rémunération', [['hour', 'Par heure'], ['month', 'Par mois'], ['year', 'Par an']]] }
    : { jobType: ['Employment type', [['full_time', 'Full-time'], ['part_time', 'Part-time'], ['contract', 'Contract'], ['internship', 'Internship']]], workMode: ['Work mode', [['onsite', 'On-site'], ['hybrid', 'Hybrid'], ['remote', 'Remote']]], salaryPeriod: ['Pay period', [['hour', 'Per hour'], ['month', 'Per month'], ['year', 'Per year']]] };
  const categoryPlaceholders = isFrench
    ? { job: 'Ex. : informatique', property: 'Ex. : appartement', vehicle: 'Ex. : voiture', service: 'Ex. : nettoyage', item: 'Ex. : mobilier', other: 'Ex. : matériel' }
    : { job: 'e.g. Technology', property: 'e.g. Apartment', vehicle: 'e.g. Car', service: 'e.g. Cleaning', item: 'e.g. Furniture', other: 'e.g. Equipment' };

  const openApplications = async (listing) => {
    setApplicationsListing(listing);
    setApplications([]);
    setApplicationsPage(1);
    setApplicationsPages(0);
    setApplicationsError('');
    setApplicationsLoading(true);
    try {
      const result = await getMarketplaceApplications(listing._id);
      setApplications(result.data || []);
      setApplicationsPages(result.pagination?.pages || 0);
    } catch (loadError) {
      setApplicationsError(loadError?.response?.data?.error || (isFrench ? 'Impossible de charger les candidatures.' : 'Unable to load applications.'));
    } finally {
      setApplicationsLoading(false);
    }
  };

  const loadViewings = async (listing, page = 1) => {
    if (page === 1) {
      setViewingsListing(listing);
      setViewings([]);
      setViewingsPage(1);
      setViewingsPages(0);
      setCanManageViewings(false);
    }
    setViewingsLoading(true);
    setViewingsError('');
    try {
      const result = await getMarketplaceViewings(listing._id, page);
      setViewings((current) => page === 1 ? result.data || [] : [...current, ...(result.data || [])]);
      setViewingsPage(result.pagination?.page || page);
      setViewingsPages(result.pagination?.pages || 0);
      setCanManageViewings(Boolean(result.capabilities?.canManage));
    } catch (loadError) {
      setViewingsError(loadError?.response?.data?.error || (isFrench ? 'Impossible de charger les demandes de visite.' : 'Unable to load viewing requests.'));
    } finally {
      setViewingsLoading(false);
    }
  };

  const setViewingStatus = async (viewing, status) => {
    setBusyViewing(viewing._id);
    setViewingsError('');
    try {
      await updateAppointmentStatus(viewing._id, status);
      setViewings((current) => current.map((item) => item._id === viewing._id ? { ...item, status } : item));
    } catch (updateError) {
      setViewingsError(updateError?.response?.data?.error || (isFrench ? 'Impossible de modifier la demande.' : 'Unable to update the request.'));
    } finally {
      setBusyViewing('');
    }
  };

  useEffect(() => {
    if (initialListingId) openApplications({ _id: initialListingId, title: isFrench ? 'Offre d’emploi' : 'Job listing' });
  }, [initialListingId]);

  const loadMoreApplications = async () => {
    if (applicationsLoading || applicationsPage >= applicationsPages) return;
    setApplicationsLoading(true);
    setApplicationsError('');
    try {
      const result = await getMarketplaceApplications(applicationsListing._id, applicationsPage + 1);
      setApplications((current) => [...current, ...(result.data || [])]);
      setApplicationsPage(result.pagination.page);
      setApplicationsPages(result.pagination.pages);
    } catch (loadError) {
      setApplicationsError(loadError?.response?.data?.error || (isFrench ? 'Impossible de charger les candidatures.' : 'Unable to load applications.'));
    } finally {
      setApplicationsLoading(false);
    }
  };

  const setApplicationStatus = async (application, status) => {
    setBusyApplication(application._id);
    setApplicationsError('');
    try {
      const updated = await updateMarketplaceApplication(applicationsListing._id, application._id, status);
      setApplications((current) => current.map((item) => item._id === application._id ? updated : item));
    } catch (updateError) {
      setApplicationsError(updateError?.response?.data?.error || (isFrench ? 'Impossible de modifier le statut.' : 'Unable to update status.'));
    } finally {
      setBusyApplication('');
    }
  };

  const openResume = async (application) => {
    setApplicationsError('');
    try {
      const url = await getMarketplaceApplicationResume(applicationsListing._id, application._id);
      if (!url) throw new Error('Missing URL');
      await Linking.openURL(url);
    } catch (downloadError) {
      setApplicationsError(downloadError?.response?.data?.error || (isFrench ? 'Impossible d’ouvrir le CV.' : 'Unable to open the resume.'));
    }
  };

  const renderListing = ({ item }) => {
    const expired = isExpiredListing(item);
    return (
    <View style={styles.listing}>
      <View style={styles.listingTop}>
        <View style={styles.flex}>
          <Text style={styles.listingTitle} numberOfLines={2}>{item.title}</Text>
          <Text style={styles.meta}>{item.category} · {copy[item.listingType] || item.listingType}</Text>
        </View>
        <Text style={[styles.status, item.status === 'active' && !expired && styles.statusActive, expired && styles.statusExpired]}>{expired ? copy.expired : statusLabel(item.status)}</Text>
      </View>
      {item.expiresAt ? <Text style={[styles.meta, expired && styles.statusExpired]}>{copy.expiresOn} {formatExpiryDate(item.expiresAt)}</Text> : null}
      {item.location ? <View style={styles.location}><MapPin size={14} color="#567167" /><Text style={styles.meta}>{item.location}</Text></View> : null}
      {item.priceMinor != null ? <Text style={styles.price}>{(item.priceMinor / 100).toLocaleString(isFrench ? 'fr-FR' : 'en-US', { style: 'currency', currency: item.currency || 'USD' })}</Text> : null}
      {typeof item.viewCount === 'number' ? <View style={styles.viewCountRow}><Eye size={14} color="#68636F" /><Text style={styles.viewCountText}>{item.viewCount} {isFrench ? 'visiteurs uniques connectés' : 'unique signed-in visitors'}</Text></View> : null}
      <View style={styles.actions}>
        {canManage && item.listingType === 'job' ? <TouchableOpacity style={styles.secondaryButton} onPress={() => openApplications(item)}><Text style={styles.secondaryText}>{isFrench ? 'Candidatures' : 'Applications'}</Text></TouchableOpacity> : null}
        {item.listingType === 'property' ? <TouchableOpacity style={styles.secondaryButton} onPress={() => loadViewings(item)} accessibilityRole="button"><Text style={styles.secondaryText}>{isFrench ? 'Demandes de visite' : 'Viewing requests'}</Text></TouchableOpacity> : null}
        {canManage && item.status === 'active' ? <TouchableOpacity style={[styles.secondaryButton, Boolean(busyRenewId) && { opacity: 0.5 }]} disabled={Boolean(busyRenewId)} onPress={() => renew(item)} accessibilityRole="button" accessibilityLabel={copy.renew}><Text style={styles.secondaryText}>{copy.renew}</Text></TouchableOpacity> : null}
        {canManage ? <TouchableOpacity style={styles.secondaryButton} onPress={() => openEdit(item)}><Text style={styles.secondaryText}>{copy.edit}</Text></TouchableOpacity> : null}
        {canManage ? <TouchableOpacity style={styles.iconButton} onPress={() => archive(item)} accessibilityRole="button" accessibilityLabel={copy.archive}><Archive size={16} color="#9A3D45" /></TouchableOpacity> : null}
      </View>
    </View>
    );
  };

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.header} edges={['top']}>
        {initialListingId ? <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour' : 'Back'}><ArrowLeft size={21} color="#202823" /></TouchableOpacity> : null}
        <View style={styles.flex}>
          <Text style={styles.title}>{canPublishOtherTypes ? copy.title : (isFrench ? 'Offres d’emploi' : 'Job listings')}</Text>
          <Text style={styles.subtitle}>{canPublishOtherTypes ? copy.subtitle : (isFrench ? 'Publiez vos offres et consultez les candidatures.' : 'Publish jobs and review applications.')}</Text>
        </View>
        {canManage ? <TouchableOpacity style={styles.addButton} onPress={openNew} accessibilityRole="button" accessibilityLabel={copy.add}><Plus size={18} color="#FFFFFF" /><Text style={styles.addButtonText}>{isFrench ? 'Ajouter' : 'Add'}</Text></TouchableOpacity> : null}
      </SafeAreaView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!loading && !error && !canManage ? <Text style={styles.permissionNotice}>{isFrench ? 'Votre compte peut consulter les offres, mais ne peut pas les publier.' : 'Your account can view listings but cannot publish them.'}</Text> : null}
      {loading ? <ActivityIndicator style={styles.loader} color="#176B55" /> : (
        <FlatList
          data={listings}
          keyExtractor={(item) => String(item._id)}
          renderItem={renderListing}
          contentContainerStyle={styles.list}
          refreshing={refreshing}
          onRefresh={() => load(true)}
          ListEmptyComponent={!error ? <Text style={styles.empty}>{copy.empty}</Text> : null}
        />
      )}
      <Modal visible={editorVisible} animationType="slide" onRequestClose={() => { if (!saving && !uploadingImage && !locating) { setEditorVisible(false); setError(''); } }}>
        <SafeAreaProvider>
        <SafeAreaView style={styles.editorRoot} edges={['top']}>
          <StatusBar barStyle="dark-content" />
          <View style={styles.editorHeader}>
            <View style={styles.flex}><Text style={styles.editorEyebrow}>{isFrench ? 'ANNONCES' : 'CLASSIFIEDS'}</Text><Text style={styles.editorTitle}>{editingId ? (isFrench ? 'Modifier l’annonce' : 'Edit listing') : copy.add}</Text></View>
            <TouchableOpacity style={styles.editorClose} onPress={() => { setEditorVisible(false); setError(''); }} disabled={saving || uploadingImage || locating} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={20} color="#202823" /></TouchableOpacity>
          </View>
          <KeyboardAvoidingView style={[styles.flex, styles.editorBody]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.editorForm} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} pointerEvents={saving || uploadingImage || locating ? 'none' : 'auto'}>
            <View style={styles.editorSection}>
              <Text style={styles.editorSectionTitle}>{isFrench ? 'Type d’annonce' : 'Listing type'}</Text>
              <View style={styles.typeGrid}>{listingTypes.map((type) => {
                const Icon = TYPE_ICONS[type];
                const selected = form.listingType === type;
                return <TouchableOpacity key={type} disabled={uploadingImage || saving} onPress={() => setForm((current) => ({ ...current, listingType: type, ...(current.listingType !== type ? { propertyTransaction: '', vehicleTransaction: '', rentalPeriod: '' } : {}) }))} style={[styles.typeOption, selected && styles.typeOptionSelected]} accessibilityRole="button" accessibilityState={{ selected, disabled: uploadingImage || saving }}>
                  <Icon size={20} color={selected ? BRAND : '#68736D'} />
                  <Text style={[styles.typeOptionText, selected && styles.typeOptionTextSelected]} numberOfLines={2}>{copy[type]}</Text>
                </TouchableOpacity>;
              })}</View>
            </View>
            <View style={styles.editorSection}>
              <Text style={styles.editorSectionTitle}>{isFrench ? 'Les détails' : 'Listing details'}</Text>
              <Field label={copy.titleField} required value={form.title} onChangeText={(title) => setForm((current) => ({ ...current, title }))} maxLength={120} />
              <Field label={copy.category} required placeholder={categoryPlaceholders[form.listingType] || copy.category} value={form.category} onChangeText={(category) => setForm((current) => ({ ...current, category }))} maxLength={80} />
              <Field label={copy.description} value={form.description} onChangeText={(description) => setForm((current) => ({ ...current, description }))} multiline maxLength={4000} />
            </View>
            {['property', 'vehicle'].includes(form.listingType) ? <View style={styles.field}>
              <Text style={styles.fieldLabel}>{isFrench ? 'Type d’offre' : 'Offer type'}</Text>
              <View style={styles.typeRow}>{['sale', 'rent'].map((value) => {
                const field = form.listingType === 'property' ? 'propertyTransaction' : 'vehicleTransaction';
                return <TouchableOpacity key={value} onPress={() => setForm((current) => ({ ...current, [field]: value, rentalPeriod: value === 'rent' ? current.rentalPeriod : '' }))} style={[styles.typeChip, form[field] === value && styles.typeChipSelected]} accessibilityRole="button" accessibilityState={{ selected: form[field] === value }}><Text style={[styles.typeChipText, form[field] === value && styles.typeChipTextSelected]}>{value === 'sale' ? (isFrench ? 'À vendre' : 'For sale') : (isFrench ? 'À louer' : 'For rent')}</Text></TouchableOpacity>;
              })}</View>
              {(form.propertyTransaction === 'rent' || form.vehicleTransaction === 'rent') ? <><Text style={styles.fieldLabel}>{isFrench ? 'Période du loyer' : 'Rental price period'}</Text><View style={styles.typeRow}>{[['day', isFrench ? 'Par jour' : 'Per day'], ['month', isFrench ? 'Par mois' : 'Per month'], ['year', isFrench ? 'Par an' : 'Per year']].map(([value, label]) => <TouchableOpacity key={value} onPress={() => setForm((current) => ({ ...current, rentalPeriod: current.rentalPeriod === value ? '' : value }))} style={[styles.typeChip, form.rentalPeriod === value && styles.typeChipSelected]} accessibilityRole="button" accessibilityState={{ selected: form.rentalPeriod === value }}><Text style={[styles.typeChipText, form.rentalPeriod === value && styles.typeChipTextSelected]}>{label}</Text></TouchableOpacity>)}</View></> : null}
            </View> : null}
            {form.listingType === 'job' ? Object.entries(jobOptions).map(([field, [label, options]]) => <View key={field} style={styles.field}><Text style={styles.fieldLabel}>{label}</Text><View style={styles.typeRow}>{options.map(([value, optionLabel]) => <TouchableOpacity key={value} onPress={() => setForm((current) => ({ ...current, [field]: current[field] === value ? '' : value }))} style={[styles.typeChip, form[field] === value && styles.typeChipSelected]} accessibilityRole="button" accessibilityState={{ selected: form[field] === value }}><Text style={[styles.typeChipText, form[field] === value && styles.typeChipTextSelected]}>{optionLabel}</Text></TouchableOpacity>)}</View></View>) : null}
            <View style={styles.editorSection}>
            <Text style={styles.editorSectionTitle}>{isFrench ? 'Prix et localisation' : 'Price & location'}</Text>
            <View style={styles.coordinateRow}>
            <View style={styles.priceField}>
            <Field label={form.listingType === 'job' ? (isFrench ? 'Rémunération' : 'Salary') : copy.price} value={form.price} onChangeText={(price) => setForm((current) => ({ ...current, price }))} keyboardType="decimal-pad" />
            </View><View style={styles.currencyField}>
            <View style={styles.field}><Text style={styles.fieldLabel}>{copy.currency}</Text><TouchableOpacity style={styles.currencyButton} onPress={() => setCurrencyPickerVisible(true)} accessibilityRole="button" accessibilityLabel={`${copy.currency}: ${form.currency}`}><Text style={styles.currencyValue}>{form.currency}</Text><ChevronDown size={16} color="#68636F" /></TouchableOpacity></View>
            </View></View>
            <Field label={copy.location} placeholder={isFrench ? 'Adresse, ville ou région' : 'Address, city or region'} value={form.location} onChangeText={(location) => setForm((current) => updateMarketplaceLocation(current, location))} maxLength={160} />
            <View style={styles.locationActions}>
              <TouchableOpacity style={styles.locationAction} onPress={locateListingAddress} accessibilityRole="button"><MapPin size={16} color={BRAND} /><Text style={styles.locationActionText}>{isFrench ? 'Localiser l’adresse' : 'Locate address'}</Text></TouchableOpacity>
              <TouchableOpacity style={styles.locationAction} onPress={useCurrentLocation} accessibilityRole="button"><LocateFixed size={16} color={BRAND} /><Text style={styles.locationActionText}>{isFrench ? 'Ma position' : 'My location'}</Text></TouchableOpacity>
            </View>
            {locating ? <ActivityIndicator color={BRAND} /> : form.latitude && form.longitude ? <Text style={styles.locationConfirmed}>{isFrench ? 'Position visible sur la carte publique' : 'Location visible on the public map'}</Text> : null}
            </View>
            {form.listingType && form.listingType !== 'job' ? <View style={styles.editorSection}>
            <Text style={styles.editorSectionTitle}>{isFrench ? 'Photo' : 'Photo'}</Text>
            {listingImages.length ? <View style={styles.photoGrid}>{listingImages.map((image, index) => <View style={styles.photoPreview} key={`${image}-${index}`}><TouchableOpacity style={styles.photoImage} onPress={() => setForm((current) => ({ ...current, images: [current.images[index], ...current.images.filter((_, imageIndex) => imageIndex !== index)] }))} disabled={uploadingImage || index === 0} accessibilityRole="button" accessibilityLabel={isFrench ? `Définir la photo ${index + 1} en couverture` : `Set photo ${index + 1} as cover`}><Image source={{ uri: resolveAvatarUri(image, API_URL) }} style={styles.photoImage} resizeMode="cover" /></TouchableOpacity><TouchableOpacity style={styles.photoRemove} onPress={() => setForm((current) => ({ ...current, images: current.images.filter((_, imageIndex) => imageIndex !== index) }))} disabled={uploadingImage} accessibilityRole="button" accessibilityLabel={`${isFrench ? 'Retirer la photo' : 'Remove photo'} ${index + 1}`}><X size={18} color="#FFFFFF" /></TouchableOpacity>{index === 0 ? <Text style={styles.photoCover}>{isFrench ? 'Couverture' : 'Cover'}</Text> : null}</View>)}</View> : null}
            <TouchableOpacity style={styles.photoButton} onPress={pickListingImage} disabled={uploadingImage || saving || listingImages.length + (String(form.image || '').trim() ? 1 : 0) >= 10} accessibilityRole="button">
              {uploadingImage ? <ActivityIndicator color={BRAND} /> : <ImagePlus size={19} color={BRAND} />}
              <View style={styles.flex}><Text style={styles.photoButtonTitle}>{uploadingImage ? (isFrench ? 'Ajout en cours…' : 'Uploading…') : (isFrench ? 'Ajouter des photos' : 'Add photos')}</Text><Text style={styles.photoButtonHint}>{isFrench ? `${listingImages.length}/10 photos · 10 Mo max. par photo` : `${listingImages.length}/10 photos · 10 MB max. each`}</Text></View>
            </TouchableOpacity>
            <TouchableOpacity style={styles.advancedToggle} onPress={() => setShowAdvanced((current) => !current)} accessibilityRole="button" accessibilityState={{ expanded: showAdvanced }}><Text style={styles.advancedText}>{isFrench ? 'Options avancées' : 'Advanced options'}</Text>{showAdvanced ? <ChevronUp size={18} color="#526057" /> : <ChevronDown size={18} color="#526057" />}</TouchableOpacity>
            {showAdvanced ? <><View style={styles.coordinateRow}>
              <View style={styles.flex}><Field label={copy.latitude} value={form.latitude} onChangeText={(latitude) => setForm((current) => ({ ...current, latitude }))} keyboardType="decimal-pad" /></View>
              <View style={styles.flex}><Field label={copy.longitude} value={form.longitude} onChangeText={(longitude) => setForm((current) => ({ ...current, longitude }))} keyboardType="decimal-pad" /></View>
            </View>
            <Field label={copy.image} value={form.image} onChangeText={(image) => setForm((current) => ({ ...current, image }))} autoCapitalize="none" />
            </> : null}</View> : null}
          </ScrollView>
          <SafeAreaView style={styles.editorFooter} edges={['bottom']}>
            <View style={styles.editorFooterInner}>
            {error ? <Text style={styles.editorError} accessibilityRole="alert">{error}</Text> : null}
            <View style={styles.visibilityRow}><Text style={styles.visibilityLabel}>{isFrench ? 'Statut' : 'Status'}</Text><View style={styles.statusControl}>{(form.status === 'archived' ? ['archived', 'draft', 'active'] : ['draft', 'active']).map((status) => <TouchableOpacity key={status} disabled={saving || uploadingImage || locating} onPress={() => setForm((current) => ({ ...current, status }))} style={[styles.statusOption, form.status === status && styles.statusOptionSelected]} accessibilityRole="button" accessibilityState={{ selected: form.status === status, disabled: saving || uploadingImage || locating }}><Text style={[styles.statusOptionText, form.status === status && styles.statusOptionTextSelected]}>{statusLabel(status)}</Text></TouchableOpacity>)}</View></View>
            <TouchableOpacity style={[styles.editorSave, (saving || uploadingImage || locating) && styles.disabled]} onPress={save} disabled={saving || uploadingImage || locating} accessibilityRole="button">
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveText}>{form.status === 'active' ? (isFrench ? 'Publier l’annonce' : 'Publish listing') : form.status === 'draft' ? (isFrench ? 'Enregistrer le brouillon' : 'Save draft') : copy.save}</Text>}
            </TouchableOpacity>
            </View>
          </SafeAreaView>
          </KeyboardAvoidingView>
          <CurrencyPickerModal visible={currencyPickerVisible} selected={form.currency} onSelect={(currency) => setForm((current) => ({ ...current, currency }))} onClose={() => setCurrencyPickerVisible(false)} locale={isFrench ? 'fr' : 'en'} title={isFrench ? 'Choisir une devise' : 'Choose currency'} searchPlaceholder={isFrench ? 'Rechercher une devise' : 'Search currency'} />
        </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
      <Modal visible={Boolean(viewingsListing)} animationType="slide" onRequestClose={() => setViewingsListing(null)}>
        <SafeAreaProvider>
        <SafeAreaView style={[styles.root, styles.modalSafeArea]} edges={['top', 'bottom']}>
          <View style={styles.modalBody}>
          <View style={styles.modalHeader}>
            <View style={styles.flex}><Text style={styles.modalTitle}>{isFrench ? 'Demandes de visite' : 'Viewing requests'}</Text><Text style={styles.meta} numberOfLines={1}>{viewingsListing?.title}</Text></View>
            <TouchableOpacity onPress={() => setViewingsListing(null)} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={21} color="#202823" /></TouchableOpacity>
          </View>
          {viewingsError ? <Text style={styles.error}>{viewingsError}</Text> : null}
          {viewingsLoading && !viewings.length ? <ActivityIndicator style={styles.loader} color="#176B55" /> : <FlatList
            data={viewings}
            keyExtractor={(item) => String(item._id)}
            contentContainerStyle={styles.list}
            ListEmptyComponent={!viewingsError ? <Text style={styles.empty}>{isFrench ? 'Aucune demande de visite pour le moment.' : 'No viewing requests yet.'}</Text> : null}
            ListFooterComponent={viewingsPage < viewingsPages ? <TouchableOpacity style={styles.secondaryButton} disabled={viewingsLoading} onPress={() => loadViewings(viewingsListing, viewingsPage + 1)} accessibilityRole="button"><Text style={styles.secondaryText}>{viewingsLoading ? '...' : (isFrench ? 'Voir plus de demandes' : 'Load more requests')}</Text></TouchableOpacity> : null}
            renderItem={({ item }) => <View style={styles.listing}>
              <View style={styles.listingTop}><View style={styles.flex}><Text style={styles.listingTitle}>{item.senderId?.name || (isFrench ? 'Client' : 'Customer')}</Text><Text style={styles.meta}>{item.date ? new Date(item.date).toLocaleString(isFrench ? 'fr-FR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</Text></View><Text style={styles.statusActive}>{viewingStatuses[item.status] || item.status}</Text></View>
              <Text style={styles.applicationMessage}>{item.message}</Text>
              {canManageViewings && item.status === 'pending' ? <View style={styles.actions}><TouchableOpacity style={styles.secondaryButton} disabled={Boolean(busyViewing)} onPress={() => setViewingStatus(item, 'accepted')} accessibilityRole="button"><Text style={styles.secondaryText}>{isFrench ? 'Confirmer la visite' : 'Confirm viewing'}</Text></TouchableOpacity><TouchableOpacity style={styles.iconButton} disabled={Boolean(busyViewing)} onPress={() => setViewingStatus(item, 'rejected')} accessibilityRole="button" accessibilityLabel={isFrench ? 'Refuser la visite' : 'Decline viewing'}><X size={16} color="#9A3D45" /></TouchableOpacity></View> : null}
            </View>}
          />}
          </View>
        </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
      <Modal visible={Boolean(applicationsListing)} animationType="slide" onRequestClose={() => setApplicationsListing(null)}>
        <SafeAreaProvider>
        <SafeAreaView style={[styles.root, styles.modalSafeArea]} edges={['top', 'bottom']}>
          <View style={styles.modalBody}>
          <View style={styles.modalHeader}>
            <View style={styles.flex}><Text style={styles.modalTitle}>{isFrench ? 'Candidatures' : 'Applications'}</Text><Text style={styles.meta} numberOfLines={1}>{applicationsListing?.title}</Text></View>
            <TouchableOpacity onPress={() => setApplicationsListing(null)} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={21} color="#202823" /></TouchableOpacity>
          </View>
          {applicationsError ? <Text style={styles.error}>{applicationsError}</Text> : null}
          {applicationsLoading && !applications.length ? <ActivityIndicator style={styles.loader} color="#176B55" /> : <FlatList
            data={applications}
            keyExtractor={(item) => String(item._id)}
            contentContainerStyle={styles.list}
            ListEmptyComponent={!applicationsError ? <Text style={styles.empty}>{isFrench ? 'Aucune candidature pour le moment.' : 'No applications yet.'}</Text> : null}
            ListFooterComponent={applicationsPage < applicationsPages ? <TouchableOpacity style={styles.secondaryButton} onPress={loadMoreApplications} disabled={applicationsLoading}><Text style={styles.secondaryText}>{applicationsLoading ? '...' : (isFrench ? 'Voir plus de candidatures' : 'Load more applications')}</Text></TouchableOpacity> : null}
            renderItem={({ item }) => <View style={styles.listing}>
              <View style={styles.listingTop}><View style={styles.flex}><Text style={styles.listingTitle}>{item.name}</Text><Text style={styles.meta}>{new Date(item.createdAt).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US')}</Text></View><Text style={styles.statusActive}>{applicationStatuses[item.status]}</Text></View>
              <Text style={styles.contactDetail}>{item.email}</Text><Text style={styles.contactDetail}>{item.phone}</Text>
              {item.message ? <Text style={styles.applicationMessage}>{item.message}</Text> : null}
              <TouchableOpacity style={styles.secondaryButton} onPress={() => openResume(item)}><Text style={styles.secondaryText}>{isFrench ? 'Ouvrir le CV' : 'Open resume'} · {item.resumeName}</Text></TouchableOpacity>
              <View style={styles.applicationStatusRow}>{Object.entries(applicationStatuses).map(([status, label]) => <TouchableOpacity key={status} disabled={Boolean(busyApplication)} onPress={() => setApplicationStatus(item, status)} style={[styles.typeChip, item.status === status && styles.typeChipSelected]} accessibilityRole="button" accessibilityState={{ selected: item.status === status, disabled: Boolean(busyApplication) }}><Text style={[styles.typeChipText, item.status === status && styles.typeChipTextSelected]}>{label}</Text></TouchableOpacity>)}</View>
            </View>}
          />}
          </View>
        </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </SafeAreaView>
  );
}

function Field({ label, required, placeholder, ...props }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}{required ? ' *' : ''}</Text>
      <TextInput {...props} accessibilityLabel={label} style={[styles.input, props.multiline && styles.multiline]} placeholder={placeholder || label} placeholderTextColor="#909990" />
    </View>
  );
}

const styles = createStyles();
function createStyles() {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: '#F5F7F4' },
    modalSafeArea: { backgroundColor: '#FFFFFF' },
    modalBody: { flex: 1, backgroundColor: '#F5F7F4' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, borderBottomWidth: 1, borderBottomColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    flex: { flex: 1 },
    title: { color: '#202823', fontSize: 21, fontWeight: '800' },
    subtitle: { color: '#68756B', fontSize: 13, marginTop: 4 },
    addButton: { minHeight: 42, flexDirection: 'row', gap: 5, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#176B55' },
    addButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
    permissionNotice: { color: '#68756B', paddingHorizontal: 18, paddingTop: 12, fontSize: 13, lineHeight: 19 },
    loader: { marginTop: 36 },
    list: { padding: 14, gap: 10, flexGrow: 1 },
    listing: { padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    listingTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    listingTitle: { color: '#202823', fontSize: 16, fontWeight: '800' },
    meta: { color: '#68756B', fontSize: 12, marginTop: 5 },
    status: { color: '#68756B', fontSize: 11, fontWeight: '700' },
    statusActive: { color: '#176B55' },
    statusExpired: { color: '#9A3D45' },
    location: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
    price: { color: '#176B55', fontSize: 15, fontWeight: '800', marginTop: 8 },
    viewCountRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 9 },
    viewCountText: { color: '#68636F', fontSize: 12, flexShrink: 1 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 },
    secondaryButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#E8F2ED' },
    secondaryText: { color: '#176B55', fontWeight: '700', fontSize: 12 },
    iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#FBEDEE' },
    empty: { color: '#68756B', textAlign: 'center', marginTop: 48, fontSize: 14 },
    error: { color: '#A83232', margin: 14, fontSize: 13 },
    modalHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    modalTitle: { color: '#202823', fontSize: 18, fontWeight: '800' },
    editorRoot: { flex: 1, backgroundColor: '#FFFFFF' },
    editorBody: { backgroundColor: GOON_DESIGN_TOKENS.color.light.background },
    editorHeader: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#E8ECE9', backgroundColor: '#FFFFFF' },
    editorEyebrow: { color: BRAND, fontSize: 10, fontWeight: '800' },
    editorTitle: { color: '#202823', fontSize: 19, fontWeight: '800', marginTop: 3 },
    editorClose: { width: 42, height: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 8, backgroundColor: '#F3F4F3' },
    editorForm: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 28, gap: 22, maxWidth: 680, width: '100%', alignSelf: 'center' },
    editorSection: { gap: 13 },
    editorSectionTitle: { color: '#252C27', fontSize: 16, fontWeight: '800' },
    typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    typeOption: { width: '31.5%', minHeight: 76, justifyContent: 'center', alignItems: 'flex-start', gap: 8, padding: 11, borderWidth: 1, borderColor: '#E0E6E1', borderRadius: 8, backgroundColor: '#FFFFFF' },
    typeOptionSelected: { borderColor: BRAND, backgroundColor: '#F6EEFA' },
    typeOptionText: { color: '#58645C', fontSize: 12, lineHeight: 16, fontWeight: '700' },
    typeOptionTextSelected: { color: BRAND },
    priceField: { flex: 2, minWidth: 0 },
    currencyField: { flex: 1, minWidth: 0 },
    currencyButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#E3E0E7', backgroundColor: '#FFFFFF' },
    currencyValue: { color: '#19171D', fontSize: 14, fontWeight: '700' },
    locationActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    locationAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#F1E8F7' },
    locationActionText: { color: BRAND, fontSize: 12, fontWeight: '700' },
    locationConfirmed: { color: '#157347', fontSize: 12, fontWeight: '700' },
    advancedToggle: { minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#E5EAE6' },
    advancedText: { color: '#34433A', fontSize: 13, fontWeight: '700' },
    photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    photoPreview: { width: '31%', aspectRatio: 1, borderRadius: 8, overflow: 'hidden', backgroundColor: '#E8ECE9' },
    photoImage: { width: '100%', height: '100%' },
    photoRemove: { position: 'absolute', top: 8, right: 8, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(24,30,26,0.8)' },
    photoCover: { position: 'absolute', bottom: 6, left: 6, color: '#FFFFFF', backgroundColor: 'rgba(24,30,26,0.8)', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, fontSize: 10, fontWeight: '700', overflow: 'hidden' },
    photoButton: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: '#DDE4DE', borderRadius: 8, backgroundColor: '#FFFFFF' },
    photoButtonTitle: { color: '#303A32', fontSize: 13, fontWeight: '700' },
    photoButtonHint: { color: '#7A857C', fontSize: 11, marginTop: 3 },
    editorFooter: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderTopColor: '#E2E8E3', backgroundColor: '#FFFFFF' },
    editorFooterInner: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 10 },
    visibilityRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
    visibilityLabel: { color: '#526057', fontSize: 12, fontWeight: '700' },
    statusControl: { flexDirection: 'row', padding: 3, borderRadius: 8, backgroundColor: '#EEF1EE' },
    statusOption: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 6 },
    statusOptionSelected: { backgroundColor: '#FFFFFF' },
    statusOptionText: { color: '#6B766E', fontSize: 12, fontWeight: '700' },
    statusOptionTextSelected: { color: BRAND },
    editorSave: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: BRAND },
    editorError: { color: '#A83232', fontSize: 12, lineHeight: 17 },
    form: { padding: 18, gap: 12 },
    field: { gap: 6 },
    fieldLabel: { color: '#455248', fontSize: 12, fontWeight: '700' },
    input: { minHeight: 44, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: GOON_DESIGN_TOKENS.color.light.border, backgroundColor: '#FFFFFF', color: '#202823', fontSize: 14 },
    multiline: { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
    typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    typeChip: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#E8ECE8' },
    typeChipSelected: { backgroundColor: BRAND },
    typeChipText: { color: '#526057', fontSize: 12, fontWeight: '700' },
    typeChipTextSelected: { color: '#FFFFFF' },
    coordinateRow: { flexDirection: 'row', gap: 10 },
    saveButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 9, backgroundColor: '#176B55' },
    saveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    disabled: { opacity: 0.6 },
    contactDetail: { color: '#39443C', fontSize: 14, marginTop: 7 },
    applicationMessage: { color: '#526057', fontSize: 14, lineHeight: 20, marginVertical: 10 },
    applicationStatusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 },
  });
}