import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Image, ImageBackground, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Bell, Bike, CalendarDays, CarFront, Check, ChevronLeft, ChevronRight, Clock3, CreditCard, Grid2X2, Heart, ImagePlus, LayoutDashboard, MapPin, Minus, Pencil, Phone, Plus, Search, ShoppingBag, SlidersHorizontal, Sparkles, Star, Tags, Trash2, Truck, UserRound, X } from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';
import { getVehicleRentalCardImage, getVehicleRentalDisplayName, getVehicleRentalImageSet, getVehicleRentalKind, getVehicleRentalPriceUnit, getVehicleRentalPriceUnitLabel, getVehicleRentalVocabulary } from '../utils/vehicleRentalPresentation';
import BusinessAddressLink from './BusinessAddressLink';

const ACCENT = '#F47732';
const INK = '#211D1B';
const MUTED = '#857D78';
const LINE = '#EFE5DE';
function displayPrice(service, isFrench) {
  const price = Number(service?.price);
  if (!Number.isFinite(price) || price <= 0) return isFrench ? 'Sur demande' : 'Price on request';
  return isFrench ? `${price.toLocaleString('fr-FR')} $` : `$${price.toFixed(2)}`;
}

function rentalUnitWord(service, isFrench) {
  const unit = getVehicleRentalPriceUnit(service);
  if (unit === 'week') return isFrench ? 'par semaine' : 'per week';
  if (unit === 'month') return isFrench ? 'par mois' : 'per month';
  return isFrench ? 'par jour' : 'per day';
}

function getServiceImages(service) {
  const images = Array.isArray(service?.images) ? service.images : [];
  return [...new Set([...images, service?.image].map((image) => String(image || '').trim()).filter(Boolean))];
}

function serviceKey(service, index = 0) {
  return String(service?._id || service?.id || service?.name || `service-${index}`);
}

function getRentalCategoryIcon(label) {
  const value = String(label || '').toLowerCase();
  if (/motor|moto|scooter/.test(value)) return Bike;
  if (/truck|van|camion|utilitaire|fourgon/.test(value)) return Truck;
  return CarFront;
}

export const DEFAULT_BEAUTY_SERVICE_CATEGORIES = [
  { id: 'hair', fr: 'Coiffure', en: 'Hairdressing', terms: ['hair', 'coiff', 'coupe', 'barber', 'brushing', 'salon'] },
  { id: 'color', fr: 'Coloration', en: 'Hair Color', terms: ['color', 'balayage', 'm[eè]che', 'highlight'] },
  { id: 'care', fr: 'Soins', en: 'Oil Treatment', terms: ['soin', 'care', 'facial', 'visage', 'massage'] },
  { id: 'nails', fr: 'Ongles', en: 'Nails', terms: ['ongle', 'nail', 'manucure', 'pedicure', 'pédicure'] },
  { id: 'makeup', fr: 'Maquillage', en: 'Makeup', terms: ['maquillage', 'makeup', 'make-up'] },
];

function getBeautyServiceCategories(company) {
  const stored = Array.isArray(company?.serviceCategories) && company.serviceCategories.length
    ? company.serviceCategories
    : Array.isArray(company?.beautyServiceCategories) && company.beautyServiceCategories.length
      ? company.beautyServiceCategories
    : DEFAULT_BEAUTY_SERVICE_CATEGORIES;
  return stored.map((category) => {
    const defaults = DEFAULT_BEAUTY_SERVICE_CATEGORIES.find((item) => item.id === category.id);
    return { ...defaults, ...category, terms: defaults?.terms || [] };
  });
}

function getCompanyServiceCategories(company, isBeautyBusiness, services = []) {
  const stored = Array.isArray(company?.serviceCategories) && company.serviceCategories.length
    ? company.serviceCategories
    : Array.isArray(company?.beautyServiceCategories) && company.beautyServiceCategories.length
      ? company.beautyServiceCategories
      : null;
  if (stored) return stored.map((category) => ({ ...category, terms: [] }));
  if (isBeautyBusiness) return getBeautyServiceCategories(company);

  const categories = new Map();
  services.forEach((service) => {
    const label = String(service?.vehicleType || service?.category || service?.categoryLabel || '').trim();
    const id = String(service?.categoryId || normalizeServiceCategoryKey(label)).trim();
    if (id && label && !categories.has(id)) categories.set(id, { id, fr: label, en: label, label, terms: [] });
  });
  return [...categories.values()];
}

function normalizeServiceCategoryKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function getMatchingServiceCategory(service, categories) {
  const serviceCategoryId = String(service?.categoryId || '').trim().toLowerCase();
  const serviceLabels = [service?.vehicleType, service?.category, service?.categoryLabel, service?.type]
    .map((label) => String(label || '').trim())
    .filter(Boolean);
  const normalizedServiceLabels = serviceLabels.map(normalizeServiceCategoryKey);
  const serviceText = `${service?.name || ''} ${service?.description || ''} ${serviceLabels.join(' ')}`;

  return categories.find((category) => {
    const categoryId = String(category?.id || '').trim().toLowerCase();
    if (serviceCategoryId && serviceCategoryId === categoryId) return true;

    const categoryLabels = [category?.fr, category?.en, category?.label]
      .map((label) => String(label || '').trim())
      .filter(Boolean);
    const normalizedCategoryLabels = categoryLabels.map(normalizeServiceCategoryKey);
    if (normalizedServiceLabels.some((label) => normalizedCategoryLabels.includes(label) || label === categoryId)) return true;

    return (category?.terms || []).some((term) => new RegExp(term, 'i').test(serviceText));
  });
}

function BeautyFashionUserHome({ company, services, isFrench, user, onBookService, onViewServiceDetails, onOpenNotifications, onOpenLocation, businessTypeLabel, isBeautyBusiness, isVehicleRental = false, accentColor, designVisual, paymentOptions, activityFeed }) {
  const { width } = useWindowDimensions();
  const safeAreaInsets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [rentalExplore, setRentalExplore] = useState(false);
  const [rentalFiltersVisible, setRentalFiltersVisible] = useState(false);
  const [serviceFiltersVisible, setServiceFiltersVisible] = useState(false);
  const [rentalBrandFilter, setRentalBrandFilter] = useState('');
  const [rentalTypeFilter, setRentalTypeFilter] = useState('');
  const [rentalPickupLocation, setRentalPickupLocation] = useState(String(company?.location || company?.address || company?.city || '').trim());
  const [rentalPickupDraft, setRentalPickupDraft] = useState('');
  // The card shows the saved address; the field starts empty for a new address.
  const openRentalPickup = () => {
    setRentalPickupDraft('');
    setRentalPickupModalVisible(true);
  };
  const openRentalPickupInMaps = async () => {
    const address = String(rentalPickupLocation || company?.location || company?.address || '').trim();
    if (!address) return;
    const url = Platform.OS === 'ios'
      ? `http://maps.apple.com/?q=${encodeURIComponent(address)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) await Linking.openURL(url);
    } catch (_) {
      // Keep the sheet open when no map app is available.
    }
  };
  const applyRentalPickup = () => {
    Keyboard.dismiss();
    const next = String(rentalPickupDraft || '').trim()
      || String(company?.location || company?.address || company?.city || '').trim();
    setRentalPickupLocation(next);
    setRentalPickupModalVisible(false);
  };
  const [rentalPickupModalVisible, setRentalPickupModalVisible] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [sortByPrice, setSortByPrice] = useState(false);
  const [servicePriceFilter, setServicePriceFilter] = useState('all');
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const [selectedService, setSelectedService] = useState(null);
  const [selectedServiceImageIndex, setSelectedServiceImageIndex] = useState(0);
  const [savedIds, setSavedIds] = useState([]);
  const [basket, setBasket] = useState([]);
  const [basketVisible, setBasketVisible] = useState(false);
  const [loadedSavedKey, setLoadedSavedKey] = useState('');
  const savedKey = `goon.beauty.services.saved.${company?._id || company?.id || 'company'}.${user?._id || user?.firebaseUid || 'guest'}`;
  const cardWidth = Math.max(92, Math.floor((width - 47) / 2));
  const experienceLayoutId = company?.businessExperience?.layoutId || 'booking';
  const isPortfolioLayout = experienceLayoutId === 'portfolio';
  const isConsultingLayout = experienceLayoutId === 'consulting';
  const isProfessionalLayout = experienceLayoutId === 'professional';
  const categories = useMemo(() => {
    const categoryMap = new Map();
    getCompanyServiceCategories(company, isBeautyBusiness, services).forEach((category) => {
        categoryMap.set(category.id, {
          ...category,
          label: isFrench ? (category.fr || category.en) : (category.en || category.fr || category.label),
        });
    });
    services.forEach((service) => {
      const categoryId = String(service?.categoryId || '').trim();
      const knownCategory = getMatchingServiceCategory(
        service,
        [...categoryMap.values(), ...getCompanyServiceCategories(company, isBeautyBusiness, services)],
      );
      const label = String(service?.vehicleType || service?.category || service?.categoryLabel || service?.type || '')
        .trim() || (knownCategory ? (isFrench ? knownCategory.fr : knownCategory.en) : categoryId);
      if (!label) return;
      const id = categoryId || knownCategory?.id || normalizeServiceCategoryKey(label);
      if (!categoryMap.has(id)) categoryMap.set(id, { id, label, terms: [] });
    });
    return [
      { id: 'all', fr: 'Tout', en: 'All', label: isFrench ? 'Tout' : 'All', terms: [] },
      ...categoryMap.values(),
    ];
  }, [company, company?.serviceCategories, company?.beautyServiceCategories, isFrench, isBeautyBusiness, services]);
  const rentalBrands = useMemo(() => [...new Set(services.map((service) => String(service?.brand || '').trim()).filter(Boolean))].sort(), [services]);
  const rentalTypes = useMemo(() => [...new Set(services.map((service) => String(service?.vehicleType || service?.category || service?.categoryLabel || '').trim()).filter(Boolean))].sort(), [services]);
  const hasPricedServices = services.some((service) => Number.isFinite(Number(service?.price)) && Number(service?.price) > 0);
  const hasRequestPriceServices = services.some((service) => !Number.isFinite(Number(service?.price)) || Number(service?.price) <= 0);
  const companyTypeLabel = businessTypeLabel || (isFrench ? 'Beauté & mode' : 'Beauty & Fashion');
  const rentalKind = getVehicleRentalKind(company, services);
  const rentalVocabulary = isVehicleRental ? getVehicleRentalVocabulary(rentalKind, isFrench) : null;
  const rentalImageSet = getVehicleRentalImageSet(rentalKind);
  const copy = isFrench
    ? {
        greeting: 'Bonjour !', search: 'Rechercher un service ou une catégorie', welcome: 'Bienvenue chez', book: 'Réserver',
        category: isVehicleRental ? 'Catégories populaires' : isBeautyBusiness ? 'Catégorie' : 'Catégories', services: isBeautyBusiness ? 'Prestations' : companyTypeLabel, allServices: isBeautyBusiness ? 'Prestations' : 'Services', seeAll: 'Voir tout', exploreCars: rentalVocabulary?.explore || 'Explorer les véhicules', rentalSearch: rentalVocabulary?.search || 'Rechercher un véhicule', viewDetails: 'Voir le véhicule', findCar: rentalVocabulary?.find || 'Trouvez le véhicule idéal', pickupLocation: 'Lieu de prise en charge', pickupPending: 'Lieu à confirmer avec l’entreprise', rentalSubtitle: (count) => `${count} offre${count > 1 ? 's' : ''} de location`, featuredCars: rentalVocabulary?.featured || 'Véhicules en vedette', popularRentals: `Autres locations de ${rentalVocabulary?.plural || 'véhicules'}`,
        addToBasket: 'Ajouter à la demande', basket: 'Ma demande', basketCount: (count) => `${count} prestation${count > 1 ? 's' : ''} sélectionnée${count > 1 ? 's' : ''}`, reviewBasket: 'Vérifier ma demande', sendRequest: 'Choisir une date et envoyer la demande', sendRequestWithPayment: 'Choisir une date et payer', remove: 'Retirer',
        saved: 'Favoris', nearby: 'À la une', noServices: 'Aucune prestation disponible pour le moment.', filters: 'Filtres', sortBy: 'Trier par', relevance: 'À la une', priceLowToHigh: 'Prix croissant', priceType: 'Tarification', allPrices: 'Tous les tarifs', fixedPrice: 'Tarif défini', onRequest: 'Sur demande', allCategories: 'Toutes les catégories', resetFilters: 'Réinitialiser', applyFilters: 'Afficher les résultats', allOnRequest: 'Toutes les prestations sont sur demande.', allFixedPrices: 'Toutes les prestations affichent un tarif.',
      }
    : {
        greeting: 'Good morning!', search: 'Search services or categories', welcome: 'Welcome to', book: 'Book Now',
        category: isVehicleRental ? 'Popular categories' : isBeautyBusiness ? 'Category' : 'Categories', services: isBeautyBusiness ? 'Services' : companyTypeLabel, allServices: 'Services', seeAll: 'See All', exploreCars: rentalVocabulary?.explore || 'Explore vehicles', rentalSearch: rentalVocabulary?.search || 'Search vehicles, brands, models', viewDetails: 'View details', findCar: rentalVocabulary?.find || 'Find your perfect vehicle', pickupLocation: 'Pick-up location', pickupPending: 'Confirm pick-up location with the company', rentalSubtitle: (count) => `${count} rental offer${count === 1 ? '' : 's'}`, featuredCars: rentalVocabulary?.featured || 'Featured vehicles', popularRentals: `More ${rentalVocabulary?.plural || 'rentals'}`,
        addToBasket: 'Add to request', basket: 'My request', basketCount: (count) => `${count} service${count === 1 ? '' : 's'} selected`, reviewBasket: 'Review request', sendRequest: 'Choose a date and send request', sendRequestWithPayment: 'Choose date and payment', remove: 'Remove',
        saved: 'Saved', nearby: 'Featured', noServices: 'No services available yet.', filters: 'Filters', sortBy: 'Sort by', relevance: 'Featured', priceLowToHigh: 'Price: low to high', priceType: 'Pricing', allPrices: 'All pricing', fixedPrice: 'Price listed', onRequest: 'Price on request', allCategories: 'All categories', resetFilters: 'Reset filters', applyFilters: 'Show results', allOnRequest: 'All offers are priced on request.', allFixedPrices: 'All offers have a listed price.',
      };
  const cover = company?.carouselImages?.[0] || company?.backgroundImage || services.find((service) => service?.image)?.image || '';
  const avatar = user?.avatar ? resolveAvatarUri(user.avatar, API_URL) : company?.logo ? resolveAvatarUri(company.logo, API_URL) : '';
  const userName = String(user?.name || user?.displayName || '').trim().split(/\s+/)[0] || company?.name || (isFrench ? 'Bienvenue' : 'Welcome');

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(savedKey)
      .then((stored) => {
        if (!active) return;
        const parsed = JSON.parse(stored || '[]');
        setSavedIds(Array.isArray(parsed) ? parsed.map(String) : []);
      })
      .catch(() => { if (active) setSavedIds([]); })
      .finally(() => { if (active) setLoadedSavedKey(savedKey); });
    return () => { active = false; };
  }, [savedKey]);

  useEffect(() => {
    if (loadedSavedKey === savedKey) AsyncStorage.setItem(savedKey, JSON.stringify(savedIds)).catch(() => {});
  }, [savedIds, savedKey, loadedSavedKey]);

  useEffect(() => {
    setSelectedCategory('all');
    setRentalExplore(false);
    setRentalBrandFilter('');
    setRentalTypeFilter('');
    setRentalPickupLocation(String(company?.location || company?.address || company?.city || '').trim());
    setServicePriceFilter('all');
    setSortByPrice(false);
    setShowSavedOnly(false);
  }, [company?._id, company?.id]);

  useEffect(() => {
    if (!categories.some((category) => category.id === selectedCategory)) {
      setSelectedCategory(isBeautyBusiness && categories.some((category) => category.id === 'hair') ? 'hair' : 'all');
    }
  }, [categories, isBeautyBusiness, selectedCategory]);

  const matchingServices = useMemo(() => {
    let rows = services.filter((service) => {
      const text = `${service?.brand || ''} ${service?.name || ''} ${service?.description || ''} ${service?.vehicleType || ''} ${service?.fuelType || ''} ${service?.transmission || ''} ${service?.category || ''} ${service?.type || ''}`.toLocaleLowerCase();
      const matchesQuery = !query.trim() || text.includes(query.trim().toLocaleLowerCase());
      const matchesCategory = selectedCategory === 'all'
        || getMatchingServiceCategory(service, categories)?.id === selectedCategory;
      const hasFixedPrice = Number.isFinite(Number(service?.price)) && Number(service?.price) > 0;
      const matchesPriceType = servicePriceFilter === 'all'
        || (servicePriceFilter === 'fixed' && hasFixedPrice)
        || (servicePriceFilter === 'request' && !hasFixedPrice);
      const matchesBrand = !isVehicleRental || !rentalBrandFilter || String(service?.brand || '').trim() === rentalBrandFilter;
      const serviceType = String(service?.vehicleType || service?.category || service?.categoryLabel || '').trim();
      const matchesType = !isVehicleRental || !rentalTypeFilter || serviceType === rentalTypeFilter;
      return matchesQuery && matchesCategory && matchesPriceType && matchesBrand && matchesType;
    });
    if (showSavedOnly) rows = rows.filter((service, index) => savedIds.includes(serviceKey(service, index)));
    if (sortByPrice) rows = [...rows].sort((a, b) => (Number(a?.price) || Number.MAX_SAFE_INTEGER) - (Number(b?.price) || Number.MAX_SAFE_INTEGER));
    return rows;
  }, [services, categories, selectedCategory, servicePriceFilter, query, showSavedOnly, savedIds, sortByPrice, isVehicleRental, rentalBrandFilter, rentalTypeFilter]);

  const rentalFeaturedServices = isVehicleRental && !rentalExplore ? matchingServices.slice(0, 1) : matchingServices;
  const rentalMoreServices = isVehicleRental && !rentalExplore ? matchingServices.slice(1) : [];
  const selectedCategoryLabel = categories.find((filter) => filter.id === selectedCategory)?.label || copy.services;
  const selectedServiceImages = getServiceImages(selectedService);
  const selectedServiceImage = selectedServiceImages[selectedServiceImageIndex] || selectedServiceImages[0] || '';

  const getServiceCardImage = (service, indexHint) => {
    const storedImages = getServiceImages(service);
    if (!isVehicleRental) return storedImages[0] || cover;
    const serviceIndex = Number.isInteger(indexHint)
      ? indexHint
      : Math.max(0, services.findIndex((item) => serviceKey(item) === serviceKey(service)));
    return getVehicleRentalCardImage(service, serviceIndex, rentalKind);
  };

  const openServiceDetails = (service) => {
    if (onViewServiceDetails) {
      onViewServiceDetails({
        ...service,
        selectedImage: getServiceCardImage(service),
        ...(isVehicleRental ? { rentalPickupLocation } : {}),
      });
      return;
    }
    setSelectedService(service);
    setSelectedServiceImageIndex(0);
  };

  const isInBasket = (service) => basket.some((item) => serviceKey(item) === serviceKey(service));
  const basketQuantity = (service) => basket.find((item) => serviceKey(item) === serviceKey(service))?.quantity || 0;
  const addBasketItem = (service) => {
    setBasket((current) => {
      const existing = current.find((item) => serviceKey(item) === serviceKey(service));
      if (!existing) return [...current, { ...service, quantity: 1 }];
      if (existing.quantity >= 10) return current;
      return current.map((item) => serviceKey(item) === serviceKey(service) ? { ...item, quantity: item.quantity + 1 } : item);
    });
  };
  const changeBasketQuantity = (service, delta) => {
    setBasket((current) => current.flatMap((item) => {
      if (serviceKey(item) !== serviceKey(service)) return [item];
      const quantity = Math.min(10, Math.max(0, item.quantity + delta));
      return quantity ? [{ ...item, quantity }] : [];
    }));
  };
  const basketUnitCount = basket.reduce((total, item) => total + Number(item.quantity || 0), 0);
  const basketHasPrices = basket.length > 0 && basket.every((item) => Number.isFinite(Number(item.price)) && Number(item.price) > 0);
  const basketPriceTotal = basketHasPrices
    ? basket.reduce((total, item) => total + Number(item.price) * Number(item.quantity || 1), 0)
    : null;
  const basketCanPayOnline = basketHasPrices && Boolean(paymentOptions?.stripe || paymentOptions?.paypal);
  const basketTotalLabel = basketPriceTotal === null
    ? (isFrench ? 'À confirmer' : 'To be confirmed')
    : isFrench ? `${basketPriceTotal.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} $` : `$${basketPriceTotal.toFixed(2)}`;
  const submitBasket = () => {
    if (!basket.length) return;
    const selectedServices = basket.map((item) => ({
      ...item,
      quantity: Math.max(1, Number(item.quantity) || 1),
      ...(isVehicleRental ? { rentalPickupLocation } : {}),
    }));
    setBasketVisible(false);
    setBasket([]);
    onBookService?.(selectedServices);
  };

  const requestSelectedService = () => {
    if (!selectedService) return;
    addBasketItem({
      ...selectedService,
      selectedImage: selectedServiceImage,
      selectedImageIndex: selectedServiceImageIndex,
    });
    setSelectedService(null);
  };

  const toggleSaved = (service, index) => {
    const id = serviceKey(service, index);
    setSavedIds((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]);
  };

  const renderServiceCard = (service, index) => {
    const serviceId = serviceKey(service, index);
    const saved = savedIds.includes(serviceId);
    const image = getServiceCardImage(service, index);
    const serviceCategory = getMatchingServiceCategory(service, categories)?.label
      || String(service?.category || service?.categoryLabel || '').trim();
        return (
          <View key={serviceId} style={[
            homeStyles.providerCard,
            !isVehicleRental && isPortfolioLayout && homeStyles.providerCardPortfolio,
            !isVehicleRental && isConsultingLayout && homeStyles.providerCardConsulting,
            !isVehicleRental && isProfessionalLayout && [homeStyles.providerCardProfessional, { borderLeftColor: accentColor || ACCENT }],
            isVehicleRental && isProfessionalLayout && { borderLeftWidth: 3, borderLeftColor: accentColor || ACCENT },
            isVehicleRental && [homeStyles.rentalListingCard, { backgroundColor: '#FFFFFF', borderColor: designVisual?.shape || LINE, borderLeftColor: accentColor || ACCENT }],
            { width: isVehicleRental ? Math.min(width - 72, 292) : isPortfolioLayout || isConsultingLayout || isProfessionalLayout ? '100%' : cardWidth },
          ]}>
        <TouchableOpacity style={[
          homeStyles.providerImageWrap,
          !isVehicleRental && isPortfolioLayout && homeStyles.providerImagePortfolio,
          !isVehicleRental && isConsultingLayout && homeStyles.providerImageConsulting,
          !isVehicleRental && isProfessionalLayout && homeStyles.providerImageProfessional,
          isVehicleRental && homeStyles.rentalListingImageWrap,
        ]} onPress={() => openServiceDetails(service)} activeOpacity={0.9}>
          {image ? <Image source={{ uri: resolveAvatarUri(image, API_URL) }} style={homeStyles.providerImage} /> : <View style={homeStyles.providerImageFallback}><Sparkles size={22} color="#F47732" /></View>}
        </TouchableOpacity>
        <TouchableOpacity style={[homeStyles.heartButton, isVehicleRental && homeStyles.rentalListingHeart]} onPress={() => toggleSaved(service, index)} accessibilityRole="button" accessibilityLabel={saved ? (isFrench ? 'Retirer des favoris' : 'Remove saved') : (isFrench ? 'Ajouter aux favoris' : 'Save service')}>
          <Heart size={13} color={saved ? (accentColor || ACCENT) : '#211D1B'} fill={saved ? (accentColor || ACCENT) : 'transparent'} />
        </TouchableOpacity>
        {isVehicleRental ? (
          <TouchableOpacity style={homeStyles.rentalListingInfo} onPress={() => openServiceDetails(service)} activeOpacity={0.85}>
            {company?.location ? <BusinessAddressLink style={homeStyles.rentalLocationRow} address={company.location} onPress={onOpenLocation} isFrench={isFrench} textStyle={[homeStyles.rentalLocation, { color: designVisual?.muted || MUTED }]} iconColor={designVisual?.muted || MUTED} iconSize={11} /> : null}
            <View style={homeStyles.rentalListingTitleRow}>
              <Text style={[homeStyles.rentalListingName, { color: designVisual?.text || INK }]} numberOfLines={2}>{getVehicleRentalDisplayName(service) || service?.name}</Text>
              <Text style={[homeStyles.rentalListingPrice, { color: accentColor || ACCENT }]} numberOfLines={2}>{displayPrice(service, isFrench)}{Number(service?.price) > 0 ? ` ${getVehicleRentalPriceUnitLabel(service, isFrench)}` : ''}</Text>
            </View>
            {service?.description ? <Text style={[homeStyles.rentalListingDescription, { color: designVisual?.muted || MUTED }]} numberOfLines={2}>{service.description}</Text> : null}
            {serviceCategory ? <Text style={[homeStyles.providerCategory, { color: accentColor || ACCENT }]} numberOfLines={1}>{serviceCategory}</Text> : null}
          </TouchableOpacity>
        ) : (
          <View style={homeStyles.providerBottomRow}>
            <TouchableOpacity style={homeStyles.providerInfo} onPress={() => openServiceDetails(service)} activeOpacity={0.85}>
              {serviceCategory ? <Text style={[homeStyles.providerCategory, { color: accentColor || ACCENT }]} numberOfLines={1}>{serviceCategory}</Text> : null}
              <Text style={homeStyles.providerName} numberOfLines={1}>{service?.name}</Text>
              {service?.description ? <Text style={homeStyles.providerDescription} numberOfLines={2}>{service.description}</Text> : null}
              <Text style={homeStyles.price} numberOfLines={1}>{displayPrice(service, isFrench)}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[homeStyles.bookButton, { backgroundColor: accentColor || ACCENT }]} onPress={() => addBasketItem(service)} accessibilityRole="button" accessibilityLabel={`${copy.addToBasket} ${service?.name}`}>
              <Plus size={14} color="#FFFFFF" />
              {isInBasket(service) ? <Text style={homeStyles.basketQuantityBadge}>{basketQuantity(service)}</Text> : null}
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  const renderRentalExploreCard = (service, index) => {
    const saved = savedIds.includes(serviceKey(service, index));
    const storedImages = getServiceImages(service);
    const image = service?.imageSource === 'owner'
      ? storedImages[0] || rentalImageSet[index % rentalImageSet.length]
      : rentalImageSet[index % rentalImageSet.length];
    const category = getMatchingServiceCategory(service, categories)?.label || service?.category || '';
    return (
      <View key={serviceKey(service, index)} style={[homeStyles.rentalExploreCard, { borderLeftColor: accentColor || ACCENT }]}>
        <TouchableOpacity style={homeStyles.rentalExploreMain} onPress={() => openServiceDetails(service)} activeOpacity={0.88}>
          <Image source={{ uri: resolveAvatarUri(image, API_URL) }} style={homeStyles.rentalExploreImage} />
          <View style={homeStyles.rentalExploreCopy}>
            {!!category ? <Text style={[homeStyles.rentalExploreCategory, { color: accentColor || ACCENT }]} numberOfLines={1}>{category}</Text> : null}
            <Text style={[homeStyles.rentalExploreName, { color: designVisual?.text || INK }]} numberOfLines={2}>{getVehicleRentalDisplayName(service)}</Text>
            {!!service.description ? <Text style={[homeStyles.rentalExploreDescription, { color: designVisual?.muted || MUTED }]} numberOfLines={2}>{service.description}</Text> : null}
            {!!company?.location ? <BusinessAddressLink style={homeStyles.rentalLocationRow} address={company.location} onPress={onOpenLocation} isFrench={isFrench} textStyle={[homeStyles.rentalLocation, { color: designVisual?.muted || MUTED }]} iconColor={designVisual?.muted || MUTED} iconSize={11} /> : null}
          </View>
        </TouchableOpacity>
        <View style={homeStyles.rentalExploreSide}>
          <TouchableOpacity style={homeStyles.rentalExploreHeart} onPress={() => toggleSaved(service, index)} accessibilityRole="button" accessibilityLabel={saved ? (isFrench ? 'Retirer des favoris' : 'Remove saved') : (isFrench ? 'Ajouter aux favoris' : 'Save vehicle')}>
            <Heart size={16} color={saved ? accentColor || ACCENT : MUTED} fill={saved ? accentColor || ACCENT : 'transparent'} />
          </TouchableOpacity>
          <Text style={[homeStyles.rentalExplorePrice, { color: designVisual?.text || INK }]}>{displayPrice(service, isFrench)}</Text>
          {Number(service.price) > 0 ? <Text style={[homeStyles.rentalPerDay, { color: designVisual?.muted || MUTED }]}>{rentalUnitWord(service, isFrench)}</Text> : null}
          <TouchableOpacity style={[homeStyles.rentalDetailsButton, { borderColor: accentColor || ACCENT }]} onPress={() => openServiceDetails(service)} accessibilityRole="button">
            <Text style={[homeStyles.rentalDetailsButtonText, { color: accentColor || ACCENT }]}>{copy.viewDetails}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderRentalFeaturedCard = (service, index) => {
    const saved = savedIds.includes(serviceKey(service, index));
    const image = getServiceCardImage(service, index);
    const serviceCategory = getMatchingServiceCategory(service, categories)?.label
      || String(service?.category || service?.categoryLabel || '').trim();
        return (
          <View key={serviceKey(service, index)} style={[homeStyles.rentalFeaturedCard, { backgroundColor: '#FFFFFF', borderColor: designVisual?.shape || LINE }]}>
        <View style={homeStyles.rentalFeaturedImageWrap}>
          <TouchableOpacity style={homeStyles.rentalFeaturedImageAction} onPress={() => openServiceDetails(service)} activeOpacity={0.9}>
            <Image source={{ uri: resolveAvatarUri(image, API_URL) }} style={homeStyles.rentalFeaturedImage} />
          </TouchableOpacity>
          <TouchableOpacity style={homeStyles.rentalFeaturedHeart} onPress={() => toggleSaved(service, index)} accessibilityRole="button" accessibilityLabel={saved ? (isFrench ? 'Retirer des favoris' : 'Remove saved') : (isFrench ? 'Ajouter aux favoris' : 'Save vehicle')}>
            <Heart size={16} color={saved ? accentColor || ACCENT : INK} fill={saved ? accentColor || ACCENT : 'transparent'} />
          </TouchableOpacity>
        </View>
        <View style={homeStyles.rentalFeaturedInfo}>
          {company?.location ? <BusinessAddressLink style={homeStyles.rentalLocationRow} address={company.location} onPress={onOpenLocation} isFrench={isFrench} textStyle={[homeStyles.rentalLocation, { color: designVisual?.muted || MUTED }]} iconColor={designVisual?.muted || MUTED} iconSize={11} /> : null}
          <View style={homeStyles.rentalFeaturedTitleRow}>
            <View style={homeStyles.rentalFeaturedTitleCopy}>
              {!!serviceCategory ? <Text style={[homeStyles.rentalExploreCategory, { color: accentColor || ACCENT }]} numberOfLines={1}>{serviceCategory}</Text> : null}
              <Text style={[homeStyles.rentalFeaturedName, { color: designVisual?.text || INK }]} numberOfLines={2}>{getVehicleRentalDisplayName(service)}</Text>
            </View>
            <Text style={[homeStyles.rentalFeaturedPrice, { color: accentColor || ACCENT }]} numberOfLines={2}>
              {displayPrice(service, isFrench)}{Number(service.price) > 0 ? ` ${getVehicleRentalPriceUnitLabel(service, isFrench)}` : ''}
            </Text>
          </View>
          {service?.description ? <Text style={[homeStyles.rentalExploreDescription, { color: designVisual?.muted || MUTED }]} numberOfLines={2}>{service.description}</Text> : null}
          {(service?.seats || service?.transmission || service?.fuelType) ? (
            <View style={homeStyles.rentalFeaturedSpecs}>
              {service.seats ? <Text style={homeStyles.rentalFeaturedSpec}>{service.seats} {isFrench ? 'places' : 'seats'}</Text> : null}
              {service.transmission ? <Text style={homeStyles.rentalFeaturedSpec}>{service.transmission}</Text> : null}
              {service.fuelType ? <Text style={homeStyles.rentalFeaturedSpec}>{service.fuelType}</Text> : null}
            </View>
          ) : null}
          {(service.rating || service.reviewCount) ? <Text style={homeStyles.rentalFeaturedRating}>★ {service.rating || ''}{service.reviewCount ? ` (${service.reviewCount})` : ''}</Text> : null}
          <TouchableOpacity style={[homeStyles.rentalFeaturedButton, { backgroundColor: accentColor || ACCENT }]} onPress={() => openServiceDetails(service)} accessibilityRole="button">
            <Text style={homeStyles.rentalFeaturedButtonText}>{copy.viewDetails}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };
  return (
    <View style={[homeStyles.safeArea, isVehicleRental && { backgroundColor: designVisual?.background || '#F7F1EC' }]}>
      <ScrollView style={[homeStyles.mainContent, isVehicleRental && { backgroundColor: designVisual?.background || '#F7F1EC' }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={homeStyles.content}>
        {isVehicleRental && rentalExplore ? (
          <View style={homeStyles.rentalExploreHeader}>
            <TouchableOpacity style={homeStyles.rentalExploreBack} onPress={() => setRentalExplore(false)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour aux véhicules en vedette' : 'Back to featured vehicles'}>
              <ChevronLeft size={17} color={designVisual?.text || INK} />
            </TouchableOpacity>
            <View style={homeStyles.rentalExploreHeaderCopy}>
              <Text style={[homeStyles.rentalExploreTitle, { color: designVisual?.text || INK }]}>{copy.exploreCars}</Text>
              <Text style={[homeStyles.rentalExploreCount, { color: designVisual?.muted || MUTED }]}>{matchingServices.length} {isFrench ? 'offres' : 'listings'}</Text>
            </View>
          </View>
        ) : null}
        <View style={homeStyles.searchRow}>
          <View style={[homeStyles.searchBox, isVehicleRental && { borderWidth: 1, borderColor: designVisual?.shape || LINE }]}>
            <Search size={15} color={isVehicleRental ? (designVisual?.muted || MUTED) : MUTED} />
            <TextInput value={query} onChangeText={setQuery} placeholder={isVehicleRental ? copy.rentalSearch : copy.search} placeholderTextColor={isVehicleRental ? (designVisual?.muted || MUTED) : MUTED} style={homeStyles.searchInput} autoCorrect={false} autoCapitalize="none" returnKeyType="search" />
          </View>
          <TouchableOpacity style={[homeStyles.filterButton, isVehicleRental && { borderWidth: 1, borderColor: designVisual?.shape || LINE }]} onPress={() => isVehicleRental ? setRentalFiltersVisible(true) : setServiceFiltersVisible(true)} accessibilityRole="button" accessibilityLabel={isVehicleRental ? (isFrench ? 'Filtres des véhicules' : 'Vehicle filters') : copy.filters}>
            <SlidersHorizontal size={17} color={isVehicleRental ? (accentColor || ACCENT) : INK} />
          </TouchableOpacity>
        </View>
        {isVehicleRental && rentalExplore ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={homeStyles.rentalFilterRow}>
            <TouchableOpacity style={[homeStyles.rentalFilterChip, rentalBrandFilter && homeStyles.rentalFilterChipActive]} onPress={() => setRentalFiltersVisible(true)} accessibilityRole="button">
              <Text style={[homeStyles.rentalFilterText, rentalBrandFilter && homeStyles.rentalFilterTextActive]}>{isFrench ? 'Marque' : 'Brand'}{rentalBrandFilter ? ` · ${rentalBrandFilter}` : ''}</Text>
              <ChevronRight size={12} color={rentalBrandFilter ? '#FFFFFF' : MUTED} />
            </TouchableOpacity>
            <TouchableOpacity style={[homeStyles.rentalFilterChip, sortByPrice && homeStyles.rentalFilterChipActive]} onPress={() => setSortByPrice((current) => !current)} accessibilityRole="button" accessibilityState={{ selected: sortByPrice }}>
              <Text style={[homeStyles.rentalFilterText, sortByPrice && homeStyles.rentalFilterTextActive]}>{isFrench ? 'Prix' : 'Price'}{sortByPrice ? ' ↑' : ''}</Text>
              <ChevronRight size={12} color={sortByPrice ? '#FFFFFF' : MUTED} />
            </TouchableOpacity>
            <TouchableOpacity style={[homeStyles.rentalFilterChip, rentalTypeFilter && homeStyles.rentalFilterChipActive]} onPress={() => setRentalFiltersVisible(true)} accessibilityRole="button">
              <Text style={[homeStyles.rentalFilterText, rentalTypeFilter && homeStyles.rentalFilterTextActive]}>{isFrench ? 'Type' : 'Type'}{rentalTypeFilter ? ` · ${rentalTypeFilter}` : ''}</Text>
              <ChevronRight size={12} color={rentalTypeFilter ? '#FFFFFF' : MUTED} />
            </TouchableOpacity>
          </ScrollView>
        ) : null}

        {isVehicleRental && !rentalExplore ? (
          <TouchableOpacity style={[homeStyles.rentalPickupBar, { backgroundColor: designVisual?.text || INK }]} onPress={openRentalPickup} accessibilityRole="button" accessibilityLabel={copy.pickupLocation}>
              <View style={homeStyles.rentalPickupIcon}>
                <MapPin size={16} color="#FFFFFF" />
              </View>
              <View style={homeStyles.rentalPickupCopy}>
                <Text style={homeStyles.rentalPickupEyebrow}>{copy.pickupLocation}</Text>
                <Text style={homeStyles.rentalPickupValue} numberOfLines={2}>{rentalPickupLocation || company?.location || copy.pickupPending}</Text>
              </View>
              <View style={homeStyles.rentalPickupChange}>
                <Text style={homeStyles.rentalPickupChangeText}>{isFrench ? 'Modifier' : 'Change'}</Text>
                <ChevronRight size={15} color="#FFFFFF" />
              </View>
          </TouchableOpacity>
        ) : null}

        {isVehicleRental && !rentalExplore ? (
          <>
            {cover ? (
              <View style={[homeStyles.rentalCoverCard, { borderColor: designVisual?.shape || LINE }]}>
                <ImageBackground source={{ uri: resolveAvatarUri(cover, API_URL) }} style={homeStyles.rentalCoverImage} imageStyle={homeStyles.rentalCoverImageStyle}>
                  <View style={homeStyles.rentalCoverShade} />
                  <View style={homeStyles.rentalCoverFooter}>
                    {company?.logo ? (
                      <Image source={{ uri: resolveAvatarUri(company.logo, API_URL) }} style={homeStyles.rentalCoverLogo} />
                    ) : (
                      <View style={homeStyles.rentalCoverLogoFallback}>
                        <Text style={homeStyles.rentalCoverLogoText}>{(company?.name || '?')[0]?.toUpperCase()}</Text>
                      </View>
                    )}
                    <View style={homeStyles.rentalCoverCopy}>
                      <Text style={homeStyles.rentalCoverName} numberOfLines={1}>{company?.name}</Text>
                      {!!businessTypeLabel ? <Text style={homeStyles.rentalCoverMeta} numberOfLines={1}>{businessTypeLabel}</Text> : null}
                    </View>
                  </View>
                </ImageBackground>
              </View>
            ) : null}
            <View style={homeStyles.rentalHomeHead}>
              <Text style={[homeStyles.rentalHomeTitle, { color: designVisual?.text || INK }]}>{copy.findCar}</Text>
              <Text style={[homeStyles.rentalHomeSubtitle, { color: designVisual?.muted || MUTED }]} numberOfLines={2}>{company?.description || copy.rentalSubtitle(services.length)}</Text>
            </View>
          </>
        ) : null}

        {!isVehicleRental ? (<TouchableOpacity style={homeStyles.hero} activeOpacity={0.92} disabled={!services.length} onPress={() => services[0] && onBookService?.(services[0])}>
            {cover ? <ImageBackground source={{ uri: resolveAvatarUri(cover, API_URL) }} style={homeStyles.heroImage} imageStyle={homeStyles.heroImageStyle}>
              <View style={homeStyles.heroShade} />
              <View style={homeStyles.heroCopy}>
                <Text style={homeStyles.heroTitle}>{copy.welcome} {company?.name || companyTypeLabel}</Text>
                <Text style={homeStyles.heroSubtitle}>{services.length} {isFrench ? 'prestations disponibles' : 'services available'}</Text>
                <View style={[homeStyles.heroCta, { backgroundColor: accentColor || ACCENT }]}><Text style={homeStyles.heroCtaText}>{copy.book}</Text></View>
              </View>
            </ImageBackground> : (
              <View style={homeStyles.heroFallback}>
                <Text style={homeStyles.heroTitle}>{copy.welcome} {company?.name || companyTypeLabel}</Text>
                <Text style={homeStyles.heroSubtitle}>{services.length} {isFrench ? 'prestations disponibles' : 'services available'}</Text>
                <View style={[homeStyles.heroCta, { backgroundColor: accentColor || ACCENT }]}><Text style={homeStyles.heroCtaText}>{copy.book}</Text></View>
              </View>
            )}
        </TouchableOpacity>
        ) : null}

        {isVehicleRental && !rentalExplore ? (
          categories.some((category) => category.id !== 'all') ? (
            <View style={homeStyles.rentalPopularCategories}>
              <View style={homeStyles.sectionHeading}>
                <Text style={[homeStyles.sectionTitle, { color: designVisual?.text || INK }]}>{copy.category}</Text>
                <TouchableOpacity onPress={() => setRentalExplore(true)} accessibilityRole="button"><Text style={[homeStyles.seeAll, { color: accentColor || ACCENT }]}>{copy.seeAll}</Text></TouchableOpacity>
              </View>
              <View style={homeStyles.rentalCategoryTiles}>
                {categories.filter((category) => category.id !== 'all').slice(0, 4).map((category, index) => {
                  const Icon = getRentalCategoryIcon(category.label);
                  const selected = selectedCategory === category.id;
                  return (
                    <TouchableOpacity key={category.id} style={[homeStyles.rentalCategoryTile, { backgroundColor: selected ? (accentColor || ACCENT) : '#FFFFFF', borderColor: designVisual?.shape || LINE }]} onPress={() => setSelectedCategory(selected ? 'all' : category.id)} accessibilityRole="button" accessibilityState={{ selected }}>
                      <View style={[homeStyles.rentalCategoryIcon, { backgroundColor: selected ? 'rgba(255,255,255,0.18)' : designVisual?.shape || LINE }]}><Icon size={16} color={selected ? '#FFFFFF' : accentColor || ACCENT} /></View>
                      <Text style={[homeStyles.rentalCategoryText, { color: selected ? '#FFFFFF' : designVisual?.text || INK }]} numberOfLines={2}>{category.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null
        ) : categories.length > 1 ? (
          <>
            <View style={[homeStyles.sectionHeading, isVehicleRental && homeStyles.rentalSectionHeading]}>
              <Text style={homeStyles.sectionTitle}>{copy.category}</Text>
              <Text style={homeStyles.sortHint}>{sortByPrice ? (isFrench ? 'Prix' : 'Price') : copy.nearby}</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={homeStyles.filterRow}>
              {categories.map((filter) => (
                <TouchableOpacity key={filter.id} style={[homeStyles.filterChip, selectedCategory === filter.id && { ...homeStyles.filterChipActive, backgroundColor: accentColor || ACCENT }]} onPress={() => setSelectedCategory(filter.id)} accessibilityRole="button" accessibilityLabel={filter.label} accessibilityState={{ selected: selectedCategory === filter.id }}>
                  <Text style={[homeStyles.filterChipText, selectedCategory === filter.id && homeStyles.filterChipTextActive]}>{filter.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </>
        ) : null}

        {basket.length ? (
          <TouchableOpacity style={[homeStyles.basketBar, { borderColor: accentColor || ACCENT }]} onPress={() => setBasketVisible(true)} accessibilityRole="button">
            <View style={[homeStyles.basketIcon, { backgroundColor: accentColor || ACCENT }]}><ShoppingBag size={17} color="#FFFFFF" /></View>
            <View style={homeStyles.basketCopy}>
              <Text style={homeStyles.basketTitle}>{copy.basketCount(basketUnitCount)}</Text>
              <Text style={homeStyles.basketSubtitle}>{copy.reviewBasket}</Text>
            </View>
            <Text style={[homeStyles.basketArrow, { color: accentColor || ACCENT }]}>›</Text>
          </TouchableOpacity>
        ) : null}

        <View style={[homeStyles.sectionHeading, isVehicleRental && homeStyles.rentalSectionHeading]}>
          <Text style={[homeStyles.sectionTitle, isVehicleRental && { color: designVisual?.text || INK }]}>{showSavedOnly ? copy.saved : isVehicleRental && selectedCategory === 'all' ? rentalExplore ? copy.exploreCars : copy.featuredCars : selectedCategory === 'all' ? copy.allServices : selectedCategoryLabel}</Text>
          <View style={homeStyles.sectionActions}>
            {isVehicleRental ? (
              <TouchableOpacity style={homeStyles.rentalViewAll} onPress={() => {
                setShowSavedOnly(false);
                setSelectedCategory('all');
                setQuery('');
                setRentalBrandFilter('');
                setRentalTypeFilter('');
                setSortByPrice(false);
                setRentalExplore((current) => !current);
              }} accessibilityRole="button">
                <Text style={[homeStyles.seeAll, { color: designVisual?.muted || MUTED }]}>{rentalExplore ? (isFrench ? 'À la une' : 'Featured') : copy.seeAll}</Text>
                <View style={[homeStyles.rentalViewAllIcon, { backgroundColor: designVisual?.shape || '#E8E4DF' }]}><ChevronRight size={12} color={designVisual?.text || INK} /></View>
              </TouchableOpacity>
            ) : (
              <>
                <TouchableOpacity onPress={() => { setShowSavedOnly(false); setSelectedCategory('all'); setServicePriceFilter('all'); setSortByPrice(false); setQuery(''); }} accessibilityRole="button"><Text style={homeStyles.seeAll}>{copy.seeAll}</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => setShowSavedOnly((current) => !current)} accessibilityRole="button" accessibilityLabel={showSavedOnly ? (isFrench ? 'Afficher toutes les prestations' : 'Show all services') : (isFrench ? 'Afficher les favoris' : 'Show favorites')}>
                  <Heart size={15} color={showSavedOnly ? ACCENT : MUTED} fill={showSavedOnly ? ACCENT : 'transparent'} />
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
        {matchingServices.length ? (
          isVehicleRental ? (
            rentalExplore
              ? <View style={homeStyles.rentalExploreList}>{rentalFeaturedServices.map(renderRentalExploreCard)}</View>
              : <View style={homeStyles.rentalFeaturedList}>{rentalFeaturedServices.map(renderRentalFeaturedCard)}</View>
          ) : (
            <View style={homeStyles.providerRow}>{matchingServices.map(renderServiceCard)}</View>
          )
        ) : (
          <View style={homeStyles.emptyState}><Text style={homeStyles.emptyText}>{copy.noServices}</Text></View>
        )}
        {isVehicleRental && !rentalExplore && rentalMoreServices.length ? (
          <>
            <View style={[homeStyles.sectionHeading, homeStyles.rentalSectionHeading]}>
              <Text style={[homeStyles.sectionTitle, { color: designVisual?.text || INK }]}>{copy.popularRentals}</Text>
              <TouchableOpacity style={homeStyles.rentalViewAll} onPress={() => { setRentalBrandFilter(''); setRentalTypeFilter(''); setSortByPrice(false); setRentalExplore(true); }} accessibilityRole="button">
                <Text style={[homeStyles.seeAll, { color: designVisual?.muted || MUTED }]}>{copy.seeAll}</Text>
                <View style={[homeStyles.rentalViewAllIcon, { backgroundColor: designVisual?.shape || '#E8E4DF' }]}><ChevronRight size={12} color={designVisual?.text || INK} /></View>
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={homeStyles.rentalListingRow}>
              {rentalMoreServices.map((service) => renderServiceCard(service, services.indexOf(service)))}
            </ScrollView>
          </>
        ) : null}
        {activityFeed}
        <View style={{ height: 8 }} />
      </ScrollView>

      <Modal visible={rentalPickupModalVisible} animationType="slide" transparent presentationStyle="overFullScreen" onRequestClose={() => setRentalPickupModalVisible(false)}>
        {/* The keyboard view is the full-screen dim layer, so no empty strip stays under the sheet. */}
        <KeyboardAvoidingView style={homeStyles.serviceModalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[homeStyles.rentalFilterSheet, { paddingBottom: Math.max(safeAreaInsets.bottom || 0, 18) }]}>
              <View style={homeStyles.sheetHandle} />
              <View style={homeStyles.serviceModalHeader}>
                <Text style={[homeStyles.rentalFilterTitle, { color: designVisual?.text || INK }]}>{copy.pickupLocation}</Text>
                <TouchableOpacity onPress={() => setRentalPickupModalVisible(false)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer' : 'Close'}><X size={20} color={MUTED} /></TouchableOpacity>
              </View>
              <TouchableOpacity
                style={[homeStyles.rentalAddressCard, { borderColor: designVisual?.shape || LINE }]}
                onPress={openRentalPickupInMaps}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={isFrench ? 'Ouvrir l’adresse dans la carte' : 'Open the address in maps'}
              >
                <View style={[homeStyles.rentalAddressIcon, { backgroundColor: designVisual?.shape || '#F1E7DF' }]}>
                  <MapPin size={17} color={accentColor || ACCENT} />
                </View>
                <View style={homeStyles.rentalAddressCopy}>
                  <Text style={homeStyles.rentalAddressEyebrow}>{isFrench ? 'Adresse de départ' : 'Departure address'}</Text>
                  <Text style={[homeStyles.rentalAddressValue, { color: designVisual?.text || INK }]} numberOfLines={2}>{rentalPickupLocation || company?.location || copy.pickupPending}</Text>
                </View>
                <View style={homeStyles.rentalAddressLink}>
                  <Text style={[homeStyles.rentalAddressLinkText, { color: accentColor || ACCENT }]}>{isFrench ? 'Carte' : 'Map'}</Text>
                  <ChevronRight size={15} color={accentColor || ACCENT} />
                </View>
              </TouchableOpacity>
              <Text style={homeStyles.rentalFieldLabel}>{isFrench ? 'Ou saisir une autre adresse' : 'Or type another address'}</Text>
              <TextInput
                value={rentalPickupDraft}
                onChangeText={setRentalPickupDraft}
                placeholder={isFrench ? 'Nouvelle adresse' : 'New address'}
                placeholderTextColor={MUTED}
                style={homeStyles.rentalPickupInput}
                returnKeyType="done"
                onSubmitEditing={applyRentalPickup}
                blurOnSubmit
              />
              <TouchableOpacity
                style={[homeStyles.rentalFilterApply, { backgroundColor: accentColor || ACCENT }]}
                onPress={applyRentalPickup}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={isFrench ? 'Utiliser cette adresse' : 'Use this location'}
              >
                <Text style={homeStyles.rentalFilterApplyText}>{isFrench ? 'Utiliser cette adresse' : 'Use this location'}</Text>
              </TouchableOpacity>
            </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={serviceFiltersVisible && !isVehicleRental} animationType="slide" transparent onRequestClose={() => setServiceFiltersVisible(false)}>
        <View style={homeStyles.serviceModalOverlay}>
          <View style={homeStyles.rentalFilterSheet}>
            <View style={homeStyles.serviceModalHeader}>
              <Text style={[homeStyles.rentalFilterTitle, { color: designVisual?.text || INK }]}>{copy.filters}</Text>
              <TouchableOpacity onPress={() => setServiceFiltersVisible(false)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer les filtres' : 'Close filters'}><X size={20} color={MUTED} /></TouchableOpacity>
            </View>
            <Text style={homeStyles.rentalFilterSectionTitle}>{copy.category}</Text>
            <View style={homeStyles.rentalFilterOptions}>
              {categories.map((category) => (
                <TouchableOpacity
                  key={`service-category-${category.id}`}
                  style={[homeStyles.rentalFilterOption, selectedCategory === category.id && { borderColor: accentColor || ACCENT, backgroundColor: designVisual?.background || '#F7F1EC' }]}
                  onPress={() => setSelectedCategory(category.id)}
                  accessibilityRole="button"
                  accessibilityLabel={category.id === 'all' ? copy.allCategories : category.label}
                  accessibilityState={{ selected: selectedCategory === category.id }}
                >
                  <Text style={[homeStyles.rentalFilterOptionText, { color: designVisual?.text || INK }]}>{category.id === 'all' ? copy.allCategories : category.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
              <Text style={homeStyles.rentalFilterSectionTitle}>{copy.priceType}</Text>
              {!services.length ? <Text style={homeStyles.rentalFilterEmpty}>{copy.noServices}</Text> : hasPricedServices && hasRequestPriceServices ? (
              <View style={homeStyles.rentalFilterOptions}>
                {[
                  { value: 'all', label: copy.allPrices },
                  { value: 'fixed', label: copy.fixedPrice },
                  { value: 'request', label: copy.onRequest },
                ].map((option) => (
                  <TouchableOpacity
                    key={`service-price-${option.value}`}
                    style={[homeStyles.rentalFilterOption, servicePriceFilter === option.value && { borderColor: accentColor || ACCENT, backgroundColor: designVisual?.background || '#F7F1EC' }]}
                    onPress={() => setServicePriceFilter(option.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: servicePriceFilter === option.value }}
                  >
                    <Text style={[homeStyles.rentalFilterOptionText, { color: designVisual?.text || INK }]}>{option.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : (
              <Text style={homeStyles.rentalFilterEmpty}>{hasRequestPriceServices ? copy.allOnRequest : copy.allFixedPrices}</Text>
            )}
            <Text style={homeStyles.rentalFilterSectionTitle}>{copy.sortBy}</Text>
            <View style={homeStyles.rentalFilterOptions}>
              <TouchableOpacity
                style={[homeStyles.rentalFilterOption, !sortByPrice && { borderColor: accentColor || ACCENT, backgroundColor: designVisual?.background || '#F7F1EC' }]}
                onPress={() => setSortByPrice(false)}
                accessibilityRole="button"
                accessibilityState={{ selected: !sortByPrice }}
              >
                <Text style={[homeStyles.rentalFilterOptionText, { color: designVisual?.text || INK }]}>{copy.relevance}</Text>
              </TouchableOpacity>
              {hasPricedServices ? (
                <TouchableOpacity
                  style={[homeStyles.rentalFilterOption, sortByPrice && { borderColor: accentColor || ACCENT, backgroundColor: designVisual?.background || '#F7F1EC' }]}
                  onPress={() => setSortByPrice(true)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: sortByPrice }}
                >
                  <Text style={[homeStyles.rentalFilterOptionText, { color: designVisual?.text || INK }]}>{copy.priceLowToHigh}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <TouchableOpacity style={homeStyles.rentalFilterReset} onPress={() => { setSelectedCategory('all'); setServicePriceFilter('all'); setSortByPrice(false); setShowSavedOnly(false); }} accessibilityRole="button">
              <Text style={[homeStyles.rentalFilterResetText, { color: designVisual?.muted || MUTED }]}>{copy.resetFilters}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[homeStyles.rentalFilterApply, { backgroundColor: accentColor || ACCENT }]} onPress={() => setServiceFiltersVisible(false)} accessibilityRole="button">
              <Text style={homeStyles.rentalFilterApplyText}>{copy.applyFilters}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={rentalFiltersVisible} animationType="slide" transparent onRequestClose={() => setRentalFiltersVisible(false)}>
        <View style={homeStyles.serviceModalOverlay}>
          <View style={homeStyles.rentalFilterSheet}>
            <View style={homeStyles.serviceModalHeader}>
              <Text style={[homeStyles.rentalFilterTitle, { color: designVisual?.text || INK }]}>{isFrench ? 'Filtres des véhicules' : 'Vehicle filters'}</Text>
              <TouchableOpacity onPress={() => setRentalFiltersVisible(false)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer les filtres' : 'Close filters'}><X size={20} color={MUTED} /></TouchableOpacity>
            </View>
            <Text style={homeStyles.rentalFilterSectionTitle}>{isFrench ? 'Marque' : 'Brand'}</Text>
            {rentalBrands.length ? (
              <View style={homeStyles.rentalFilterOptions}>
                {[{ value: '', label: isFrench ? 'Toutes' : 'All' }, ...rentalBrands.map((value) => ({ value, label: value }))].map((option) => (
                  <TouchableOpacity key={`brand-${option.value || 'all'}`} style={[homeStyles.rentalFilterOption, rentalBrandFilter === option.value && { borderColor: accentColor || ACCENT, backgroundColor: designVisual?.background || '#F7F1EC' }]} onPress={() => setRentalBrandFilter(option.value)} accessibilityRole="button" accessibilityState={{ selected: rentalBrandFilter === option.value }}>
                    <Text style={[homeStyles.rentalFilterOptionText, { color: designVisual?.text || INK }]}>{option.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : <Text style={homeStyles.rentalFilterEmpty}>{isFrench ? 'Aucune marque renseignée par l’entreprise.' : 'The business has not added brand details yet.'}</Text>}
            <Text style={homeStyles.rentalFilterSectionTitle}>{isFrench ? 'Type de véhicule' : 'Vehicle type'}</Text>
            {rentalTypes.length ? (
              <View style={homeStyles.rentalFilterOptions}>
                {[{ value: '', label: isFrench ? 'Tous' : 'All' }, ...rentalTypes.map((value) => ({ value, label: value }))].map((option) => (
                  <TouchableOpacity key={`type-${option.value || 'all'}`} style={[homeStyles.rentalFilterOption, rentalTypeFilter === option.value && { borderColor: accentColor || ACCENT, backgroundColor: designVisual?.background || '#F7F1EC' }]} onPress={() => setRentalTypeFilter(option.value)} accessibilityRole="button" accessibilityState={{ selected: rentalTypeFilter === option.value }}>
                    <Text style={[homeStyles.rentalFilterOptionText, { color: designVisual?.text || INK }]}>{option.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : <Text style={homeStyles.rentalFilterEmpty}>{isFrench ? 'Aucun type de véhicule renseigné par l’entreprise.' : 'The business has not added vehicle types yet.'}</Text>}
            <TouchableOpacity style={homeStyles.rentalFilterReset} onPress={() => { setRentalBrandFilter(''); setRentalTypeFilter(''); setSortByPrice(false); }} accessibilityRole="button">
              <Text style={[homeStyles.rentalFilterResetText, { color: designVisual?.muted || MUTED }]}>{isFrench ? 'Réinitialiser les filtres' : 'Reset filters'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[homeStyles.rentalFilterApply, { backgroundColor: accentColor || ACCENT }]} onPress={() => setRentalFiltersVisible(false)} accessibilityRole="button">
              <Text style={homeStyles.rentalFilterApplyText}>{isFrench ? 'Afficher les résultats' : 'Show results'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(selectedService)} animationType="slide" transparent onRequestClose={() => setSelectedService(null)}>
        <View style={homeStyles.serviceModalOverlay}>
          <View style={homeStyles.serviceModalSheet}>
            <View style={homeStyles.serviceModalHeader}>
              <View style={homeStyles.serviceModalHeading}>
                <Text style={homeStyles.serviceModalEyebrow}>{isFrench ? 'PRESTATION' : 'SERVICE'}</Text>
                <Text style={homeStyles.serviceModalName} numberOfLines={2}>{selectedService?.name}</Text>
              </View>
              <TouchableOpacity style={homeStyles.serviceModalClose} onPress={() => setSelectedService(null)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Fermer' : 'Close'}>
                <X size={20} color={INK} />
              </TouchableOpacity>
            </View>
            {selectedServiceImage ? <Image source={{ uri: resolveAvatarUri(selectedServiceImage, API_URL) }} style={homeStyles.serviceModalImage} /> : <View style={[homeStyles.serviceModalImage, homeStyles.providerImageFallback]}><Sparkles size={32} color={ACCENT} /></View>}
            {selectedServiceImages.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={homeStyles.serviceModalThumbs}>
                {selectedServiceImages.map((image, index) => (
                  <TouchableOpacity key={`${image}-${index}`} style={[homeStyles.serviceModalThumb, selectedServiceImageIndex === index && homeStyles.serviceModalThumbSelected]} onPress={() => setSelectedServiceImageIndex(index)} accessibilityRole="button" accessibilityLabel={`${isFrench ? 'Photo' : 'Photo'} ${index + 1}`} accessibilityState={{ selected: selectedServiceImageIndex === index }}>
                    <Image source={{ uri: resolveAvatarUri(image, API_URL) }} style={homeStyles.serviceModalThumbImage} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            ) : null}
            {selectedService?.description ? <Text style={homeStyles.serviceModalDescription}>{selectedService.description}</Text> : null}
            <View style={homeStyles.serviceModalFooter}>
              <Text style={homeStyles.serviceModalPrice}>{displayPrice(selectedService, isFrench)}</Text>
              <TouchableOpacity style={homeStyles.serviceRequestButton} onPress={requestSelectedService} accessibilityRole="button">
                <Text style={homeStyles.serviceRequestText}>{copy.addToBasket}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={basketVisible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setBasketVisible(false)}>
        <SafeAreaView style={[homeStyles.basketPage, { paddingTop: Platform.OS === 'ios' ? Math.max(safeAreaInsets.top, 52) : safeAreaInsets.top }]} edges={['bottom']}>
          <View style={homeStyles.basketHeader}>
            <TouchableOpacity style={homeStyles.basketBack} onPress={() => setBasketVisible(false)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour aux services' : 'Back to services'}><ChevronLeft size={21} color={INK} /></TouchableOpacity>
            <View style={homeStyles.basketHeaderCopy}>
              <Text style={homeStyles.basketPageTitle}>{copy.basket}</Text>
              <Text style={homeStyles.basketPageSubtitle}>{copy.basketCount(basketUnitCount)}</Text>
            </View>
            <TouchableOpacity style={homeStyles.basketClear} onPress={() => setBasket([])} accessibilityRole="button" accessibilityLabel={isFrench ? 'Vider la demande' : 'Clear request'}><Trash2 size={17} color={MUTED} /></TouchableOpacity>
          </View>
          <ScrollView style={homeStyles.basketPageList} contentContainerStyle={homeStyles.basketPageContent}>
            {basket.map((service) => {
              const image = getServiceCardImage(service);
              const serviceCategory = getMatchingServiceCategory(service, categories)?.label
                || String(service.category || service.categoryLabel || '').trim();
              return (
                <View key={serviceKey(service)} style={homeStyles.basketPageItem}>
                  {image ? <Image source={{ uri: resolveAvatarUri(image, API_URL) }} style={homeStyles.basketPageImage} /> : <View style={[homeStyles.basketPageImage, homeStyles.basketPageImageFallback]}><Sparkles size={20} color={accentColor || ACCENT} /></View>}
                  <View style={homeStyles.basketPageItemCopy}>
                    <Text style={homeStyles.basketPageItemName} numberOfLines={2}>{service.name}</Text>
                    {!!serviceCategory ? <Text style={[homeStyles.basketPageItemCategory, { color: accentColor || ACCENT }]} numberOfLines={1}>{serviceCategory}</Text> : null}
                    {!!service.description ? <Text style={homeStyles.basketPageItemDescription} numberOfLines={2}>{service.description}</Text> : null}
                    <Text style={homeStyles.basketPageItemPrice}>{displayPrice(service, isFrench)}</Text>
                  </View>
                  <View style={homeStyles.quantityControl}>
                    <TouchableOpacity style={homeStyles.quantityButton} onPress={() => changeBasketQuantity(service, 1)} accessibilityRole="button" accessibilityLabel={isFrench ? `Ajouter ${service.name}` : `Add ${service.name}`}><Plus size={15} color={INK} /></TouchableOpacity>
                    <Text style={homeStyles.quantityValue}>{service.quantity || 1}</Text>
                    <TouchableOpacity style={homeStyles.quantityButton} onPress={() => changeBasketQuantity(service, -1)} accessibilityRole="button" accessibilityLabel={isFrench ? `Retirer ${service.name}` : `Remove ${service.name}`}><Minus size={15} color={INK} /></TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </ScrollView>
          <View style={homeStyles.basketSummary}>
            <View style={homeStyles.basketSummaryRow}><Text style={homeStyles.basketSummaryLabel}>{isFrench ? 'Prestations sélectionnées' : 'Selected services'}</Text><Text style={homeStyles.basketSummaryValue}>{basketUnitCount}</Text></View>
            <View style={[homeStyles.basketSummaryRow, homeStyles.basketTotalRow]}><Text style={homeStyles.basketTotalLabel}>{isFrench ? 'Total' : 'Total'}</Text><Text style={homeStyles.basketTotalValue}>{basketTotalLabel}</Text></View>
            <Text style={homeStyles.basketDisclaimer}>{basketCanPayOnline
              ? (isFrench ? 'Une autorisation temporaire sera demandée; le montant sera prélevé uniquement si l’entreprise confirme le rendez-vous.' : 'A temporary authorization will be placed; you are charged only if the business confirms the appointment.')
              : basketHasPrices
                ? (isFrench ? 'Le prix est affiché, mais le paiement en ligne n’est pas activé pour cette entreprise. Son responsable doit connecter Stripe ou PayPal dans l’espace Pro.' : 'The price is shown, but this business has not enabled online payments. Its owner must connect Stripe or PayPal in the Pro workspace.')
                : (isFrench ? 'Aucun paiement en ligne n’est disponible pour ce panier. Le tarif et la disponibilité seront confirmés par l’entreprise.' : 'Online payment is unavailable for this request. The business will confirm pricing and availability.')}</Text>
            <TouchableOpacity style={[homeStyles.basketSubmit, { backgroundColor: accentColor || ACCENT }]} onPress={submitBasket} accessibilityRole="button">
              <CalendarDays size={17} color="#FFFFFF" />
              <Text style={homeStyles.basketSubmitText}>{basketCanPayOnline ? copy.sendRequestWithPayment : copy.sendRequest}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

    </View>
  );
}

export default function BeautyFashionProfileExperience({
  company,
  services = [],
  businessTypeLabel = '',
  isBeautyBusiness = true,
  isVehicleRental = false,
  accentColor = ACCENT,
  designVisual,
  paymentOptions = {},
  experienceSections = [],
  onBookService,
  onViewServiceDetails,
  user,
  onOpenNotifications,
  onOpenLocation,
  onBack,
  onShare,
  isFrench = true,
  mode = 'user',
  canManage = false,
  onAddService,
  onEditService,
  onDeleteService,
  onEditCover,
  onManagePayments,
  onReviewAIContent,
  onSaveCategories,
  onOpenSectors,
  onOpenBusinessModules,
  onOpenWorkspace,
  onAddGalleryImage,
  onEditGalleryImage,
  activityFeed = null,
}) {
  const isPro = mode === 'pro';
  const screenInsets = useSafeAreaInsets();
  const [section, setSection] = useState('booking');
  const [categoryManagerVisible, setCategoryManagerVisible] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState([]);
  const [savingCategories, setSavingCategories] = useState(false);
  const serviceCategories = useMemo(
    () => getCompanyServiceCategories(company, isBeautyBusiness, services),
    [company?.serviceCategories, company?.beautyServiceCategories, isBeautyBusiness, services],
  );
  const businessLabel = businessTypeLabel || (isBeautyBusiness
    ? (isFrench ? 'Beauté & Mode' : 'Beauty & Fashion')
    : (isFrench ? 'Entreprise' : 'Business'));
  const configuredSections = experienceSections.length
    ? experienceSections.map((entry) => entry.key)
    : (company?.businessExperience?.sections || []).map((entry) => entry.key);
  const hasConfiguredSections = configuredSections.length > 0;
  const sectionTitle = (key, fallback) => (
    experienceSections.find((entry) => entry.key === key)?.title
    || company?.businessExperience?.sections?.find((entry) => entry.key === key)?.title
    || fallback
  );
  const sectionKeys = new Set(configuredSections);
  const profileTabs = [
    ...((!configuredSections.length || sectionKeys.has('services') || sectionKeys.has('menu') || sectionKeys.has('booking'))
      ? [['booking', sectionTitle(sectionKeys.has('menu') ? 'menu' : 'services', sectionKeys.has('menu') ? 'Menu' : businessLabel)]]
      : []),
    ...((!configuredSections.length || sectionKeys.has('intro') || sectionKeys.has('location') || sectionKeys.has('contact') || sectionKeys.has('gallery'))
      ? [['about', sectionKeys.has('gallery') && !sectionKeys.has('intro') ? sectionTitle('gallery', isFrench ? 'Galerie' : 'Gallery') : sectionTitle('intro', isFrench ? 'À propos' : 'About')]]
      : []),
    ...((!configuredSections.length || sectionKeys.has('testimonials'))
      ? [['reviews', sectionTitle('testimonials', isFrench ? 'Avis' : 'Reviews')]]
      : []),
  ];
  const profileTabSignature = profileTabs.map(([key]) => key).join('|');
  const summary = company?.appreciationSummary;
  const rating = Number(summary?.averageRating);
  const photos = useMemo(() => isPro
    ? [...(Array.isArray(company?.galleryImages) ? company.galleryImages : [])]
    : [...new Set([
        ...(Array.isArray(company?.galleryImages) ? company.galleryImages : []),
        ...(Array.isArray(company?.carouselImages) ? company.carouselImages : []),
        ...services.map((service) => service?.image).filter(Boolean),
      ].filter(Boolean))], [isPro, company?.galleryImages, company?.carouselImages, services]);
  const coverImage = company?.carouselImages?.[0] || company?.backgroundImage || photos[0] || '';

  const openCategoryManager = () => {
    setCategoryDraft(serviceCategories.map(({ id, fr, en }) => ({ id, fr: fr || '', en: en || '' })));
    setCategoryManagerVisible(true);
  };

  const addCategoryDraft = () => {
    const id = `category-${Date.now()}`;
    setCategoryDraft((current) => [...current, { id, fr: '', en: '' }]);
  };

  const removeCategoryDraft = (categoryId) => {
    if (services.some((service) => String(service?.categoryId || '') === categoryId)) {
      Alert.alert(
        isFrench ? 'Catégorie utilisée' : 'Category in use',
        isFrench ? 'Réassigne les prestations avant de supprimer cette catégorie.' : 'Reassign services before deleting this category.',
      );
      return;
    }
    setCategoryDraft((current) => current.filter((category) => category.id !== categoryId));
  };

  const updateCategoryDraft = (id, field, value) => {
    setCategoryDraft((current) => current.map((category) => category.id === id ? { ...category, [field]: value } : category));
  };

  const saveCategoryDraft = async () => {
    if (!onSaveCategories || savingCategories) return;
    const normalized = categoryDraft.map((category) => ({
      id: String(category.id || '').trim(),
      fr: String(category.fr || '').trim(),
      en: String(category.en || '').trim(),
    }));
    if (normalized.some((category) => !category.id || !category.fr || !category.en)) {
      Alert.alert(isFrench ? 'Catégorie incomplète' : 'Incomplete category', isFrench ? 'Renseigne le nom français et anglais pour chaque catégorie.' : 'Enter both French and English names for each category.');
      return;
    }
    setSavingCategories(true);
    try {
      const saved = await onSaveCategories(normalized);
      if (saved !== false) setCategoryManagerVisible(false);
    } catch (error) {
      Alert.alert(isFrench ? 'Erreur' : 'Error', error?.message || (isFrench ? 'Impossible d’enregistrer les catégories.' : 'Unable to save categories.'));
    } finally {
      setSavingCategories(false);
    }
  };

  const copy = isFrench
    ? {
        booking: 'Prestations', about: 'À propos', reviews: 'Avis', book: 'Réserver',
        services: isBeautyBusiness ? 'Prestations beauté' : `${businessLabel} · Services`, emptyServices: 'Aucun service disponible pour le moment.',
        description: 'À propos', location: 'Adresse', contact: 'Contact', gallery: 'Galerie photos',
        noDescription: 'Les informations de ce professionnel seront bientôt disponibles.',
        rating: 'Note moyenne', noReviews: 'Aucun avis noté pour le moment.',
        inPerson: 'Rendez-vous en personne', from: 'À partir de',
        addService: 'Ajouter une prestation', edit: 'Modifier', delete: 'Supprimer', managePhotos: 'Ajouter une photo',
      }
    : {
        booking: 'Services', about: 'About', reviews: 'Reviews', book: 'Book',
      services: isBeautyBusiness ? 'Beauty services' : `${businessLabel} · Services`, emptyServices: 'No services available yet.',
        description: 'About', location: 'Address', contact: 'Contact', gallery: 'Photo gallery',
        noDescription: 'This professional’s information will be available soon.',
        rating: 'Average rating', noReviews: 'No rated reviews yet.',
        inPerson: 'In-person appointment', from: 'From',
        addService: 'Add service', edit: 'Edit', delete: 'Delete', managePhotos: 'Add photo',
      };

  useEffect(() => {
    if (profileTabs.some(([key]) => key === section)) return;
    setSection(profileTabs[0]?.[0] || 'booking');
  }, [profileTabSignature, section]);

  if (!isPro) {
    return (
      <BeautyFashionUserHome
        company={company}
        services={services}
        isFrench={isFrench}
        user={user}
        onBookService={onBookService}
        onViewServiceDetails={onViewServiceDetails}
        onOpenNotifications={onOpenNotifications}
        onOpenLocation={onOpenLocation}
        businessTypeLabel={businessLabel}
        isBeautyBusiness={isBeautyBusiness}
        isVehicleRental={isVehicleRental}
        accentColor={accentColor}
        designVisual={designVisual}
        paymentOptions={paymentOptions}
        activityFeed={activityFeed}
      />
    );
  }

  return (
    <View style={[styles.root, { paddingTop: 0 }]}>
      {/* Keep the cover below the floating header so the whole photo shows. The header
          still covers the top edge, so its rounded corners reveal the photo. */}
      <View style={[styles.cover, { marginTop: screenInsets.top + 50 }]}>
        {coverImage ? (
          <ImageBackground source={{ uri: resolveAvatarUri(coverImage, API_URL) }} style={styles.coverImage} imageStyle={styles.coverImageStyle}>
            <View style={styles.coverShade} />
            <View style={styles.coverBottomShade} />
          </ImageBackground>
        ) : (
          <View style={styles.coverFallback}><Sparkles size={32} color="#FFFFFF" /></View>
        )}
        {isPro && canManage ? (
          <TouchableOpacity style={styles.coverEditButton} onPress={onEditCover} accessibilityRole="button" accessibilityLabel={isFrench ? 'Modifier la couverture' : 'Edit cover image'}>
            <ImagePlus size={16} color="#FFFFFF" />
            <Text style={styles.coverEditText}>{isFrench ? 'Modifier la couverture' : 'Edit cover'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={styles.profileCard}>
        <View style={styles.avatarWrap}>
          {company?.logo ? (
            <Image source={{ uri: resolveAvatarUri(company.logo, API_URL) }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarFallback}><Sparkles size={24} color={ACCENT} /></View>
          )}
        </View>
        <View style={styles.profileCopy}>
          <Text style={styles.companyName} numberOfLines={2}>{company?.name}</Text>
          <Text style={[styles.categoryLabel, { color: accentColor }]}>{businessLabel.toUpperCase()}</Text>
          {Number.isFinite(rating) && rating > 0 ? (
            <View style={styles.ratingRow}>
              <Star size={14} color={accentColor} fill={accentColor} />
              <Text style={styles.ratingValue}>{rating.toFixed(1)}</Text>
              <Text style={styles.ratingLabel}>{copy.rating}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {canManage ? (
        <View style={styles.workspaceTabGrid}>
          <TouchableOpacity style={[styles.workspaceTab, styles.workspaceTabActive, { backgroundColor: accentColor, borderColor: accentColor }]} onPress={() => setSection('booking')} accessibilityRole="button">
            <CalendarDays size={15} color="#FFFFFF" />
            <Text style={styles.workspaceTabTextActive} numberOfLines={1}>{isFrench ? 'Services' : 'Services'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.workspaceTab} onPress={onOpenSectors} accessibilityRole="button">
            <Tags size={15} color={accentColor} />
            <Text style={styles.workspaceTabText} numberOfLines={1}>{isFrench ? 'Secteurs' : 'Sectors'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.workspaceTab} onPress={onOpenBusinessModules} accessibilityRole="button">
            <Grid2X2 size={15} color={accentColor} />
            <Text style={styles.workspaceTabText} numberOfLines={1}>{isFrench ? 'Modules métier' : 'Business modules'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.workspaceTab} onPress={onOpenWorkspace} accessibilityRole="button">
            <LayoutDashboard size={15} color={accentColor} />
            <Text style={styles.workspaceTabText} numberOfLines={1}>{isFrench ? 'Espace Pro' : 'Workspace'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.tabs}>
        {profileTabs.map(([key, label]) => (
          <TouchableOpacity key={key} style={[styles.tab, section === key && { ...styles.tabActive, borderColor: accentColor }]} onPress={() => setSection(key)} accessibilityRole="button" accessibilityState={{ selected: section === key }}>
            <Text style={[styles.tabText, section === key && { ...styles.tabTextActive, color: accentColor }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {isPro && canManage ? (
        <TouchableOpacity style={[styles.paymentSettingsButton, { backgroundColor: accentColor }]} onPress={onManagePayments} accessibilityRole="button">
          <CreditCard size={18} color="#FFFFFF" />
          <Text style={styles.paymentSettingsText}>{isFrench ? 'Paramétrer les paiements' : 'Set up payments'}</Text>
        </TouchableOpacity>
      ) : null}
      {isPro && canManage && onReviewAIContent ? (
        <TouchableOpacity style={[styles.paymentSettingsButton, { backgroundColor: accentColor }]} onPress={onReviewAIContent} accessibilityRole="button">
          <Sparkles size={17} color="#FFFFFF" />
          <Text style={styles.paymentSettingsText}>{isFrench ? 'Relire les brouillons IA' : 'Review AI drafts'}</Text>
        </TouchableOpacity>
      ) : null}

      {section === 'booking' ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{copy.services}</Text>
            {isPro && canManage ? (
              <View style={styles.proServiceActions}>
                {onSaveCategories ? (
                  <TouchableOpacity style={styles.categoryManageAction} onPress={openCategoryManager} accessibilityRole="button" accessibilityLabel={isFrench ? 'Gérer les catégories' : 'Manage categories'}>
                    <Tags size={15} color={accentColor} />
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={[styles.manageAction, { backgroundColor: accentColor }]} onPress={onAddService} accessibilityRole="button">
                  <Plus size={14} color="#FFFFFF" />
                  <Text style={styles.manageActionText}>{copy.addService}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
          {services.length ? services.map((service, index) => (
            <View key={String(service?._id || `${service?.name || 'service'}-${index}`)} style={styles.serviceCard}>
              {service?.image ? (
                <Image source={{ uri: resolveAvatarUri(service.image, API_URL) }} style={styles.serviceImage} />
              ) : (
                <View style={styles.serviceImageFallback}><Sparkles size={22} color={accentColor} /></View>
              )}
              <View style={styles.serviceCopy}>
                <Text style={styles.serviceName} numberOfLines={2}>{service?.name}</Text>
                {isPro && service?.categoryId ? (
                  <Text style={styles.serviceCategoryBadge} numberOfLines={1}>
                    {(serviceCategories.find((category) => category.id === service.categoryId)?.[isFrench ? 'fr' : 'en']) || service.category || service.categoryId}
                  </Text>
                ) : null}
                {service?.description ? <Text style={styles.serviceDescription} numberOfLines={2}>{service.description}</Text> : null}
                <Text style={[styles.servicePrice, { color: accentColor }]}>{copy.from} {displayPrice(service, isFrench)}</Text>
                {isPro && typeof service.viewCount === 'number' ? <Text style={styles.serviceDescription}>{service.viewCount} {isFrench ? 'visiteurs uniques connectés' : 'unique signed-in visitors'}</Text> : null}
                <View style={styles.appointmentType}><Clock3 size={12} color={MUTED} /><Text style={styles.appointmentTypeText}>{copy.inPerson}</Text></View>
              </View>
              {isPro && canManage ? (
                <View style={styles.serviceManageActions}>
                  <TouchableOpacity style={styles.manageIconButton} onPress={() => onEditService(service)} accessibilityRole="button" accessibilityLabel={copy.edit}>
                    <Pencil size={14} color={INK} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.manageIconButton} onPress={() => onDeleteService(service._id)} accessibilityRole="button" accessibilityLabel={copy.delete}>
                    <Trash2 size={14} color={accentColor} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity style={[styles.bookButton, { backgroundColor: accentColor }]} onPress={() => onBookService(service)} accessibilityRole="button">
                  <CalendarDays size={15} color="#FFFFFF" />
                  <Text style={styles.bookButtonText}>{copy.book}</Text>
                </TouchableOpacity>
              )}
            </View>
          )) : (
            <View style={styles.emptyState}><Text style={styles.emptyText}>{copy.emptyServices}</Text></View>
          )}
        </View>
      ) : null}

      {section === 'about' ? (
        <View style={styles.section}>
          {(!hasConfiguredSections || sectionKeys.has('intro')) ? (
            <>
              <Text style={styles.sectionTitle}>{copy.description}</Text>
              <Text style={styles.aboutText}>{company?.description || copy.noDescription}</Text>
            </>
          ) : null}
          {(!hasConfiguredSections || sectionKeys.has('location')) && (company?.location || company?.address || company?.city) ? (
            <TouchableOpacity style={styles.infoRow} onPress={onOpenLocation} disabled={!onOpenLocation} accessibilityRole="button" accessibilityLabel={isFrench ? 'Voir l’adresse sur la carte' : 'View address on map'}><MapPin size={16} color={accentColor} /><Text style={styles.infoText}>{company.location || company.address || company.city}</Text></TouchableOpacity>
          ) : null}
          {(!hasConfiguredSections || sectionKeys.has('contact')) && (company?.phone || company?.email) ? (
            <>
              <Text style={styles.sectionTitle}>{copy.contact}</Text>
              {company?.phone ? <View style={styles.infoRow}><Phone size={16} color={accentColor} /><Text style={styles.infoText}>{company.phone}</Text></View> : null}
              {company?.email ? <Text style={styles.infoText}>{company.email}</Text> : null}
            </>
          ) : null}
          {(!hasConfiguredSections || sectionKeys.has('gallery')) && photos.length ? (
            <>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>{copy.gallery}</Text>
                {isPro && canManage ? (
                  <TouchableOpacity style={[styles.manageAction, { backgroundColor: accentColor }]} onPress={onAddGalleryImage} accessibilityRole="button">
                    <ImagePlus size={14} color="#FFFFFF" />
                    <Text style={styles.manageActionText}>{copy.managePhotos}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <View style={styles.gallery}>
                {photos.slice(0, 6).map((photo, index) => (
                  <TouchableOpacity key={`${photo}-${index}`} disabled={!isPro || !canManage} onPress={() => onEditGalleryImage(index)}>
                    <Image source={{ uri: resolveAvatarUri(photo, API_URL) }} style={styles.galleryImage} />
                  </TouchableOpacity>
                ))}
              </View>
            </>
          ) : null}
          {isPro && canManage && !photos.length ? (
            <TouchableOpacity style={[styles.manageAction, { backgroundColor: accentColor }]} onPress={onAddGalleryImage} accessibilityRole="button">
              <ImagePlus size={14} color="#FFFFFF" />
              <Text style={styles.manageActionText}>{copy.managePhotos}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {section === 'reviews' ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{sectionTitle('testimonials', copy.reviews)}</Text>
          {Number.isFinite(rating) && rating > 0 ? (
            <View style={styles.reviewSummary}>
              <Star size={22} color={accentColor} fill={accentColor} />
              <Text style={styles.reviewScore}>{rating.toFixed(1)}</Text>
              <Text style={styles.aboutText}>{copy.rating}</Text>
            </View>
          ) : <Text style={styles.aboutText}>{copy.noReviews}</Text>}
        </View>
      ) : null}

      <Modal visible={categoryManagerVisible} animationType="slide" transparent onRequestClose={() => setCategoryManagerVisible(false)}>
        <View style={styles.categoryModalOverlay}>
          <View style={styles.categoryModalSheet}>
            <Text style={styles.categoryModalTitle}>{isFrench ? 'Catégories de prestations' : 'Service categories'}</Text>
            <Text style={styles.categoryModalHint}>{isFrench ? 'Crée et renomme les catégories pour classer les prestations dans ta vitrine.' : 'Create and rename categories to organize services in your storefront.'}</Text>
            <ScrollView style={styles.categoryEditorList} keyboardShouldPersistTaps="handled">
              {categoryDraft.map((category) => (
                <View key={category.id} style={styles.categoryEditorRow}>
                  <View style={styles.categoryEditorTitleRow}>
                    <Text style={styles.categoryEditorKey}>{category.fr || category.en || category.id}</Text>
                    <TouchableOpacity onPress={() => removeCategoryDraft(category.id)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Supprimer la catégorie' : 'Delete category'}>
                      <Trash2 size={15} color="#B8324B" />
                    </TouchableOpacity>
                  </View>
                  <View style={styles.categoryEditorInputs}>
                    <TextInput value={category.fr} onChangeText={(value) => updateCategoryDraft(category.id, 'fr', value)} placeholder="Français" placeholderTextColor="#8A817C" style={styles.categoryEditorInput} maxLength={36} />
                    <TextInput value={category.en} onChangeText={(value) => updateCategoryDraft(category.id, 'en', value)} placeholder="English" placeholderTextColor="#8A817C" style={styles.categoryEditorInput} maxLength={36} />
                  </View>
                </View>
              ))}
              <TouchableOpacity style={styles.categoryAddAction} onPress={addCategoryDraft} accessibilityRole="button">
                <Plus size={15} color={ACCENT} />
                <Text style={styles.categoryAddText}>{isFrench ? 'Ajouter une catégorie' : 'Add a category'}</Text>
              </TouchableOpacity>
            </ScrollView>
            <TouchableOpacity style={[styles.categorySaveButton, savingCategories && { opacity: 0.6 }]} onPress={saveCategoryDraft} disabled={savingCategories} accessibilityRole="button">
              <Text style={styles.categorySaveText}>{savingCategories ? '…' : (isFrench ? 'Enregistrer' : 'Save categories')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.categoryCancelButton} onPress={() => setCategoryManagerVisible(false)} accessibilityRole="button">
              <Text style={styles.categoryCancelText}>{isFrench ? 'Annuler' : 'Cancel'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  cover: { height: 240, marginHorizontal: -16, overflow: 'hidden', backgroundColor: '#B97B5C' },
  coverImage: { flex: 1, justifyContent: 'flex-end' },
  coverImageStyle: { resizeMode: 'cover' },
  coverShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(25,17,14,0.12)' },
  coverFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#B97B5C' },
  coverBottomShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 56, backgroundColor: 'rgba(20,12,8,0.30)' },

  coverEditButton: { position: 'absolute', right: 12, top: 30, minHeight: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 17, backgroundColor: 'rgba(24,18,16,0.70)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.24)' },
  coverEditText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginHorizontal: 10, marginTop: -28, borderRadius: 16, backgroundColor: '#FFFFFF', zIndex: 1, shadowColor: '#241A14', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  avatarWrap: { width: 58, height: 58, borderRadius: 29, overflow: 'hidden' },
  avatar: { width: '100%', height: '100%', resizeMode: 'cover' },
  avatarFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0E6' },
  profileCopy: { flex: 1 },

  companyName: { color: INK, fontSize: 18, lineHeight: 22, fontWeight: '800' },
  categoryLabel: { color: ACCENT, fontSize: 9, fontWeight: '800', marginTop: 3 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  ratingValue: { color: INK, fontSize: 12, fontWeight: '800' },
  ratingLabel: { color: MUTED, fontSize: 10 },
  tabs: { flexDirection: 'row', marginTop: 15, padding: 4, borderRadius: 12, backgroundColor: '#EFE8E3' },
  workspaceTabGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginTop: 12, marginHorizontal: 10 },
  workspaceTab: { width: '48%', minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 8, paddingHorizontal: 11, borderRadius: 11, borderWidth: 1, borderColor: '#E8E1DB', backgroundColor: '#FFFFFF' },
  workspaceTabActive: { borderWidth: 1 },
  workspaceTabText: { color: INK, fontSize: 11, fontWeight: '700', flexShrink: 1 },
  workspaceTabTextActive: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', flexShrink: 1 },
  paymentSettingsButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#7C3AED' },
  paymentSettingsText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  tab: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  tabActive: { backgroundColor: '#FFFFFF' },
  tabText: { color: MUTED, fontSize: 11, fontWeight: '700' },
  tabTextActive: { color: ACCENT },
  section: { paddingTop: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 },
  proServiceActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  categoryManageAction: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#FFF0E6' },
  sectionTitle: { color: INK, fontSize: 15, fontWeight: '800', marginBottom: 10 },
  manageAction: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 10, borderRadius: 16, backgroundColor: ACCENT },
  manageActionText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  serviceCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, marginBottom: 9, borderRadius: 13, backgroundColor: '#FFFFFF' },
  serviceImage: { width: 72, height: 84, borderRadius: 10, backgroundColor: '#F6E5DA' },
  serviceImageFallback: { width: 72, height: 84, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#FFF0E6' },
  serviceCopy: { flex: 1 },
  serviceName: { color: INK, fontSize: 12, fontWeight: '800' },
  serviceCategoryBadge: { color: ACCENT, fontSize: 10, fontWeight: '800', marginTop: 3 },
  serviceDescription: { color: MUTED, fontSize: 10, lineHeight: 14, marginTop: 3 },
  servicePrice: { color: ACCENT, fontSize: 11, fontWeight: '800', marginTop: 5 },
  appointmentType: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  appointmentTypeText: { color: MUTED, fontSize: 9 },
  bookButton: { minHeight: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 9, borderRadius: 18, backgroundColor: ACCENT },
  bookButtonText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  serviceManageActions: { gap: 6 },
  manageIconButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#FFF0E6' },
  emptyState: { padding: 18, borderRadius: 12, backgroundColor: '#FFFFFF' },
  emptyText: { color: MUTED, fontSize: 12, textAlign: 'center' },
  aboutText: { color: MUTED, fontSize: 12, lineHeight: 18, marginBottom: 12 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 9 },
  infoText: { color: INK, fontSize: 12, flexShrink: 1 },
  gallery: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  galleryImage: { width: '31.5%', aspectRatio: 1, borderRadius: 9, backgroundColor: '#F6E5DA' },
  reviewSummary: { minHeight: 92, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 16, borderRadius: 14, backgroundColor: '#FFFFFF' },
  reviewScore: { color: INK, fontSize: 24, fontWeight: '800' },
  categoryModalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  categoryModalSheet: { maxHeight: '85%', paddingHorizontal: 20, paddingTop: 22, paddingBottom: 26, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#FFF9F4' },
  categoryModalTitle: { color: INK, fontSize: 20, fontWeight: '800' },
  categoryModalHint: { color: MUTED, fontSize: 13, lineHeight: 18, marginTop: 6, marginBottom: 14 },
  categoryEditorList: { flexGrow: 0 },
  categoryEditorRow: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: LINE },
  categoryEditorTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7 },
  categoryEditorKey: { color: INK, fontSize: 13, fontWeight: '800', marginBottom: 7 },
  categoryAddAction: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: '#D8CFC8', borderRadius: 9 },
  categoryAddText: { color: ACCENT, fontSize: 12, fontWeight: '800' },
  categoryEditorInputs: { flexDirection: 'row', gap: 8 },
  categoryEditorInput: { flex: 1, minHeight: 42, paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#FFFFFF', color: INK, fontSize: 13 },
  categorySaveButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 14, borderRadius: 12, backgroundColor: ACCENT },
  categorySaveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  categoryCancelButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', marginTop: 5 },
  categoryCancelText: { color: MUTED, fontSize: 13, fontWeight: '700' },
});

const homeStyles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F7F1EC' },
  mainContent: { flex: 1, backgroundColor: '#F7F1EC' },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 184 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F3D9CB' },
  avatarFallback: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  greetingWrap: { flex: 1 },
  greetingLabel: { color: MUTED, fontSize: 12 },
  greetingName: { color: INK, fontSize: 16, fontWeight: '800', marginTop: 2 },
  iconButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  searchBox: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: 24, backgroundColor: '#FFFFFF' },
  searchInput: { flex: 1, color: INK, fontSize: 14, paddingVertical: 8 },
  filterButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  hero: { width: '100%', aspectRatio: 1.85, marginTop: 14, borderRadius: 16, overflow: 'hidden', backgroundColor: '#503D35' },
  heroImage: { flex: 1, justifyContent: 'flex-end' },
  heroImageStyle: { resizeMode: 'cover' },
  heroShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(25,17,14,0.42)' },
  heroCopy: { flex: 1, justifyContent: 'space-between', padding: 16, alignItems: 'flex-start' },
  heroFallback: { flex: 1, justifyContent: 'space-between', alignItems: 'flex-start', padding: 16, backgroundColor: '#704B3A' },
  heroTitle: { color: '#FFFFFF', fontSize: 24, lineHeight: 28, fontWeight: '800', maxWidth: '80%' },
  heroSubtitle: { color: '#FFF5EF', fontSize: 13, marginTop: 4, maxWidth: '80%' },
  heroCta: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 20, backgroundColor: ACCENT, marginTop: 8 },
  heroCtaText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  rentalBrandHero: { marginTop: 14, borderRadius: 19, overflow: 'hidden', backgroundColor: '#292521' },
  rentalBrandImage: { height: 236, justifyContent: 'flex-end' },
  rentalBrandImageStyle: { resizeMode: 'cover' },
  rentalBrandContent: { padding: 18, gap: 7 },
  rentalBrandEyebrow: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.2)' },
  rentalBrandEyebrowText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  rentalBrandTitle: { color: '#FFFFFF', fontSize: 25, lineHeight: 30, fontWeight: '900' },
  rentalBrandLocation: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rentalBrandLocationText: { color: '#FFFFFF', fontSize: 11, fontWeight: '600', flexShrink: 1 },
  rentalBrandDescription: { color: 'rgba(255,255,255,0.86)', fontSize: 11, lineHeight: 16, maxWidth: '90%' },
  rentalPickupIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  rentalPickupChange: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  rentalPickupChangeText: { color: 'rgba(255,255,255,0.86)', fontSize: 12, fontWeight: '700' },
  rentalHomeHead: { marginTop: 18 },
  rentalCoverCard: { marginTop: 14, borderRadius: 22, overflow: 'hidden', borderWidth: 1, backgroundColor: '#2A211D' },
  rentalCoverImage: { height: 190, justifyContent: 'flex-end' },
  rentalCoverImageStyle: { resizeMode: 'cover' },
  rentalCoverShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(20,12,8,0.30)' },
  rentalCoverFooter: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rentalCoverLogo: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#FFFFFF' },
  rentalCoverLogoFallback: { width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' },
  rentalCoverLogoText: { fontSize: 18, fontWeight: '900', color: '#2A211D' },
  rentalCoverCopy: { flex: 1 },
  rentalCoverName: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  rentalCoverMeta: { color: 'rgba(255,255,255,0.82)', fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginTop: 3 },
  rentalHomeTitle: { fontSize: 23, lineHeight: 28, fontWeight: '900', marginTop: 16 },
  rentalHomeSubtitle: { fontSize: 11, lineHeight: 16, marginTop: 5, marginBottom: 17 },
  rentalPickupBar: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16, backgroundColor: INK },
  rentalPickupCopy: { flex: 1, minWidth: 0 },
  rentalPickupEyebrow: { color: 'rgba(255,255,255,0.7)', fontSize: 8, fontWeight: '800', textTransform: 'uppercase' },
  rentalPickupValue: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', marginTop: 3 },
  rentalPopularCategories: { marginTop: 8 },
  rentalCategoryTiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  rentalCategoryTile: { width: '23%', minHeight: 78, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 5, paddingVertical: 9, borderWidth: 1, borderRadius: 9, shadowColor: '#111827', shadowOpacity: 0.06, shadowOffset: { width: 0, height: 2 }, shadowRadius: 5, elevation: 1 },
  rentalCategoryIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  rentalCategoryText: { fontSize: 9, lineHeight: 11, fontWeight: '800', textAlign: 'center' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 8 },
  rentalSectionHeading: { marginTop: 22, marginBottom: 11 },
  sectionActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionTitle: { color: INK, fontSize: 18, fontWeight: '800' },
  sortHint: { color: MUTED, fontSize: 12 },
  seeAll: { color: MUTED, fontSize: 12 },
  rentalViewAll: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rentalViewAllIcon: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#E8E4DF' },
  basketBar: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, borderWidth: 1, backgroundColor: '#FFFFFF' },
  basketIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  basketCopy: { flex: 1 },
  basketTitle: { color: INK, fontSize: 12, fontWeight: '800' },
  basketSubtitle: { color: MUTED, fontSize: 10, marginTop: 3 },
  basketArrow: { fontSize: 25, fontWeight: '500', paddingHorizontal: 5 },
  filterRow: { gap: 8, paddingBottom: 2 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: '#FFFFFF' },
  filterChipActive: { backgroundColor: ACCENT },
  filterChipText: { color: MUTED, fontSize: 12, fontWeight: '700' },
  filterChipTextActive: { color: '#FFFFFF' },
  providerRow: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, paddingBottom: 4 },
  rentalListingRow: { gap: 12, paddingRight: 16, paddingBottom: 6 },
  rentalListingCard: { flexDirection: 'column', minHeight: 0, padding: 7, borderRadius: 10, backgroundColor: '#FFFFFF' },
  rentalListingCardSplit: { flexDirection: 'row', alignItems: 'stretch', gap: 10, padding: 8, minHeight: 150 },
  rentalListingCardEditorial: { padding: 6, borderRadius: 16 },
  rentalListingImageWrap: { width: '100%', height: 166, aspectRatio: undefined, flexGrow: 0, flexShrink: 0, borderRadius: 7 },
  rentalListingImageWrapSplit: { width: 112, height: 134, aspectRatio: undefined, flexGrow: 0, flexShrink: 0, alignSelf: 'center', borderRadius: 7 },
  rentalListingImageWrapEditorial: { height: 210, borderRadius: 12 },
  rentalListingHeart: { top: 13, right: 13, width: 32, height: 32 },
  rentalListingInfo: { width: '100%', alignSelf: 'stretch', paddingHorizontal: 5, paddingTop: 7, paddingBottom: 5 },
  rentalListingInfoSplit: { width: 'auto', flex: 1, justifyContent: 'center', paddingHorizontal: 2, paddingVertical: 5 },
  rentalListingInfoEditorial: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 12 },
  rentalLocationRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  rentalLocation: { color: MUTED, fontSize: 10, flexShrink: 1 },
  rentalListingTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  rentalListingName: { flex: 1, color: INK, fontSize: 15, lineHeight: 19, fontWeight: '800' },
  rentalListingPrice: { maxWidth: 105, color: INK, fontSize: 13, lineHeight: 17, fontWeight: '800', textAlign: 'right' },
  rentalListingDescription: { color: MUTED, fontSize: 10, lineHeight: 14, marginTop: 5 },
  rentalFeaturedList: { gap: 12, paddingBottom: 4 },
  rentalFeaturedCard: { width: '100%', overflow: 'hidden', borderWidth: 1, borderRadius: 11, backgroundColor: '#FFFFFF', shadowColor: '#111827', shadowOpacity: 0.08, shadowOffset: { width: 0, height: 3 }, shadowRadius: 7, elevation: 2 },
  rentalFeaturedImageWrap: { width: '100%', height: 205, position: 'relative' },
  rentalFeaturedImageAction: { flex: 1 },
  rentalFeaturedImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  rentalFeaturedHeart: { position: 'absolute', top: 10, right: 10, width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: '#FFFFFF' },
  rentalFeaturedInfo: { padding: 12, gap: 7 },
  rentalFeaturedTitleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  rentalFeaturedTitleCopy: { flex: 1, minWidth: 0 },
  rentalFeaturedName: { fontSize: 16, lineHeight: 20, fontWeight: '800' },
  rentalFeaturedPrice: { maxWidth: '38%', fontSize: 13, lineHeight: 17, fontWeight: '800', textAlign: 'right' },
  rentalFeaturedRating: { color: '#8A6420', fontSize: 10, fontWeight: '700' },
  rentalFeaturedSpecs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  rentalFeaturedSpec: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7, backgroundColor: '#F2ECE5', color: '#5C5148', fontSize: 10, fontWeight: '700', overflow: 'hidden' },
  rentalFeaturedButton: { minHeight: 38, alignItems: 'center', justifyContent: 'center', marginTop: 2, borderRadius: 8 },
  rentalFeaturedButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  rentalExploreHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  rentalExploreBack: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#FFFFFF' },
  rentalExploreHeaderCopy: { flex: 1 },
  rentalExploreTitle: { fontSize: 18, fontWeight: '800' },
  rentalExploreCount: { fontSize: 11, marginTop: 2 },
  rentalExploreList: { gap: 10, paddingBottom: 6 },
  rentalFilterRow: { flexDirection: 'row', gap: 7, paddingTop: 10, paddingBottom: 2 },
  rentalFilterChip: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: LINE, backgroundColor: '#FFFFFF' },
  rentalFilterChipActive: { backgroundColor: ACCENT, borderColor: ACCENT },
  rentalFilterText: { color: MUTED, fontSize: 10, fontWeight: '700' },
  rentalFilterTextActive: { color: '#FFFFFF' },
  rentalFilterSheet: { maxHeight: '82%', padding: 18, borderTopLeftRadius: 18, borderTopRightRadius: 18, backgroundColor: '#FFFFFF' },
  rentalPickupInput: { minHeight: 48, paddingHorizontal: 12, borderWidth: 1, borderColor: LINE, borderRadius: 12, color: INK, fontSize: 14, backgroundColor: '#FFFFFF' },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#E3DCD6', marginBottom: 12 },
  rentalAddressCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderRadius: 14, backgroundColor: '#FFFFFF' },
  rentalAddressIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rentalAddressCopy: { flex: 1 },
  rentalAddressEyebrow: { color: MUTED, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  rentalAddressValue: { fontSize: 14, fontWeight: '700', lineHeight: 19, marginTop: 3 },
  rentalAddressLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  rentalAddressLinkText: { fontSize: 12, fontWeight: '800' },
  rentalFieldLabel: { color: MUTED, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 14, marginBottom: 8 },
  rentalFilterTitle: { flex: 1, fontSize: 17, fontWeight: '800' },
  rentalFilterSectionTitle: { color: INK, fontSize: 12, fontWeight: '800', marginTop: 14, marginBottom: 7 },
  rentalFilterOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  rentalFilterOption: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 8, borderWidth: 1, borderColor: LINE, backgroundColor: '#FFFFFF' },
  rentalFilterOptionText: { fontSize: 11, fontWeight: '700' },
  rentalFilterEmpty: { color: MUTED, fontSize: 11, lineHeight: 16 },
  rentalFilterReset: { minHeight: 36, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  rentalFilterResetText: { fontSize: 11, fontWeight: '700' },
  rentalFilterApply: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 18, borderRadius: 9 },
  rentalFilterApplyText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  rentalExploreCard: { minHeight: 116, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 10, borderLeftWidth: 3, backgroundColor: '#FFFFFF' },
  rentalExploreMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rentalExploreImage: { width: 104, height: 96, borderRadius: 7, backgroundColor: '#E8E4DF' },
  rentalExploreCopy: { flex: 1, minWidth: 0, gap: 3 },
  rentalExploreCategory: { fontSize: 9, lineHeight: 12, fontWeight: '800', textTransform: 'uppercase' },
  rentalExploreName: { fontSize: 14, lineHeight: 18, fontWeight: '800' },
  rentalExploreDescription: { fontSize: 10, lineHeight: 14 },
  rentalExploreSide: { width: 82, alignItems: 'flex-end', justifyContent: 'space-between', alignSelf: 'stretch' },
  rentalExploreHeart: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#F7F1EC' },
  rentalExplorePrice: { fontSize: 12, fontWeight: '800', textAlign: 'right' },
  rentalPerDay: { fontSize: 9, marginTop: -7 },
  rentalDetailsButton: { minHeight: 28, justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderRadius: 7 },
  rentalDetailsButtonText: { fontSize: 9, fontWeight: '800' },
  providerCard: { position: 'relative', overflow: 'hidden', padding: 6, marginTop: 2, borderRadius: 10, backgroundColor: '#FFFFFF' },
  providerCardPortfolio: { width: '100%', padding: 8, borderRadius: 14 },
  providerCardConsulting: { width: '100%', minHeight: 96, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12, borderWidth: 1, borderColor: '#E4E0DB' },
  providerCardProfessional: { width: '100%', minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 8, borderRadius: 8, borderLeftWidth: 3, backgroundColor: '#FFFFFF' },
  providerImageWrap: { width: '100%', aspectRatio: 1.25, borderRadius: 8, overflow: 'hidden' },
  providerImagePortfolio: { aspectRatio: 1.9, borderRadius: 10 },
  providerImageConsulting: { width: 78, aspectRatio: 1, flexGrow: 0, flexShrink: 0, borderRadius: 8 },
  providerImageProfessional: { width: 58, aspectRatio: 1, flexGrow: 0, flexShrink: 0, borderRadius: 6 },
  providerImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  providerImageFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F3D9CB' },
  heartButton: { position: 'absolute', top: 10, right: 10, zIndex: 2, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  providerBottomRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 8 },
  providerInfo: { flex: 1, minWidth: 0 },
  providerCategory: { fontSize: 9, lineHeight: 12, fontWeight: '800', textTransform: 'uppercase', marginBottom: 3 },
  providerName: { color: INK, fontSize: 14, fontWeight: '800' },
  providerDescription: { color: MUTED, fontSize: 10, lineHeight: 14, marginTop: 3 },
  price: { color: INK, fontSize: 14, fontWeight: '800', marginTop: 4 },
  bookButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: ACCENT, marginBottom: 2 },
  basketQuantityBadge: { color: '#FFFFFF', fontSize: 9, fontWeight: '900', marginLeft: 2 },
  emptyState: { paddingVertical: 28, alignItems: 'center' },
  emptyText: { color: MUTED, fontSize: 14, textAlign: 'center' },
  serviceModalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  serviceModalSheet: { maxHeight: '90%', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 28, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#FFF9F4' },
  serviceModalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  serviceModalHeading: { flex: 1 },
  serviceModalEyebrow: { color: ACCENT, fontSize: 11, fontWeight: '800' },
  serviceModalName: { color: INK, fontSize: 20, fontWeight: '800', marginTop: 3 },
  serviceModalClose: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#EFE8E3' },
  serviceModalImage: { width: '100%', aspectRatio: 1.2, borderRadius: 14, backgroundColor: '#F3D9CB', resizeMode: 'cover' },
  serviceModalThumbs: { gap: 8, paddingVertical: 10 },
  serviceModalThumb: { width: 64, height: 64, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent', borderRadius: 10 },
  serviceModalThumbSelected: { borderColor: ACCENT },
  serviceModalThumbImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  serviceModalDescription: { color: MUTED, fontSize: 14, lineHeight: 20, marginTop: 8 },
  serviceModalFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 16 },
  serviceModalPrice: { color: INK, fontSize: 17, fontWeight: '800' },
  serviceRequestButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: ACCENT },
  serviceRequestText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  basketPage: { flex: 1, backgroundColor: '#F7F1EC' },
  basketHeader: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: LINE, backgroundColor: '#FFFFFF' },
  basketBack: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#F4EEE9' },
  basketHeaderCopy: { flex: 1 },
  basketPageTitle: { color: INK, fontSize: 17, fontWeight: '900' },
  basketPageSubtitle: { color: MUTED, fontSize: 10, marginTop: 2 },
  basketClear: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  basketPageList: { flex: 1 },
  basketPageContent: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  basketPageItem: { minHeight: 92, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: LINE },
  basketPageImage: { width: 66, height: 66, borderRadius: 10, backgroundColor: '#ECE7E2', resizeMode: 'cover' },
  basketPageImageFallback: { alignItems: 'center', justifyContent: 'center' },
  basketPageItemCopy: { flex: 1, minWidth: 0 },
  basketPageItemName: { color: INK, fontSize: 13, fontWeight: '800' },
  basketPageItemCategory: { fontSize: 10, fontWeight: '700', marginTop: 3 },
  basketPageItemDescription: { color: MUTED, fontSize: 10, lineHeight: 14, marginTop: 3 },
  basketPageItemPrice: { color: MUTED, fontSize: 11, marginTop: 4 },
  quantityControl: { width: 34, alignItems: 'center', borderRadius: 17, overflow: 'hidden', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: LINE },
  quantityButton: { width: 32, height: 30, alignItems: 'center', justifyContent: 'center' },
  quantityValue: { color: INK, fontSize: 11, fontWeight: '800', paddingVertical: 2 },
  basketSummary: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderTopColor: LINE, backgroundColor: '#FFFFFF' },
  basketSummaryRow: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  basketSummaryLabel: { color: MUTED, fontSize: 11 },
  basketSummaryValue: { color: INK, fontSize: 12, fontWeight: '700' },
  basketTotalRow: { marginTop: 4, paddingTop: 8, borderTopWidth: 1, borderStyle: 'dashed', borderTopColor: LINE },
  basketTotalLabel: { color: INK, fontSize: 14, fontWeight: '900' },
  basketTotalValue: { color: INK, fontSize: 14, fontWeight: '900' },
  basketDisclaimer: { color: MUTED, fontSize: 10, lineHeight: 15, marginTop: 8, marginBottom: 10 },
  basketSubmit: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 24 },
  basketSubmitText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});