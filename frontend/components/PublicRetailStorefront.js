import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import * as Location from 'expo-location';
import { ArrowRight, ChevronLeft, Gift, Heart, House, Search, ShoppingBag, ShoppingCart, X } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import AuthPromptModal from './AuthPromptModal';
import FullScreenPhoto from './FullScreenPhoto';
import { createRetailCheckout, getMyDishLikes, getMyLoyaltyPoints, getPublicRetailProducts, recordProductView, toggleDishLike, validatePromotionCoupon } from '../services/api';
import { convertMinor, currencyScale, loadRates } from '../utils/currency';
import { unitPrice } from '../utils/dishPricing';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';

const COLOR_SWATCHES = {
  black: '#222222', noir: '#222222', white: '#FFFFFF', blanc: '#FFFFFF',
  red: '#D14343', rouge: '#D14343', blue: '#3975C6', bleu: '#3975C6',
  navy: '#21365B', marine: '#21365B', green: '#39805B', vert: '#39805B', olive: '#64764B',
  yellow: '#E4BD44', jaune: '#E4BD44', pink: '#D9789A', rose: '#D9789A',
  purple: '#8556A8', violet: '#8556A8', gray: '#8B8B8B', grey: '#8B8B8B', gris: '#8B8B8B', silver: '#AEB4BC', argent: '#AEB4BC',
  brown: '#79533D', marron: '#79533D', beige: '#D5C2A1', sand: '#D5C2A1', sable: '#D5C2A1', orange: '#DC7A35',
};
const DEMO_COVER_IMAGE = 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=1400&q=85';

function colorSwatch(color) {
  const key = String(color || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(COLOR_SWATCHES, key) ? COLOR_SWATCHES[key] : '#9CA3AF';
}

function cartLineKey(productId, size = '', color = '') {
  return JSON.stringify([String(productId), size, color]);
}

function createDemoProducts(isFrench) {
  return [
    {
      _id: 'demo-wireless-headphones',
      name: isFrench ? 'Casque audio sans fil' : 'Studio wireless headphones',
      description: isFrench ? 'Son immersif et confort pour toute la journée.' : 'Immersive sound with all-day comfort.',
      category: isFrench ? 'Audio' : 'Audio',
      imageUrl: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1000&q=85',
      priceMinor: 8900,
      currency: 'USD',
      stockOnHand: 12,
      isAvailable: true,
      isFeatured: true,
      discountPercent: 10,
      badge: 'offer',
      sizes: [],
      colors: isFrench ? ['Noir', 'Argent', 'Bleu'] : ['Black', 'Silver', 'Blue'],
      tags: [],
    },
    {
      _id: 'demo-tech-backpack',
      name: isFrench ? 'Sac à dos Tech' : 'Everyday tech backpack',
      description: isFrench ? 'Rangement rembourré pour ordinateur et accessoires.' : 'Padded storage for a laptop and daily essentials.',
      category: isFrench ? 'Accessoires' : 'Accessories',
      imageUrl: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=1000&q=85',
      priceMinor: 7400,
      currency: 'USD',
      stockOnHand: 18,
      isAvailable: true,
      sizes: isFrench ? ['13 pouces', '15 pouces', '17 pouces'] : ['13-inch', '15-inch', '17-inch'],
      colors: isFrench ? ['Noir', 'Olive', 'Sable'] : ['Black', 'Olive', 'Sand'],
      tags: [],
    },
    {
      _id: 'demo-smartwatch-active',
      name: isFrench ? 'Montre connectée Active' : 'Active smartwatch',
      description: isFrench ? 'Suivi quotidien dans un format léger.' : 'Lightweight everyday activity tracking.',
      category: isFrench ? 'Objets connectés' : 'Wearables',
      imageUrl: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1000&q=85',
      priceMinor: 12900,
      currency: 'USD',
      stockOnHand: 7,
      isAvailable: true,
      sizes: [],
      colors: isFrench ? ['Noir', 'Argent'] : ['Black', 'Silver'],
      tags: [],
    },
    {
      _id: 'demo-portable-speaker',
      name: isFrench ? 'Enceinte Bluetooth portable' : 'Portable Bluetooth speaker',
      description: isFrench ? 'Un son clair à emporter partout.' : 'Clear sound in a compact, portable design.',
      category: isFrench ? 'Audio' : 'Audio',
      imageUrl: 'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=1000&q=85',
      priceMinor: 5900,
      currency: 'USD',
      stockOnHand: 9,
      isAvailable: true,
      sizes: [],
      colors: isFrench ? ['Noir', 'Bleu'] : ['Black', 'Blue'],
      tags: [],
    },
  ];
}

function formatMoney(minor, currency, locale) {
  const code = currency || 'USD';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code })
      .format((minor || 0) / currencyScale(code));
  } catch (_) {
    return `${((minor || 0) / currencyScale(code)).toFixed(2)} ${code}`;
  }
}

function distanceBetweenKm(from, to) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export default function PublicRetailStorefront({ companyId, companyName = '', coverSubtitle = '', categoryVisual, coverImage = '', initialProductId = '', initialProductRequestId = '', initialCouponCode = '', activityFeed = null }) {
  const { colors: theme } = useTheme();
  const { activeLanguage } = useLanguage();
  const { isGuest, user } = useUser();
  const navigation = useNavigation();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isFrench = activeLanguage === 'fr';
  const locale = isFrench ? 'fr-FR' : 'en-US';
  const detailImageHeight = Math.min(screenWidth / 1.05, screenHeight * 0.48);
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [products, setProducts] = useState([]);
  const [isDemoCatalog, setIsDemoCatalog] = useState(false);
  const [failedCoverUri, setFailedCoverUri] = useState('');
  const [likedProductIds, setLikedProductIds] = useState([]);
  const [loyaltyAccounts, setLoyaltyAccounts] = useState([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [busyFavoriteId, setBusyFavoriteId] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [productPhotoVisible, setProductPhotoVisible] = useState(false);
  const openedInitialProductRequestRef = useRef('');
  const [selectedSize, setSelectedSize] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [activeView, setActiveView] = useState('home');
  const [coverDescriptionVisible, setCoverDescriptionVisible] = useState(false);
  const [paymentOptions, setPaymentOptions] = useState({ stripe: false, paypal: false });
  const [deliveryZones, setDeliveryZones] = useState([]);
  const [storeLocation, setStoreLocation] = useState(null);
  const [rates, setRates] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [cart, setCart] = useState({});
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const [fulfillmentType, setFulfillmentType] = useState('pickup');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Fill the contact fields from the saved profile, without overwriting typing.
  useEffect(() => {
    if (isGuest || !user) return;
    setCustomerName((current) => (current.trim() ? current : String(user.name || '').trim()));
    setCustomerEmail((current) => (current.trim() ? current : String(user.email || '').trim()));
    setCustomerPhone((current) => (current.trim() ? current : String(user.phone || '').trim()));
  }, [isGuest, user?.name, user?.email, user?.phone]);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryPosition, setDeliveryPosition] = useState(null);
  const [isLocating, setIsLocating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);

  useEffect(() => {
    const code = String(initialCouponCode || '').trim().toUpperCase();
    if (!code) return;
    setCouponCode(code);
    setAppliedCoupon(null);
  }, [initialCouponCode]);
  const [loyaltyPointsInput, setLoyaltyPointsInput] = useState('');
  const [authPromptVisible, setAuthPromptVisible] = useState(false);

  const copy = isFrench
    ? {
        title: 'Boutique', home: 'Accueil', explore: 'Explorer', exploreTitle: 'Explorer les produits', homeTitle: `Découvre ${companyName || 'la boutique'}`, coverSubtitle: 'La technologie pour le quotidien', coverAction: 'Explorer la boutique', readDescription: 'Lire la description', descriptionTitle: 'À propos de la boutique', productSection: 'Nos produits', search: 'Rechercher un produit', all: 'Tout', add: 'Ajouter', chooseOptions: 'Choisir les options', size: 'Taille', color: 'Couleur', featured: 'À la une', viewDetails: 'Voir le détail', detail: 'Détail du produit', close: 'Fermer', remove: 'Supprimer', demoPreview: 'Aperçu de démonstration · aucune commande réelle', demoCartMessage: 'Ces articles illustrent le parcours. Les commandes sont désactivées en mode aperçu.', continueShopping: 'Continuer mes achats',
        inStock: 'En stock', unavailable: 'Indisponible', emptyTitle: 'La boutique prépare son catalogue', emptyDescription: 'Les produits seront affichés ici dès qu’ils seront disponibles.', noMatchTitle: 'Aucun résultat', noMatch: 'Essaie une autre recherche ou retire certains filtres.', clearFilters: 'Effacer les filtres', clearSearch: 'Effacer la recherche',
        favorites: 'Favoris', favorite: 'Ajouter aux favoris', unfavorite: 'Retirer des favoris',
        loyaltyTitle: 'Fidélité', loyaltyHint: '100 points = 1 USD · crédités après paiement complet.', usePoints: 'Points à utiliser', pointsAvailable: 'disponibles', pointsError: 'Solde de points insuffisant.',
        cart: 'Panier', cartTitle: 'Mon panier', items: 'article(s)', checkout: 'Commander', subtotal: 'Sous-total', total: 'Total',
        pickup: 'Retrait', delivery: 'Livraison', address: 'Adresse de livraison', addressPlaceholder: 'Adresse complète',
        locate: 'Utiliser ma position', locating: 'Localisation…', locationRequired: 'Indique une adresse et utilise ta position pour calculer la zone.',
        noZone: 'Cette adresse est en dehors des zones de livraison.', deliveryFee: 'Frais de livraison',
        payment: 'Paiement en ligne', chargedInUsd: 'Le paiement en ligne est débité en USD.', name: 'Nom complet', email: 'E-mail', phone: 'Téléphone',
        signIn: 'Connecte-toi pour commander et suivre la livraison.', noPayments: 'Le paiement en ligne n’est pas encore activé par ce vendeur.',
        payNow: 'Payer maintenant', placeOrder: 'Payer et commander', placing: 'Ouverture du paiement…', loadError: 'Impossible de charger la boutique.',
        checkoutError: 'Impossible de créer la commande.', emptyCart: 'Ajoute un produit pour continuer.', coupon: 'Code promo', applyCoupon: 'Appliquer', discount: 'Remise', couponApplied: 'Code appliqué', couponError: 'Code promotionnel invalide.',
      }
    : {
        title: 'Shop', home: 'Home', explore: 'Explore', exploreTitle: 'Explore products', homeTitle: `Discover ${companyName || 'the shop'}`, coverSubtitle: 'Technology for everyday life', coverAction: 'Explore the shop', readDescription: 'Read description', descriptionTitle: 'About the shop', productSection: 'Our products', search: 'Search products', all: 'All', add: 'Add', chooseOptions: 'Choose options', size: 'Size', color: 'Color', featured: 'Featured', viewDetails: 'View details', detail: 'Product details', close: 'Close', remove: 'Remove', demoPreview: 'Demo preview · no real orders', demoCartMessage: 'These sample products illustrate the shopping flow. Checkout is disabled in preview mode.', continueShopping: 'Continue shopping',
        inStock: 'In stock', unavailable: 'Unavailable', emptyTitle: 'This shop is preparing its catalog', emptyDescription: 'Products will appear here as soon as they are available.', noMatchTitle: 'No results', noMatch: 'Try another search or remove some filters.', clearFilters: 'Clear filters', clearSearch: 'Clear search',
        favorites: 'Favorites', favorite: 'Add to favorites', unfavorite: 'Remove from favorites',
        loyaltyTitle: 'Loyalty', loyaltyHint: '100 points = 1 USD · credited after full payment.', usePoints: 'Points to use', pointsAvailable: 'available', pointsError: 'Not enough loyalty points.',
        cart: 'Cart', cartTitle: 'My Cart', items: 'item(s)', checkout: 'Checkout', subtotal: 'Subtotal', total: 'Total',
        pickup: 'Pickup', delivery: 'Delivery', address: 'Delivery address', addressPlaceholder: 'Full address',
        locate: 'Use my location', locating: 'Locating…', locationRequired: 'Enter an address and use your location to calculate the delivery zone.',
        noZone: 'This address is outside the delivery zones.', deliveryFee: 'Delivery fee',
        payment: 'Online payment', chargedInUsd: 'Online payments are charged in USD.', name: 'Full name', email: 'Email', phone: 'Phone',
        signIn: 'Sign in to order and track delivery.', noPayments: 'Online payment is not enabled by this seller yet.',
        payNow: 'Pay now', placeOrder: 'Pay and place order', placing: 'Opening payment…', loadError: 'Unable to load the shop.',
        checkoutError: 'Unable to create the order.', emptyCart: 'Add a product to continue.', coupon: 'Promo code', applyCoupon: 'Apply', discount: 'Discount', couponApplied: 'Code applied', couponError: 'Invalid promotion code.',
      };

  useEffect(() => {
    let active = true;
    const demoPreviewAllowed = typeof __DEV__ !== 'undefined'
      && __DEV__
      && String(companyName).trim().toLowerCase() === 'tech galaxy';
    setIsLoading(true);
    setIsDemoCatalog(false);
    Promise.all([getPublicRetailProducts(companyId, { page: 1, limit: 100 }), loadRates()])
      .then(([response, nextRates]) => {
        if (!active) return;
        const catalog = response?.data || [];
        const useDemoCatalog = demoPreviewAllowed && !catalog.length;
        setProducts(useDemoCatalog ? createDemoProducts(isFrench) : catalog);
        setIsDemoCatalog(useDemoCatalog);
        setPaymentOptions(response?.paymentOptions || { stripe: false, paypal: false });
        setDeliveryZones(response?.deliveryZones || []);
        setStoreLocation(response?.storeLocation || null);
        setRates(nextRates);
        setPaymentMethod(response?.paymentOptions?.stripe ? 'stripe' : response?.paymentOptions?.paypal ? 'paypal' : '');
        setError('');
      })
      .catch((loadError) => {
        if (!active) return;
        if (demoPreviewAllowed) {
          setProducts(createDemoProducts(isFrench));
          setIsDemoCatalog(true);
          setError('');
        } else {
          setError(loadError?.response?.data?.error || copy.loadError);
        }
      })
      .finally(() => { if (active) setIsLoading(false); });
    return () => { active = false; };
  }, [companyId, companyName, copy.loadError, isFrench]);

  useEffect(() => {
    let active = true;
    if (isGuest) {
      setLikedProductIds([]);
      return () => { active = false; };
    }
    getMyDishLikes(companyId)
      .then((ids) => { if (active) setLikedProductIds(ids.map(String)); })
      .catch(() => { if (active) setLikedProductIds([]); });
    return () => { active = false; };
  }, [companyId, isGuest]);

  useEffect(() => {
    let active = true;
    if (isGuest) {
      setLoyaltyAccounts([]);
      return () => { active = false; };
    }
    getMyLoyaltyPoints(companyId)
      .then((result) => { if (active) setLoyaltyAccounts(result?.accounts || []); })
      .catch(() => { if (active) setLoyaltyAccounts([]); });
    return () => { active = false; };
  }, [companyId, isGuest]);

  useEffect(() => { setAppliedCoupon(null); setLoyaltyPointsInput(''); }, [cart, fulfillmentType]);

  const categories = useMemo(() => [...new Set(products.map((product) => String(product.category || '').trim()).filter(Boolean))], [products]);
  const fullCoverDescription = String(coverSubtitle || '').trim();
  const canExpandCoverDescription = fullCoverDescription.length > 110;
  const resolvedCoverUri = coverImage ? resolveAvatarUri(coverImage, API_URL) : '';
  const storeCoverUri = isDemoCatalog && failedCoverUri !== DEMO_COVER_IMAGE
    ? DEMO_COVER_IMAGE
    : resolvedCoverUri && failedCoverUri !== resolvedCoverUri ? resolvedCoverUri : '';
  const featuredProduct = products.find((product) => product.isFeatured && product.isAvailable !== false) || products[0] || null;
  const visibleProducts = useMemo(() => products.filter((product) => (
    (!selectedCategory || product.category === selectedCategory)
    && (!favoritesOnly || likedProductIds.includes(String(product._id)))
    && (!search.trim() || `${product.name} ${product.description} ${product.category}`.toLowerCase().includes(search.trim().toLowerCase()))
  )), [products, search, selectedCategory, favoritesOnly, likedProductIds]);
  const displayedProducts = activeView === 'home' ? visibleProducts.slice(0, 4) : visibleProducts;
  const productCardWidth = screenWidth >= 1100 ? '23.5%' : screenWidth >= 700 ? '31.7%' : '48%';
  const cartLines = useMemo(() => {
    const productsById = new Map(products.map((product) => [String(product._id), product]));
    return Object.entries(cart)
      .map(([key, line]) => ({ ...line, key, product: productsById.get(String(line.productId)) }))
      .filter((line) => line.product && line.quantity > 0);
  }, [products, cart]);
  const getProductCartQuantity = (productId) => cartLines
    .filter((line) => String(line.productId) === String(productId))
    .reduce((sum, line) => sum + line.quantity, 0);
  const subtotalUsd = cartLines.reduce((sum, line) => {
    if (sum === null) return null;
    const productQuantity = getProductCartQuantity(line.product._id);
    const convertedUnit = convertMinor(unitPrice(line.product, productQuantity), line.product.currency, 'USD', rates);
    return convertedUnit === null ? null : sum + (convertedUnit * line.quantity);
  }, 0);
  const distanceKm = deliveryPosition && storeLocation?.latitude != null && storeLocation?.longitude != null
    ? distanceBetweenKm(
        { latitude: Number(storeLocation.latitude), longitude: Number(storeLocation.longitude) },
        deliveryPosition,
      )
    : null;
  const deliveryZone = distanceKm === null
    ? null
    : deliveryZones.find((zone) => distanceKm <= Number(zone.maxDistanceKm)) || null;
  const deliveryFeeUsd = deliveryZone
    ? convertMinor(deliveryZone.feeMinor, deliveryZone.currency, 'USD', rates)
    : fulfillmentType === 'delivery' ? null : 0;
  const discountUsd = appliedCoupon?.discountMinor || 0;
  const pointsAvailable = Number(loyaltyAccounts.find((account) => account.currency === 'USD')?.pointsBalance || 0);
  const maxPointsRedeemable = subtotalUsd === null ? 0 : Math.max(0, Math.min(pointsAvailable, Math.floor(subtotalUsd - discountUsd - 1)));
  const pointsRequested = Number(loyaltyPointsInput || 0);
  const loyaltyDiscountUsd = Math.floor((Math.min(pointsRequested, maxPointsRedeemable) * currencyScale('USD')) / 100);
  const totalUsd = subtotalUsd === null || deliveryFeeUsd === null ? null : subtotalUsd - discountUsd - loyaltyDiscountUsd + deliveryFeeUsd;

  const openProductDetail = (product) => {
    if (!isGuest) recordProductView(product._id).catch(() => null);
    const savedVariant = cartLines.find((line) => String(line.productId) === String(product._id)) || {};
    setSelectedSize(savedVariant.size || product.sizes?.[0] || '');
    setSelectedColor(savedVariant.color || product.colors?.[0] || '');
    setSelectedProduct(product);
  };

  useEffect(() => {
    const productId = String(initialProductId || '').trim();
    const requestId = String(initialProductRequestId || productId).trim();
    if (!productId || !requestId || isLoading || openedInitialProductRequestRef.current === requestId) return;
    const product = products.find((item) => String(item._id) === productId);
    if (!product) return;
    openedInitialProductRequestRef.current = requestId;
    openProductDetail(product);
  }, [initialProductId, initialProductRequestId, isLoading, products]);

  const addProduct = (product, variant = null) => {
    const hasOptions = Boolean(product.sizes?.length || product.colors?.length);
    if (hasOptions && !variant) {
      openProductDetail(product);
      return false;
    }
    if (Number(product.stockOnHand) <= getProductCartQuantity(product._id)) return false;
    const selection = { size: variant?.size || '', color: variant?.color || '' };
    const key = cartLineKey(product._id, selection.size, selection.color);
    setCart((current) => ({
      ...current,
      [key]: {
        productId: String(product._id),
        ...selection,
        quantity: Number(current[key]?.quantity || 0) + 1,
      },
    }));
    return true;
  };

  const addProductFromDetails = (product) => {
    if (!product) return;
    const variant = { size: selectedSize, color: selectedColor };
    if ((product.sizes?.length && !variant.size) || (product.colors?.length && !variant.color)) return;
    if (addProduct(product, variant)) setSelectedProduct(null);
  };

  const buyProductNow = (product) => {
    if (!product) return;
    const variant = { size: selectedSize, color: selectedColor };
    if ((product.sizes?.length && !variant.size) || (product.colors?.length && !variant.color)) return;
    if (!addProduct(product, variant)) return;
    setSelectedProduct(null);
    setAppliedCoupon(null);
    setCheckoutError('');
    setCheckoutVisible(true);
  };

  const adjustQuantity = (lineKey, delta) => {
    setCart((current) => {
      const line = current[lineKey];
      if (!line) return current;
      const product = products.find((item) => String(item._id) === String(line.productId));
      const otherQuantity = Object.entries(current)
        .filter(([key, item]) => key !== lineKey && String(item.productId) === String(line.productId))
        .reduce((sum, [, item]) => sum + Number(item.quantity || 0), 0);
      const maxLineQuantity = Math.max(0, Number(product?.stockOnHand || 0) - otherQuantity);
      const next = Math.max(0, Math.min(maxLineQuantity, Number(line.quantity || 0) + delta));
      const updated = { ...current };
      if (next) updated[lineKey] = { ...line, quantity: next };
      else delete updated[lineKey];
      return updated;
    });
  };

  const toggleFavorite = async (product) => {
    const productId = String(product._id);
    if (isDemoCatalog) {
      setLikedProductIds((current) => current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId]);
      return;
    }
    if (isGuest) {
      setAuthPromptVisible(true);
      return;
    }
    if (busyFavoriteId) return;
    setBusyFavoriteId(productId);
    try {
      const result = await toggleDishLike(companyId, productId);
      setLikedProductIds((current) => result.liked
        ? [...new Set([...current, productId])]
        : current.filter((entry) => entry !== productId));
    } catch (favoriteError) {
      setError(favoriteError?.response?.data?.error || favoriteError?.message || copy.loadError);
    } finally {
      setBusyFavoriteId('');
    }
  };

  const useCurrentLocation = async () => {
    setIsLocating(true);
    setCheckoutError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') throw new Error(copy.locationRequired);
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setDeliveryPosition({ latitude: position.coords.latitude, longitude: position.coords.longitude });
    } catch (locationError) {
      setCheckoutError(locationError?.message || copy.locationRequired);
    } finally {
      setIsLocating(false);
    }
  };

  const applyCoupon = async () => {
    if (!couponCode.trim() || subtotalUsd === null || subtotalUsd <= 0) {
      setCheckoutError(copy.couponError);
      return;
    }
    setCheckoutError('');
    try {
      setAppliedCoupon(await validatePromotionCoupon(companyId, {
        code: couponCode.trim(),
        subtotalMinor: Math.round(subtotalUsd),
        currency: 'USD',
        lines: cartLines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
      }));
    } catch (couponError) {
      setAppliedCoupon(null);
      setCheckoutError(couponError?.response?.data?.error || copy.couponError);
    }
  };

  const submitOrder = async () => {
    if (isDemoCatalog) return setCheckoutError(copy.demoCartMessage);
    if (!cartLines.length) return setCheckoutError(copy.emptyCart);
    if (isGuest) {
      setCheckoutVisible(false);
      setAuthPromptVisible(true);
      return;
    }
    if (!paymentOptions[paymentMethod]) return setCheckoutError(copy.noPayments);
    if (fulfillmentType === 'delivery' && (!deliveryAddress.trim() || !deliveryPosition || !deliveryZone)) {
      return setCheckoutError(deliveryZones.length && deliveryPosition ? copy.noZone : copy.locationRequired);
    }
    if (totalUsd === null || totalUsd <= 0) return setCheckoutError(copy.checkoutError);
    if (pointsRequested > pointsAvailable || pointsRequested > maxPointsRedeemable) return setCheckoutError(copy.pointsError);

    setIsSubmitting(true);
    setCheckoutError('');
    try {
      const order = await createRetailCheckout(companyId, {
        currency: 'USD',
        paymentMethod,
        fulfillmentType,
        customer: { name: customerName, email: customerEmail, phone: customerPhone },
        couponCode: appliedCoupon?.code || '',
        loyaltyPointsToRedeem: pointsRequested,
        lines: cartLines.map(({ product, quantity, size, color }) => ({ productId: product._id, quantity, size, color })),
        ...(fulfillmentType === 'delivery' ? {
          deliveryAddress: deliveryAddress.trim(),
          deliveryLatitude: deliveryPosition.latitude,
          deliveryLongitude: deliveryPosition.longitude,
        } : {}),
      });
      if (!order?.checkoutUrl) throw new Error(copy.checkoutError);
      await Linking.openURL(order.checkoutUrl);
      setCheckoutVisible(false);
      setCart({});
      Alert.alert(copy.title, isFrench ? 'Commande créée. Tu peux suivre son statut dans Mes commandes.' : 'Order created. Track its status in My orders.');
    } catch (checkoutError) {
      setCheckoutError(checkoutError?.response?.data?.error || checkoutError?.message || copy.checkoutError);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) return <ActivityIndicator color={theme.pink} style={styles.loader} />;

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerIcon}><Text style={styles.headerIconText}>{categoryVisual?.icon || '🛍️'}</Text></View>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>{categoryVisual?.label || copy.title}</Text>
          <Text style={styles.title}>{companyName || copy.title}</Text>
        </View>
        <TouchableOpacity style={styles.cartButton} onPress={() => { setCheckoutError(''); setCheckoutVisible(true); }} accessibilityRole="button" accessibilityLabel={copy.cart}>
          <ShoppingCart size={17} color={theme.text} />
          <Text style={styles.cartButtonText}>{cartLines.reduce((sum, line) => sum + line.quantity, 0)}</Text>
        </TouchableOpacity>
      </View>
      {loyaltyAccounts.length ? (
        <View style={styles.loyaltyBanner}>
          <Gift size={16} color={theme.green} />
          <View style={styles.loyaltyCopy}>
            <Text style={styles.loyaltyTitle}>{copy.loyaltyTitle}</Text>
            <Text style={styles.loyaltyPoints}>{loyaltyAccounts.map((account) => `${account.pointsBalance} pts · ${account.currency}`).join('  ·  ')}</Text>
          </View>
          <Text style={styles.loyaltyHint}>{copy.loyaltyHint}</Text>
        </View>
      ) : null}
      {isDemoCatalog ? <View style={styles.demoBanner}><Text style={styles.demoBannerText}>{copy.demoPreview}</Text></View> : null}
      <View style={[styles.storeCover, canExpandCoverDescription && styles.storeCoverExpanded]}>
        {storeCoverUri ? <Image source={{ uri: storeCoverUri }} style={styles.storeCoverImage} resizeMode="cover" onError={() => setFailedCoverUri(storeCoverUri)} /> : null}
        <View style={styles.storeCoverOverlay} />
        <View style={styles.storeCoverContent}>
          <Text style={styles.storeCoverEyebrow}>{categoryVisual?.label || copy.title}</Text>
          <Text style={styles.storeCoverTitle}>{activeView === 'home' ? copy.homeTitle : copy.exploreTitle}</Text>
          <Text style={styles.storeCoverSubtitle} numberOfLines={2}>{fullCoverDescription || copy.coverSubtitle}</Text>
          {canExpandCoverDescription ? (
            <TouchableOpacity onPress={() => setCoverDescriptionVisible(true)} accessibilityRole="button" accessibilityLabel={copy.readDescription}>
              <Text style={styles.storeCoverReadMore}>{copy.readDescription}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={styles.storeCoverButton} onPress={() => setActiveView('explore')} accessibilityRole="button">
            <Text style={styles.storeCoverButtonText}>{copy.coverAction}</Text>
            <ArrowRight size={14} color={theme.text} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.viewTabs}>
        <TouchableOpacity style={[styles.viewTab, activeView === 'home' && styles.viewTabActive]} onPress={() => setActiveView('home')} accessibilityRole="button" accessibilityState={{ selected: activeView === 'home' }}>
          <House size={16} color={activeView === 'home' ? theme.pinkSoft : theme.muted} />
          <Text style={[styles.viewTabText, activeView === 'home' && styles.viewTabTextActive]}>{copy.home}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.viewTab, activeView === 'explore' && styles.viewTabActive]} onPress={() => setActiveView('explore')} accessibilityRole="button" accessibilityState={{ selected: activeView === 'explore' }}>
          <Search size={16} color={activeView === 'explore' ? theme.pinkSoft : theme.muted} />
          <Text style={[styles.viewTabText, activeView === 'explore' && styles.viewTabTextActive]}>{copy.explore}</Text>
        </TouchableOpacity>
      </View>
      {products.length ? <>
        <View style={styles.searchRow}>
          <TextInput value={search} onChangeText={setSearch} placeholder={copy.search} placeholderTextColor={theme.muted} style={styles.search} returnKeyType="search" accessibilityLabel={copy.search} />
          {search ? <TouchableOpacity style={styles.clearSearch} onPress={() => setSearch('')} accessibilityRole="button" accessibilityLabel={copy.clearSearch}><X size={16} color={theme.muted} /></TouchableOpacity> : null}
        </View>
      {activeView === 'home' && featuredProduct ? (
        <View style={styles.featuredSection}>
          <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{copy.featured}</Text><TouchableOpacity onPress={() => { setSelectedCategory(''); setSearch(''); setFavoritesOnly(false); setActiveView('explore'); }} accessibilityRole="button"><Text style={styles.viewAll}>{isFrench ? 'Tout voir' : 'View all'} ›</Text></TouchableOpacity></View>
          <View style={styles.featuredCard}>
            <TouchableOpacity style={styles.featuredImageAction} onPress={() => openProductDetail(featuredProduct)} activeOpacity={0.88} accessibilityRole="button">
              {featuredProduct.imageUrl ? <Image source={{ uri: resolveAvatarUri(featuredProduct.imageUrl, API_URL) }} style={styles.featuredImage} resizeMode="cover" /> : <View style={[styles.featuredImage, styles.productPlaceholder]}><Text style={styles.productPlaceholderIcon}>{categoryVisual?.icon || '🛍️'}</Text></View>}
            </TouchableOpacity>
            {featuredProduct.discountPercent > 0 ? <Text style={styles.featuredBadge}>-{featuredProduct.discountPercent}%</Text> : null}
            <TouchableOpacity style={styles.favoriteButton} onPress={() => toggleFavorite(featuredProduct)} disabled={busyFavoriteId === String(featuredProduct._id)} accessibilityRole="button" accessibilityLabel={likedProductIds.includes(String(featuredProduct._id)) ? copy.unfavorite : copy.favorite}>
              <Heart size={16} color={likedProductIds.includes(String(featuredProduct._id)) ? '#D74862' : theme.text} fill={likedProductIds.includes(String(featuredProduct._id)) ? '#D74862' : 'transparent'} />
            </TouchableOpacity>
            <View style={styles.featuredInfo}>
              <View style={styles.featuredProductCopy}>
                <TouchableOpacity style={styles.featuredNameAction} onPress={() => openProductDetail(featuredProduct)}><Text style={styles.productName} numberOfLines={2}>{featuredProduct.name}</Text></TouchableOpacity>
                <Text style={styles.productPrice}>{formatMoney(unitPrice(featuredProduct), featuredProduct.currency, locale)}</Text>
              </View>
              <Text style={styles.featuredMeta}>{featuredProduct.category || ''}{featuredProduct.stockOnHand > 0 ? ` · ${copy.inStock}` : ''}</Text>
              <TouchableOpacity style={styles.featuredButton} onPress={() => openProductDetail(featuredProduct)} accessibilityRole="button"><Text style={styles.featuredButtonText}>{copy.viewDetails}</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}
      <TouchableOpacity style={[styles.favoriteFilter, favoritesOnly && styles.favoriteFilterActive]} onPress={() => setFavoritesOnly((current) => !current)} accessibilityRole="button" accessibilityState={{ selected: favoritesOnly }} accessibilityLabel={copy.favorites}>
        <Heart size={15} color={favoritesOnly ? '#FFFFFF' : theme.pinkSoft} fill={favoritesOnly ? '#FFFFFF' : 'transparent'} />
        <Text style={[styles.favoriteFilterText, favoritesOnly && styles.favoriteFilterTextActive]}>{copy.favorites}</Text>
      </TouchableOpacity>
      {categories.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
          {[{ key: '', label: copy.all }, ...categories.map((category) => ({ key: category, label: category }))].map((item) => (
            <TouchableOpacity key={item.key || 'all'} style={[styles.categoryChip, selectedCategory === item.key && styles.categoryChipActive]} onPress={() => setSelectedCategory(item.key)} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected: selectedCategory === item.key }}>
              <Text style={[styles.categoryText, selectedCategory === item.key && styles.categoryTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      ) : null}
      </> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!products.length && !error ? (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}><ShoppingBag size={27} color={theme.pinkSoft} /></View>
          <Text style={styles.emptyTitle}>{copy.emptyTitle}</Text>
          <Text style={styles.emptyDescription}>{copy.emptyDescription}</Text>
        </View>
      ) : null}
      {products.length > 0 && !displayedProducts.length ? (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}><Search size={25} color={theme.pinkSoft} /></View>
          <Text style={styles.emptyTitle}>{copy.noMatchTitle}</Text>
          <Text style={styles.emptyDescription}>{copy.noMatch}</Text>
          <TouchableOpacity style={styles.clearFiltersButton} onPress={() => { setSearch(''); setSelectedCategory(''); setFavoritesOnly(false); }} accessibilityRole="button">
            <Text style={styles.clearFiltersText}>{copy.clearFilters}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {displayedProducts.length ? <Text style={styles.productSectionTitle}>{copy.productSection}</Text> : null}
      <View style={styles.grid}>
        {displayedProducts.map((product) => {
          const quantity = getProductCartQuantity(product._id);
          const canAdd = Number(product.stockOnHand) > quantity && Number(product.priceMinor) > 0;
          const hasOptions = Boolean(product.sizes?.length || product.colors?.length);
          const isFavorite = likedProductIds.includes(String(product._id));
          const imageUri = resolveAvatarUri(product.imageUrl, API_URL);
          return (
            <View key={String(product._id)} style={[styles.product, { width: productCardWidth }]}>
              <TouchableOpacity style={styles.productImageAction} onPress={() => openProductDetail(product)} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel={`${copy.viewDetails}: ${product.name}`}>
                {imageUri ? <Image source={{ uri: imageUri }} style={styles.productImage} /> : (
                  <View style={[styles.productImage, styles.productPlaceholder]}>
                    <Text style={styles.productPlaceholderIcon}>{categoryVisual?.icon || '🛍️'}</Text>
                  </View>
                )}
              </TouchableOpacity>
              {!!product.badge && <Text style={styles.badge}>{product.badge}</Text>}
              <TouchableOpacity style={styles.favoriteButton} onPress={() => toggleFavorite(product)} disabled={busyFavoriteId === String(product._id)} accessibilityRole="button" accessibilityLabel={isFavorite ? copy.unfavorite : copy.favorite}>
                <Heart size={16} color={isFavorite ? '#D74862' : theme.text} fill={isFavorite ? '#D74862' : 'transparent'} />
              </TouchableOpacity>
              <View style={styles.productCopy}>
                <TouchableOpacity onPress={() => openProductDetail(product)} accessibilityRole="button">
                  <Text style={styles.productName} numberOfLines={2}>{product.name}</Text>
                </TouchableOpacity>
                {product.description ? <Text style={styles.productDescription} numberOfLines={2}>{product.description}</Text> : null}
                <Text style={styles.productPrice}>{formatMoney(unitPrice(product), product.currency, locale)}</Text>
                <Text style={styles.stock}>{product.stockOnHand > 0 ? `${copy.inStock} · ${product.stockOnHand}` : copy.unavailable}</Text>
                {hasOptions ? (
                  <TouchableOpacity style={[styles.addButton, !canAdd && styles.disabledButton]} disabled={!canAdd} onPress={() => openProductDetail(product)}>
                    <Text style={styles.addButtonText}>{canAdd ? `${copy.chooseOptions}${quantity ? ` · ${quantity}` : ''}` : copy.unavailable}</Text>
                  </TouchableOpacity>
                ) : quantity ? (
                  <View style={styles.quantityRow}>
                    <TouchableOpacity style={styles.quantityButton} onPress={() => adjustQuantity(cartLineKey(product._id), -1)}><Text style={styles.quantityButtonText}>−</Text></TouchableOpacity>
                    <Text style={styles.quantity}>{quantity}</Text>
                    <TouchableOpacity style={styles.quantityButton} disabled={!canAdd} onPress={() => addProduct(product)}><Text style={[styles.quantityButtonText, !canAdd && styles.disabledText]}>+</Text></TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity style={[styles.addButton, !canAdd && styles.disabledButton]} disabled={!canAdd} onPress={() => addProduct(product)}>
                    <Text style={styles.addButtonText}>{canAdd ? (hasOptions ? copy.chooseOptions : copy.add) : copy.unavailable}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}
      </View>

      {activityFeed}

      <Modal visible={coverDescriptionVisible} transparent animationType="fade" onRequestClose={() => setCoverDescriptionVisible(false)}>
        <View style={styles.coverDescriptionRoot}>
          <TouchableOpacity style={styles.coverDescriptionBackdrop} activeOpacity={1} onPress={() => setCoverDescriptionVisible(false)} accessibilityRole="button" accessibilityLabel={copy.close} />
          <View style={[styles.coverDescriptionSheet, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.coverDescriptionHeader}>
              <Text style={styles.coverDescriptionTitle}>{copy.descriptionTitle}</Text>
              <TouchableOpacity onPress={() => setCoverDescriptionVisible(false)} accessibilityRole="button" accessibilityLabel={copy.close}><X size={20} color={theme.muted} /></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.coverDescriptionContent}>
              <Text style={styles.coverDescriptionText}>{fullCoverDescription}</Text>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(selectedProduct)} animationType="slide" onRequestClose={() => { if (productPhotoVisible) setProductPhotoVisible(false); else setSelectedProduct(null); }}>
        <SafeAreaView style={styles.detailRoot} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setSelectedProduct(null)} accessibilityRole="button" accessibilityLabel={copy.close}>
              <ChevronLeft size={22} color={theme.text} />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>{copy.detail}</Text>
            <TouchableOpacity onPress={() => selectedProduct && toggleFavorite(selectedProduct)} accessibilityRole="button" accessibilityLabel={copy.favorite}>
              <Heart size={19} color={selectedProduct && likedProductIds.includes(String(selectedProduct._id)) ? '#D74862' : theme.text} fill={selectedProduct && likedProductIds.includes(String(selectedProduct._id)) ? '#D74862' : 'transparent'} />
            </TouchableOpacity>
          </View>
          {selectedProduct ? (
            <>
            <ScrollView style={styles.detailScroll} contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
              {selectedProduct.imageUrl
                ? <TouchableOpacity onPress={() => setProductPhotoVisible(true)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Agrandir la photo' : 'Enlarge photo'}><Image source={{ uri: resolveAvatarUri(selectedProduct.imageUrl, API_URL) }} style={[styles.detailImage, { height: detailImageHeight }]} resizeMode="cover" /></TouchableOpacity>
                : <View style={[styles.detailImage, { height: detailImageHeight }, styles.productPlaceholder]}><Text style={styles.productPlaceholderIcon}>{categoryVisual?.icon || '🛍️'}</Text></View>}
              <Text style={styles.detailCategory}>{selectedProduct.category || copy.title}</Text>
              <View style={styles.detailTitleRow}>
                <Text style={styles.detailName}>{selectedProduct.name}</Text>
                <Text style={styles.detailPrice}>{formatMoney(unitPrice(selectedProduct), selectedProduct.currency, locale)}</Text>
              </View>
              {selectedProduct.sizes?.length ? (
                <View style={styles.variantSection}>
                  <Text style={styles.variantLabel}>{copy.size}</Text>
                  <View style={styles.variantOptions}>
                    {selectedProduct.sizes.map((size) => (
                      <TouchableOpacity key={size} style={[styles.sizeOption, selectedSize === size && styles.sizeOptionActive]} onPress={() => setSelectedSize(size)} accessibilityRole="button" accessibilityState={{ selected: selectedSize === size }}>
                        <Text style={[styles.sizeOptionText, selectedSize === size && styles.sizeOptionTextActive]}>{size}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : null}
              {selectedProduct.colors?.length ? (
                <View style={styles.variantSection}>
                  <Text style={styles.variantLabel}>{copy.color}</Text>
                  <View style={styles.variantOptions}>
                    {selectedProduct.colors.map((color) => (
                      <TouchableOpacity key={color} style={[styles.colorOption, selectedColor === color && styles.colorOptionActive]} onPress={() => setSelectedColor(color)} accessibilityRole="button" accessibilityState={{ selected: selectedColor === color }}>
                        <View style={[styles.colorSwatch, { backgroundColor: colorSwatch(color) }, colorSwatch(color) === '#FFFFFF' && styles.colorSwatchWhite]} />
                        <Text style={[styles.sizeOptionText, selectedColor === color && styles.sizeOptionTextActive]}>{color}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : null}
              <Text style={styles.detailStock}>{Number(selectedProduct.stockOnHand) > 0 ? `${copy.inStock} · ${selectedProduct.stockOnHand}` : copy.unavailable}</Text>
              {!!selectedProduct.description ? <Text style={styles.detailDescription}>{selectedProduct.description}</Text> : null}
              {(selectedProduct.tags || []).length ? (
                <View style={styles.detailTags}>{selectedProduct.tags.map((tag) => <Text key={tag} style={styles.detailTag}>{tag}</Text>)}</View>
              ) : null}
            </ScrollView>
            <View style={[styles.detailFooter, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <TouchableOpacity
                style={[styles.detailSecondaryButton, getProductCartQuantity(selectedProduct._id) >= Number(selectedProduct.stockOnHand) && styles.disabledButton]}
                disabled={getProductCartQuantity(selectedProduct._id) >= Number(selectedProduct.stockOnHand)}
                onPress={() => addProductFromDetails(selectedProduct)}
                accessibilityRole="button"
                accessibilityLabel={copy.add}
              >
                <Text style={styles.detailSecondaryButtonText}>{getProductCartQuantity(selectedProduct._id) < Number(selectedProduct.stockOnHand) ? copy.add : copy.unavailable}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.detailPayButton, (getProductCartQuantity(selectedProduct._id) >= Number(selectedProduct.stockOnHand) || Number(selectedProduct.priceMinor) <= 0) && styles.disabledButton]}
                disabled={getProductCartQuantity(selectedProduct._id) >= Number(selectedProduct.stockOnHand) || Number(selectedProduct.priceMinor) <= 0}
                onPress={() => buyProductNow(selectedProduct)}
                accessibilityRole="button"
                accessibilityLabel={copy.payNow}
              >
                <Text style={styles.detailAddButtonText}>{getProductCartQuantity(selectedProduct._id) < Number(selectedProduct.stockOnHand) && Number(selectedProduct.priceMinor) > 0 ? copy.payNow : copy.unavailable}</Text>
              </TouchableOpacity>
            </View>
            </>
          ) : null}
          <FullScreenPhoto visible={productPhotoVisible} uri={resolveAvatarUri(selectedProduct?.imageUrl, API_URL)} onClose={() => setProductPhotoVisible(false)} isFrench={isFrench} />
        </SafeAreaView>
      </Modal>

      <Modal visible={checkoutVisible} animationType="slide" onRequestClose={() => setCheckoutVisible(false)}>
        <SafeAreaView style={styles.modalRoot} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setCheckoutVisible(false)}><Text style={styles.modalClose}>‹</Text></TouchableOpacity>
            <Text style={styles.modalTitle}>{copy.cartTitle}</Text>
            <View style={styles.modalSpacer} />
          </View>
          <ScrollView contentContainerStyle={styles.checkoutContent} keyboardShouldPersistTaps="handled">
            {cartLines.map(({ key, product, quantity, size, color }) => (
              <View key={key} style={styles.checkoutLine}>
                {product.imageUrl
                  ? <Image source={{ uri: resolveAvatarUri(product.imageUrl, API_URL) }} style={styles.checkoutLineImage} />
                  : <View style={[styles.checkoutLineImage, styles.productPlaceholder]}><Text style={styles.checkoutLinePlaceholder}>{categoryVisual?.icon || '🛍️'}</Text></View>}
                <View style={styles.checkoutLineInfo}>
                  <Text style={styles.checkoutLineName} numberOfLines={1}>{quantity} × {product.name}</Text>
                  {size || color ? <Text style={styles.checkoutLineVariant} numberOfLines={1}>{[size && `${copy.size}: ${size}`, color && `${copy.color}: ${color}`].filter(Boolean).join(' · ')}</Text> : null}
                  <View style={styles.checkoutQuantity}>
                    <TouchableOpacity onPress={() => adjustQuantity(key, -1)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Réduire la quantité' : 'Decrease quantity'}><Text style={styles.checkoutQuantityAction}>−</Text></TouchableOpacity>
                    <Text style={styles.checkoutQuantityValue}>{quantity}</Text>
                    <TouchableOpacity onPress={() => addProduct(product, { size, color })} disabled={getProductCartQuantity(product._id) >= Number(product.stockOnHand)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Augmenter la quantité' : 'Increase quantity'}><Text style={[styles.checkoutQuantityAction, getProductCartQuantity(product._id) >= Number(product.stockOnHand) && styles.disabledText]}>+</Text></TouchableOpacity>
                  </View>
                </View>
                <Text style={styles.checkoutLinePrice}>{formatMoney(unitPrice(product, getProductCartQuantity(product._id)) * quantity, product.currency, locale)}</Text>
                <TouchableOpacity onPress={() => adjustQuantity(key, -quantity)} accessibilityRole="button" accessibilityLabel={`${copy.remove}: ${product.name}${size ? `, ${copy.size} ${size}` : ''}${color ? `, ${copy.color} ${color}` : ''}`}>
                  <X size={16} color={theme.muted} />
                </TouchableOpacity>
              </View>
            ))}
            {!cartLines.length ? <Text style={styles.empty}>{copy.emptyCart}</Text> : null}
            {cartLines.length && !isDemoCatalog ? <>
            <Text style={styles.sectionTitle}>{isFrench ? 'Réception' : 'Fulfillment'}</Text>
            <View style={styles.segmentRow}>
              {['pickup', 'delivery'].map((type) => (
                <TouchableOpacity key={type} style={[styles.segment, fulfillmentType === type && styles.segmentActive]} onPress={() => { setFulfillmentType(type); setCheckoutError(''); }}>
                  <Text style={[styles.segmentText, fulfillmentType === type && styles.segmentTextActive]}>{type === 'pickup' ? copy.pickup : copy.delivery}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {fulfillmentType === 'delivery' ? (
              <>
                <TextInput value={deliveryAddress} onChangeText={setDeliveryAddress} placeholder={copy.addressPlaceholder} placeholderTextColor={theme.muted} style={styles.input} />
                <TouchableOpacity style={styles.locationButton} onPress={useCurrentLocation} disabled={isLocating}>
                  {isLocating ? <ActivityIndicator color={theme.pink} /> : <Text style={styles.locationButtonText}>{copy.locate}</Text>}
                </TouchableOpacity>
                {distanceKm !== null ? <Text style={styles.helper}>{distanceKm.toFixed(1)} km · {deliveryZone ? formatMoney(convertMinor(deliveryZone.feeMinor, deliveryZone.currency, 'USD', rates), 'USD', locale) : copy.noZone}</Text> : null}
              </>
            ) : null}
            <Text style={styles.sectionTitle}>{isFrench ? 'Coordonnées' : 'Contact details'}</Text>
            <TextInput value={customerName} onChangeText={setCustomerName} placeholder={copy.name} placeholderTextColor={theme.muted} style={styles.input} />
            <TextInput value={customerEmail} onChangeText={setCustomerEmail} placeholder={copy.email} placeholderTextColor={theme.muted} keyboardType="email-address" autoCapitalize="none" style={styles.input} />
            <TextInput value={customerPhone} onChangeText={setCustomerPhone} placeholder={copy.phone} placeholderTextColor={theme.muted} keyboardType="phone-pad" style={styles.input} />
            <Text style={styles.sectionTitle}>{copy.coupon}</Text>
            <View style={styles.couponRow}>
              <TextInput value={couponCode} onChangeText={(value) => { setCouponCode(value.toUpperCase()); setAppliedCoupon(null); }} placeholder={copy.coupon} placeholderTextColor={theme.muted} autoCapitalize="characters" style={[styles.input, styles.couponInput]} />
              <TouchableOpacity style={styles.couponButton} onPress={applyCoupon}><Text style={styles.couponButtonText}>{copy.applyCoupon}</Text></TouchableOpacity>
            </View>
            {appliedCoupon ? <Text style={styles.couponApplied}>{copy.couponApplied} · −{formatMoney(discountUsd, 'USD', locale)}</Text> : null}
            {loyaltyAccounts.some((account) => account.currency === 'USD') ? (
              <View style={styles.pointsRow}>
                <View style={styles.pointsCopy}><Text style={styles.totalLabel}>{copy.usePoints}</Text><Text style={styles.helper}>{pointsAvailable} {copy.pointsAvailable} · {copy.loyaltyHint}</Text></View>
                <TextInput value={loyaltyPointsInput} onChangeText={setLoyaltyPointsInput} placeholder="0" placeholderTextColor={theme.muted} keyboardType="number-pad" style={styles.pointsInput} />
              </View>
            ) : null}
            <Text style={styles.sectionTitle}>{copy.payment}</Text>
            <Text style={styles.helper}>{copy.chargedInUsd}</Text>
            <View style={styles.segmentRow}>
              {['stripe', 'paypal'].filter((method) => paymentOptions[method]).map((method) => (
                <TouchableOpacity key={method} style={[styles.segment, paymentMethod === method && styles.segmentActive]} onPress={() => setPaymentMethod(method)}>
                  <Text style={[styles.segmentText, paymentMethod === method && styles.segmentTextActive]}>{method === 'stripe' ? 'Visa · Stripe' : 'PayPal'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {!paymentOptions.stripe && !paymentOptions.paypal ? <Text style={styles.helper}>{copy.noPayments}</Text> : null}
            <View style={styles.totalRow}><Text style={styles.totalLabel}>{copy.subtotal}</Text><Text style={styles.totalValue}>{subtotalUsd === null ? '—' : formatMoney(subtotalUsd, 'USD', locale)}</Text></View>
            {discountUsd > 0 ? <View style={styles.totalRow}><Text style={styles.totalLabel}>{copy.discount}</Text><Text style={styles.discountValue}>−{formatMoney(discountUsd, 'USD', locale)}</Text></View> : null}
            {loyaltyDiscountUsd > 0 ? <View style={styles.totalRow}><Text style={styles.totalLabel}>{copy.loyaltyTitle}</Text><Text style={styles.discountValue}>−{formatMoney(loyaltyDiscountUsd, 'USD', locale)}</Text></View> : null}
            {fulfillmentType === 'delivery' ? <View style={styles.totalRow}><Text style={styles.totalLabel}>{copy.deliveryFee}</Text><Text style={styles.totalValue}>{deliveryFeeUsd === null ? '—' : formatMoney(deliveryFeeUsd, 'USD', locale)}</Text></View> : null}
            <View style={[styles.totalRow, styles.grandTotalRow]}><Text style={styles.grandTotalLabel}>{copy.total}</Text><Text style={styles.grandTotalValue}>{totalUsd === null ? '—' : formatMoney(totalUsd, 'USD', locale)}</Text></View>
            {checkoutError ? <Text style={styles.error}>{checkoutError}</Text> : null}
            {isGuest ? <Text style={styles.helper}>{copy.signIn}</Text> : null}
            <TouchableOpacity style={[styles.payButton, (isSubmitting || !paymentOptions[paymentMethod]) && styles.disabledButton]} onPress={submitOrder} disabled={isSubmitting || !paymentOptions[paymentMethod]}>
              {isSubmitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.payButtonText}>{copy.placeOrder}</Text>}
            </TouchableOpacity>
            </> : null}
          </ScrollView>
          {cartLines.length && isDemoCatalog ? (
            <View style={styles.demoCartFooter}>
              <View style={[styles.demoCartNotice, { backgroundColor: theme.surfaceRaised }]}>
                <Text style={styles.demoCartText}>{copy.demoCartMessage}</Text>
                <TouchableOpacity style={styles.demoCartButton} onPress={() => setCheckoutVisible(false)} accessibilityRole="button">
                  <Text style={styles.demoCartButtonText}>{copy.continueShopping}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </SafeAreaView>
      </Modal>
      <AuthPromptModal
        visible={authPromptVisible}
        onClose={() => setAuthPromptVisible(false)}
        onSignIn={() => { setAuthPromptVisible(false); navigation.navigate('Login'); }}
        onSignUp={() => { setAuthPromptVisible(false); navigation.navigate('Register'); }}
      />
    </View>
  );
}

const createStyles = (theme) => StyleSheet.create({
  root: { width: '100%', maxWidth: 1180, alignSelf: 'center', paddingHorizontal: 14, paddingBottom: 28, backgroundColor: theme.background },
  loader: { marginVertical: 40 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  headerIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceRaised },
  headerIconText: { fontSize: 22 },
  headerCopy: { flex: 1 },
  loyaltyBanner: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10, padding: 11, borderRadius: 9, backgroundColor: theme.surfaceRaised },
  loyaltyCopy: { flex: 1 },
  loyaltyTitle: { color: theme.text, fontSize: 11, fontWeight: '800' },
  loyaltyPoints: { color: theme.green, fontSize: 12, fontWeight: '800', marginTop: 2 },
  loyaltyHint: { maxWidth: 120, color: theme.muted, fontSize: 9, textAlign: 'right' },
  demoBanner: { marginBottom: 10, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 8, backgroundColor: theme.tint },
  demoBannerText: { color: theme.tintText, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  storeCover: { position: 'relative', height: 164, overflow: 'hidden', marginTop: 8, marginBottom: 14, borderRadius: 12, backgroundColor: theme.surfaceRaised },
  storeCoverExpanded: { height: 184 },
  storeCoverImage: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, width: '100%', height: '100%' },
  storeCoverOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(10, 8, 14, 0.52)' },
  storeCoverContent: { flex: 1, alignItems: 'flex-start', justifyContent: 'center', paddingHorizontal: 17, paddingVertical: 13 },
  storeCoverEyebrow: { color: '#E1B9FF', fontSize: 10, fontWeight: '900', textTransform: 'uppercase' },
  storeCoverTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '900', marginTop: 3 },
  storeCoverSubtitle: { maxWidth: 340, color: '#FFFFFF', fontSize: 11, lineHeight: 16, marginTop: 3 },
  storeCoverReadMore: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', textDecorationLine: 'underline', marginTop: 3 },
  storeCoverButton: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10, paddingHorizontal: 11, borderRadius: 8, backgroundColor: '#FFFFFF' },
  storeCoverButtonText: { color: '#211B24', fontSize: 11, fontWeight: '800' },
  viewTabs: { flexDirection: 'row', gap: 4, marginBottom: 12, padding: 4, borderRadius: 11, backgroundColor: theme.surfaceRaised },
  viewTab: { flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 8 },
  viewTabActive: { backgroundColor: theme.surface },
  viewTabText: { color: theme.muted, fontSize: 12, fontWeight: '700' },
  viewTabTextActive: { color: theme.text, fontWeight: '800' },
  eyebrow: { color: theme.pinkSoft, fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  title: { color: theme.text, fontSize: 20, fontWeight: '800', marginTop: 2 },
  cartButton: { minWidth: 44, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: theme.surfaceRaised, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  cartButtonText: { color: theme.text, fontSize: 12, fontWeight: '800' },
  searchRow: { position: 'relative' },
  search: { minHeight: 44, paddingHorizontal: 13, paddingRight: 40, borderRadius: 10, borderWidth: 1, borderColor: theme.border, color: theme.text, backgroundColor: theme.surface },
  clearSearch: { position: 'absolute', top: 0, right: 0, width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  featuredSection: { marginTop: 18, marginBottom: 4 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 },
  viewAll: { color: theme.pinkSoft, fontSize: 12, fontWeight: '800' },
  featuredCard: { position: 'relative', height: 180, minHeight: 180, flexDirection: 'row', overflow: 'hidden', borderRadius: 12, backgroundColor: theme.surfaceRaised },
  featuredImageAction: { width: '48%', height: 180 },
  featuredImage: { width: '100%', height: 180, backgroundColor: theme.surface },
  featuredInfo: { flex: 1, justifyContent: 'center', padding: 12 },
  featuredProductCopy: { gap: 4 },
  featuredNameAction: { alignSelf: 'flex-start' },
  featuredMeta: { color: theme.muted, fontSize: 10, marginTop: 6 },
  featuredBadge: { position: 'absolute', top: 9, left: 9, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6, overflow: 'hidden', color: '#FFFFFF', backgroundColor: theme.pink, fontSize: 10, fontWeight: '800' },
  featuredButton: { minHeight: 34, alignItems: 'center', justifyContent: 'center', marginTop: 10, paddingHorizontal: 9, borderRadius: 8, backgroundColor: theme.pink },
  featuredButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  productSectionTitle: { color: theme.text, fontSize: 16, fontWeight: '900', marginTop: 18, marginBottom: 10 },
  favoriteFilter: { alignSelf: 'flex-start', minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, paddingHorizontal: 11, borderRadius: 17, backgroundColor: theme.surfaceRaised },
  favoriteFilterActive: { backgroundColor: theme.pinkSoft },
  favoriteFilterText: { color: theme.pinkSoft, fontSize: 11, fontWeight: '800' },
  favoriteFilterTextActive: { color: '#FFFFFF' },
  categoryRow: { gap: 8, paddingVertical: 12 },
  categoryChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
  categoryChipActive: { backgroundColor: theme.pink, borderColor: theme.pink },
  categoryText: { color: theme.muted, fontSize: 12, fontWeight: '700' },
  categoryTextActive: { color: '#FFFFFF' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  product: { position: 'relative', width: '48%', overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, marginBottom: 4 },
  productImage: { width: '100%', aspectRatio: 1.15, backgroundColor: theme.surfaceRaised },
  productPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  productPlaceholderIcon: { fontSize: 34 },
  badge: { position: 'absolute', top: 8, left: 8, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6, backgroundColor: theme.pink, color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  favoriteButton: { position: 'absolute', top: 7, right: 7, zIndex: 2, width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: theme.surface },
  productCopy: { padding: 10 },
  productName: { minHeight: 34, color: theme.text, fontSize: 13, fontWeight: '800' },
  productDescription: { minHeight: 30, color: theme.muted, fontSize: 10, lineHeight: 14, marginTop: 3 },
  productPrice: { color: theme.pinkSoft, fontSize: 14, fontWeight: '800', marginTop: 6 },
  stock: { color: theme.muted, fontSize: 10, marginTop: 3 },
  addButton: { minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: theme.pink, marginTop: 8 },
  addButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  disabledButton: { opacity: 0.5 },
  disabledText: { opacity: 0.4 },
  quantityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, marginTop: 7 },
  quantityButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: theme.surfaceRaised },
  quantityButtonText: { color: theme.text, fontSize: 18, fontWeight: '700' },
  quantity: { minWidth: 18, textAlign: 'center', color: theme.text, fontWeight: '800' },
  empty: { color: theme.muted, textAlign: 'center', marginVertical: 30 },
  emptyState: { alignItems: 'center', marginTop: 22, marginBottom: 26, paddingHorizontal: 20, paddingVertical: 24, borderRadius: 12, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
  emptyIcon: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center', marginBottom: 12, borderRadius: 27, backgroundColor: theme.surfaceRaised },
  emptyTitle: { color: theme.text, textAlign: 'center', fontSize: 16, fontWeight: '800' },
  emptyDescription: { maxWidth: 280, color: theme.muted, textAlign: 'center', fontSize: 12, lineHeight: 18, marginTop: 6 },
  demoCartFooter: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, borderTopWidth: 1, borderColor: theme.border, backgroundColor: theme.background },
  demoCartNotice: { alignItems: 'center', padding: 14, borderRadius: 10, backgroundColor: theme.surfaceRaised },
  demoCartText: { color: theme.muted, textAlign: 'center', fontSize: 12, lineHeight: 18 },
  demoCartButton: { minHeight: 38, justifyContent: 'center', marginTop: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: theme.pink },
  demoCartButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  clearFiltersButton: { minHeight: 36, justifyContent: 'center', marginTop: 12, paddingHorizontal: 13, borderRadius: 8, backgroundColor: theme.tint },
  clearFiltersText: { color: theme.tintText, fontSize: 12, fontWeight: '800' },
  coverDescriptionRoot: { flex: 1, justifyContent: 'center', paddingHorizontal: 20, backgroundColor: 'rgba(0,0,0,0.55)' },
  coverDescriptionBackdrop: { ...StyleSheet.absoluteFillObject },
  coverDescriptionSheet: { maxHeight: '72%', padding: 18, borderWidth: 1, borderRadius: 12 },
  coverDescriptionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderColor: theme.border },
  coverDescriptionTitle: { flex: 1, color: theme.text, fontSize: 16, fontWeight: '800' },
  coverDescriptionContent: { paddingTop: 14, paddingBottom: 6 },
  coverDescriptionText: { color: theme.text, fontSize: 14, lineHeight: 21 },
  error: { color: '#E0556B', fontSize: 12, marginTop: 8 },
  modalRoot: { flex: 1, backgroundColor: theme.background },
  detailRoot: { flex: 1, backgroundColor: theme.background },
  detailScroll: { flex: 1 },
  detailContent: { paddingBottom: 20 },
  detailImage: { width: '100%', backgroundColor: theme.surfaceRaised },
  detailCategory: { color: theme.pinkSoft, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', marginHorizontal: 18, marginTop: 18 },
  detailTitleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginHorizontal: 18, marginTop: 5 },
  detailName: { flex: 1, color: theme.text, fontSize: 22, fontWeight: '900' },
  detailPrice: { color: theme.pinkSoft, fontSize: 17, fontWeight: '900' },
  detailStock: { color: theme.green, fontSize: 12, fontWeight: '700', marginHorizontal: 18, marginTop: 7 },
  variantSection: { marginHorizontal: 18, marginTop: 17 },
  variantLabel: { color: theme.text, fontSize: 13, fontWeight: '800', marginBottom: 8 },
  variantOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sizeOption: { minWidth: 42, minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 11, borderWidth: 1, borderColor: theme.border, borderRadius: 8, backgroundColor: theme.surface },
  sizeOptionActive: { borderColor: theme.pink, backgroundColor: theme.tint },
  sizeOptionText: { color: theme.muted, fontSize: 12, fontWeight: '700' },
  sizeOptionTextActive: { color: theme.tintText, fontWeight: '900' },
  colorOption: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 9, borderWidth: 1, borderColor: theme.border, borderRadius: 18, backgroundColor: theme.surface },
  colorOptionActive: { borderColor: theme.pink, backgroundColor: theme.tint },
  colorSwatch: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)' },
  colorSwatchWhite: { borderColor: theme.border },
  detailDescription: { color: theme.muted, fontSize: 13, lineHeight: 19, marginHorizontal: 18, marginTop: 16 },
  detailTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginHorizontal: 18, marginTop: 14 },
  detailTag: { overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 6, borderRadius: 14, color: theme.text, backgroundColor: theme.surfaceRaised, fontSize: 11, fontWeight: '700' },
  detailFooter: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 8, borderTopWidth: 1 },
  detailSecondaryButton: { minHeight: 48, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surfaceRaised, paddingHorizontal: 10 },
  detailSecondaryButtonText: { color: theme.text, fontSize: 13, fontWeight: '800' },
  detailPayButton: { minHeight: 48, flex: 1.35, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: theme.pink, paddingHorizontal: 10 },
  detailAddButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  modalHeader: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, borderBottomWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
  modalClose: { width: 34, color: theme.pinkSoft, fontSize: 30 },
  modalTitle: { flex: 1, textAlign: 'center', color: theme.text, fontSize: 17, fontWeight: '800' },
  modalSpacer: { width: 34 },
  checkoutContent: { padding: 16, paddingBottom: 36 },
  checkoutLine: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderColor: theme.border },
  checkoutLineImage: { width: 48, height: 48, borderRadius: 7, backgroundColor: theme.surfaceRaised },
  checkoutLinePlaceholder: { fontSize: 19 },
  checkoutLineInfo: { flex: 1, alignItems: 'flex-start', gap: 5 },
  checkoutLineName: { flex: 1, color: theme.text, fontSize: 12, fontWeight: '700' },
  checkoutLineVariant: { color: theme.muted, fontSize: 10, fontWeight: '600' },
  checkoutLinePrice: { color: theme.text, fontSize: 12, fontWeight: '700' },
  checkoutQuantity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkoutQuantityAction: { color: theme.pinkSoft, fontSize: 20, fontWeight: '700' },
  checkoutQuantityValue: { color: theme.text, fontSize: 12, fontWeight: '800' },
  sectionTitle: { color: theme.text, fontSize: 14, fontWeight: '800', marginTop: 18, marginBottom: 9 },
  segmentRow: { flexDirection: 'row', gap: 8 },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
  segmentActive: { borderColor: theme.pink, backgroundColor: theme.tint },
  segmentText: { color: theme.muted, fontSize: 12, fontWeight: '700' },
  segmentTextActive: { color: theme.tintText },
  input: { minHeight: 44, marginTop: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, color: theme.text },
  couponRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  couponInput: { flex: 1, marginTop: 0 },
  couponButton: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: theme.surfaceRaised },
  couponButtonText: { color: theme.pinkSoft, fontSize: 12, fontWeight: '800' },
  couponApplied: { color: theme.green, fontSize: 12, fontWeight: '700', marginTop: 6 },
  pointsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 12 },
  pointsCopy: { flex: 1 },
  pointsInput: { width: 84, minHeight: 40, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, color: theme.text, textAlign: 'center' },
  locationButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 8, backgroundColor: theme.surfaceRaised },
  locationButtonText: { color: theme.pinkSoft, fontSize: 12, fontWeight: '800' },
  helper: { color: theme.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7 },
  totalLabel: { color: theme.muted, fontSize: 13 },
  totalValue: { color: theme.text, fontSize: 13, fontWeight: '700' },
  discountValue: { color: theme.green, fontSize: 13, fontWeight: '800' },
  grandTotalRow: { marginTop: 4, paddingTop: 12, borderTopWidth: 1, borderColor: theme.border },
  grandTotalLabel: { color: theme.text, fontSize: 15, fontWeight: '800' },
  grandTotalValue: { color: theme.pinkSoft, fontSize: 16, fontWeight: '800' },
  payButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 18, borderRadius: 10, backgroundColor: theme.pink },
  payButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});