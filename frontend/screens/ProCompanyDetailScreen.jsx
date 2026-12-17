import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  FlatList,
  Image,
  Dimensions,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Pressable,
  ScrollView,
  TextInput,
  Modal,
  Alert,
  ActivityIndicator,
  Platform,
  StatusBar,
  Keyboard,
  KeyboardAvoidingView
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { confirmCompanyAddress, prepareCompanyAddressForSave } from '../utils/companyAddress';
import { Share } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import api, { getCompanyById, getCompanyPublicLink, getCompanyQrImageUrl, getProducts, getServiceViewCounts } from "../services/api";
import { useFocusEffect } from '@react-navigation/native';
import { useUser } from "../context/UserContext";
import { useLanguage } from "../context/LanguageContext";
import { useTheme } from "../context/ThemeContext";
import { dishBadges, unitPrice } from "../utils/dishPricing";
import { getProductCatalogCategoryId, getServiceRequestCategoryId } from "../utils/businessTypes";
import { getRestaurantMenuImageSuggestions } from "../utils/restaurantMenuMedia";
import { TAG_ICONS } from "../components/menu/theme";
import { AlertCircle, ArrowRight, CalendarDays, CheckCircle2, Globe, ImagePlus, Mail, MapPin, Pencil, Phone, Plus, Scissors, Search, Sparkles, Trash2, X } from 'lucide-react-native';
import { getBusinessContactErrors, sanitizePhoneDigits } from '../utils/businessContact';
import { getVehicleRentalDisplayName } from '../utils/vehicleRentalPresentation';
import BusinessHoursEditor from '../components/BusinessHoursEditor';
import BusinessServiceAreaEditor from '../components/BusinessServiceAreaEditor';
import AuthPromptModal from '../components/AuthPromptModal';
import QrShareModal from '../components/QrShareModal';
import { auth } from '../services/firebase';
import { API_URL, APP_DOWNLOAD_URLS } from '../env';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { isLocalAssetUri, resolveAvatarUri } from "../utils/profileUtils";
import { useBusinessTypes } from "../hooks/useBusinessTypes";
import { CompanyCategoryCover, CompanyCategoryPhotoBadge, getCompanyCategoryVisual } from '../components/CompanyCategoryVisual';
import CompanyDesignPicker from '../components/CompanyDesignPicker';
import { recommendBusinessDesignPresetId } from '../utils/businessDesignPresets';
import BusinessExperiencePicker from '../components/BusinessExperiencePicker';
import { createBusinessExperience, recommendBusinessLayout } from '../utils/businessExperienceLayouts';
import BeautyFashionProfileExperience, { DEFAULT_BEAUTY_SERVICE_CATEGORIES } from '../components/BeautyFashionProfileExperience';
import { LayoutAnimation, UIManager } from "react-native";
import { Animated } from "react-native";
import { BlurView } from "expo-blur";
import { WebView } from "react-native-webview";
import { Grid2X2, LayoutDashboard, Tags, Utensils } from 'lucide-react-native';


if (Platform.OS === "android") {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const { width } = Dimensions.get("window");

const PURPLE = "#8B2FC9"; 
const PURPLE_LIGHT = "#EDE9FE";
const PURPLE_MID = "#C4B5FD";
const RED = "#EF4444";
const GREEN = "#16A34A";

function formatProductPrice(priceMinor, currency, locale) {
  try {
    const code = currency || 'XOF';
    const digits = new Intl.NumberFormat(locale, { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format((priceMinor || 0) / (10 ** digits));
  } catch (_) {
    return `${((priceMinor || 0) / 100).toFixed(2)} ${currency || 'XOF'}`;
  }
}

const CATEGORIES = [
  { id: "1", icon: "💻" },
  { id: "2", icon: "🍽️" },
  { id: "3", icon: "💄" },
  { id: "4", icon: "🏥" },
  { id: "5", icon: "📚" },
  { id: "6", icon: "💰" },
  { id: "7", icon: "🏠" },
  { id: "8", icon: "🚗" },
  { id: "9", icon: "🏨" },
  { id: "10", icon: "🎭" },
  { id: "11", icon: "⚽" },
  { id: "12", icon: "🏭" },
  { id: "13", icon: "🌾" },
  { id: "14", icon: "🔨" },
  { id: "15", icon: "🛍️" },
  { id: "16", icon: "⚖️" },
  { id: "17", icon: "💼" },
  { id: "18", icon: "📢" },
  { id: "19", icon: "📦" },
  { id: "20", icon: "⚡" },
  { id: "21", icon: "📡" },
  { id: "22", icon: "📰" },
  { id: "23", icon: "👥" },
  { id: "24", icon: "♻️" },
  { id: "25", icon: "🎨" },
  { id: "26", icon: "🐾" },
  { id: "27", icon: "🚙" },
  { id: "28", icon: "📷" },
  { id: "29", icon: "✈️" },
  { id: "30", icon: "🎉" },
  { id: "31", icon: "🛡️" },
  { id: "32", icon: "🔧" },
  { id: "33", icon: "⚙️" },
  { id: "34", icon: "🧹" },
  { id: "35", icon: "🌿" },
  { id: "36", icon: "🖨️" },
  { id: "37", icon: "💾" },
  { id: "38", icon: "🎯" },
  { id: "39", icon: "🌐" },
  { id: "40", icon: "📝" },
];

const normalizeCompanyCategories = (company) => {
  const fromArray = Array.isArray(company?.categoryIds)
    ? company.categoryIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];
  const fallback = String(company?.categoryId || "").trim();
  const merged = [...new Set([...(fallback ? [fallback] : []), ...fromArray])];
  return merged;
};

const getCompanySetupState = (company) => {
  const carouselCount = Array.isArray(company?.carouselImages) ? company.carouselImages.length : 0;
  const servicesCount = Array.isArray(company?.services) ? company.services.length : 0;
  const hasContactInfo = Boolean(
    String(company?.phone || '').trim() ||
    String(company?.email || '').trim() ||
    String(company?.website || '').trim()
  );

  const requiredSteps = [
    {
      key: 'carousel',
      icon: '🖼️',
      current: carouselCount,
      target: 1,
      complete: carouselCount >= 1,
    },
    {
      key: 'services',
      icon: '🛠️',
      current: servicesCount,
      target: 2,
      complete: servicesCount >= 2,
    },
  ];

  const recommendedSteps = [
    {
      key: 'contact',
      icon: '📞',
      complete: hasContactInfo,
    },
  ];

  const completedRequiredCount = requiredSteps.filter((step) => step.complete).length;
  const totalRequiredCount = requiredSteps.length;
  const progress = totalRequiredCount ? completedRequiredCount / totalRequiredCount : 0;
  const isReadyToValidate = completedRequiredCount === totalRequiredCount;
  const isValidated = Boolean(company?.profileValidatedAt) && isReadyToValidate;

  return {
    carouselCount,
    servicesCount,
    hasContactInfo,
    requiredSteps,
    recommendedSteps,
    completedRequiredCount,
    totalRequiredCount,
    progress,
    isReadyToValidate,
    isValidated,
    status: isValidated ? 'validated' : isReadyToValidate ? 'ready' : 'draft',
  };
};

const getOwnerCompanyStatus = (company) => {
  const carouselCount = Array.isArray(company?.carouselImages) ? company.carouselImages.length : 0;
  const servicesCount = Array.isArray(company?.services) ? company.services.length : 0;
  const meetsRequiredContent = carouselCount >= 1 && servicesCount >= 2;
  const hasValidatedMarker = Boolean(company?.profileValidatedAt) || company?.setupStatus === 'ready';
  return meetsRequiredContent && hasValidatedMarker ? 'validated' : 'draft';
};

const isCompanyPubliclyVisible = (company) => {
  if (!company || typeof company !== 'object') return false;

  const carouselCount = Array.isArray(company?.carouselImages) ? company.carouselImages.length : 0;
  const servicesCount = Array.isArray(company?.services) ? company.services.length : 0;
  const meetsRequiredContent = carouselCount >= 1 && servicesCount >= 2;

  if (!meetsRequiredContent) return false;

  const hasExplicitSetupState =
    typeof company?.setupStatus !== 'undefined' ||
    typeof company?.profileValidatedAt !== 'undefined';

  if (!hasExplicitSetupState) return true;

  return Boolean(company?.profileValidatedAt) || company?.setupStatus === 'ready';
};

// ─── persistence helpers ──────────────────────────────────────────────────────
const storageKey = (id, userId) => `company_cache_${id}_${userId || "anon"}`;

const saveLocal = async (id, userId, data) => {
  try {
    const key = storageKey(id, userId);
    await AsyncStorage.setItem(key, JSON.stringify(data));
  } catch (_) {}
};

const loadLocal = async (id, userId) => {
  try {
    const key = storageKey(id, userId);
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
};

const mergePersistedSetupState = (remoteCompany, cachedCompany) => {
  if (!remoteCompany) return remoteCompany;
  if (!cachedCompany) return remoteCompany;

  const remoteHasSetupState =
    typeof remoteCompany.setupStatus !== 'undefined' ||
    typeof remoteCompany.profileValidatedAt !== 'undefined';

  if (remoteHasSetupState) {
    return remoteCompany;
  }

  return {
    ...remoteCompany,
    ...(cachedCompany.setupStatus ? { setupStatus: cachedCompany.setupStatus } : {}),
    ...(cachedCompany.profileValidatedAt ? { profileValidatedAt: cachedCompany.profileValidatedAt } : {}),
  };
};

const isSetupPatchUnsupported = (error) =>
  error?.response?.status === 400 && error?.response?.data?.code === 'NO_MUTABLE_FIELDS';

const getApiErrorMessage = (error, fallback) => {
  const serverMessage = String(
    error?.response?.data?.error || error?.response?.data?.message || ''
  ).trim();
  return serverMessage || fallback;
};

// ─── API ───────────────────────────────────────────────────────────────────
const patchCompany = (id, body) =>
  api.patch(`/companies/${id}`, body).then((r) => r.data);

const createService = (cId, body) =>
  api.post(`/companies/${cId}/services`, body).then((r) => r.data);

const patchService = (cId, sId, body) =>
  api.patch(`/companies/${cId}/services/${sId}`, body).then((r) => r.data);

const removeService = (cId, sId) =>
  api.delete(`/companies/${cId}/services/${sId}`);

/**
 * Upload une image locale (file://) vers POST /companies/:id/upload-image
 * Le serveur reçoit un multipart/form-data et renvoie { url: "/uploads/xxx.jpg" }
 */
const uploadImage = async (companyId, localUri) => {
  const filename = localUri.split("/").pop() || "photo.jpg";
  const ext = (filename.split(".").pop() || "jpg").toLowerCase();
  const mime =
    ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";

  const form = new FormData();
  form.append("image", {
    uri: localUri,
    name: filename,
    type: mime,
    size: null,
  });

  console.log('UPLOAD DEBUG [CompanyDetail]: auth.currentUser?', !!auth.currentUser);
  let token = null;
  try {
    if (auth.currentUser) {
      token = await auth.currentUser.getIdToken();
    }
  } catch (e) {
    console.warn('UPLOAD DEBUG [CompanyDetail]: token error', e.message);
  }
  console.log('UPLOAD DEBUG [CompanyDetail]: token?', !!token);

  const headers = {
    'Content-Type': 'multipart/form-data',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const res = await api.post(`/companies/${companyId}/upload-image`, form, { headers });
  return res.data.url; // ex: "/uploads/abc.jpg"
};

const uploadMedia = async (companyId, localUri, { mediaKind = 'image' } = {}) => {
  const filename = localUri.split('/').pop() || (mediaKind === 'video' ? 'video.mp4' : 'photo.jpg');
  const ext = (filename.split('.').pop() || '').toLowerCase();

  let mime = mediaKind === 'video' ? 'video/mp4' : 'image/jpeg';
  if (mediaKind === 'image') {
    if (ext === 'png') mime = 'image/png';
    if (ext === 'webp') mime = 'image/webp';
  } else {
    if (ext === 'mov') mime = 'video/quicktime';
    if (ext === 'm4v') mime = 'video/x-m4v';
    if (ext === 'webm') mime = 'video/webm';
  }

  const form = new FormData();
  form.append('media', {
    uri: localUri,
    name: filename,
    type: mime,
    size: null,
  });

  let token = null;
  try {
    if (auth.currentUser) {
      token = await auth.currentUser.getIdToken();
    }
  } catch (e) {
    console.warn('UPLOAD MEDIA [CompanyDetail]: token error', e.message);
  }

  const headers = {
    'Content-Type': 'multipart/form-data',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const res = await api.post(`/companies/${companyId}/upload-media`, form, { headers });
  return res?.data?.url || '';
};

// ─── image picker ─────────────────────────────────────────────────────────────
const MAX_SERVICE_IMAGES = 10;

const pickImage = async (tr) => {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status === "denied") {
    Alert.alert(
      tr('permissionRequired', 'Permission requise'),
      tr('openPhotosSettings', 'Go to Settings -> [App] -> Photos and allow access.'),
    );
    return null;
  }
  if (status !== "granted") return null;

  try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
      exif: false,
    });
    if (result.canceled || !result.assets?.length) return null;
    return result.assets[0].uri;
  } catch (err) {
    console.warn("ImagePicker error:", err);
    Alert.alert(tr('error', 'Erreur'), tr('openGalleryFailed', "Impossible d'ouvrir la galerie."));
    return null;
  }
};

const pickVideo = async (tr) => {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status === "denied") {
    Alert.alert(
      tr('permissionRequired', 'Permission requise'),
      tr('openPhotosSettings', 'Go to Settings -> [App] -> Photos and allow access.'),
    );
    return null;
  }
  if (status !== "granted") return null;

  try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      allowsEditing: false,
      quality: 0.8,
      exif: false,
    });
    if (result.canceled || !result.assets?.length) return null;
    return result.assets[0].uri;
  } catch (err) {
    console.warn("VideoPicker error:", err);
    Alert.alert(tr('error', 'Erreur'), tr('openVideoGalleryFailed', "Impossible d'ouvrir la galerie video."));
    return null;
  }
};

// ─── helper URL ───────────────────────────────────────────────────────────────
const imgUrl = (src) => {
  return resolveAvatarUri(src, API_URL) || null;
};

const normalizeVideoValue = (value = "") => String(value || "").trim();

const SERVICE_MODAL_UI = {
  en: {
    changeImage: 'Change image',
    videoSelected: 'Selected video',
    changeLabel: 'Change',
    removeLabel: 'Remove',
  },
  fr: {
    changeImage: "Changer l'image",
    videoSelected: 'Video selectionnee',
    changeLabel: 'Changer',
    removeLabel: 'Retirer',
  },
  es: {
    changeImage: 'Cambiar imagen',
    videoSelected: 'Video seleccionado',
    changeLabel: 'Cambiar',
    removeLabel: 'Quitar',
  },
  pt: {
    changeImage: 'Alterar imagem',
    videoSelected: 'Video selecionado',
    changeLabel: 'Alterar',
    removeLabel: 'Remover',
  },
  zh: {
    changeImage: '更换图片',
    videoSelected: '已选视频',
    changeLabel: '更换',
    removeLabel: '移除',
  },
  hi: {
    changeImage: 'छवि बदलें',
    videoSelected: 'चयनित वीडियो',
    changeLabel: 'बदलें',
    removeLabel: 'हटाएँ',
  },
  ar: {
    changeImage: 'تغيير الصورة',
    videoSelected: 'الفيديو المحدد',
    changeLabel: 'تغيير',
    removeLabel: 'إزالة',
  },
  bn: {
    changeImage: 'ছবি পরিবর্তন করুন',
    videoSelected: 'নির্বাচিত ভিডিও',
    changeLabel: 'পরিবর্তন',
    removeLabel: 'সরান',
  },
  ru: {
    changeImage: 'Изменить изображение',
    videoSelected: 'Выбранное видео',
    changeLabel: 'Изменить',
    removeLabel: 'Удалить',
  },
  ja: {
    changeImage: '画像を変更',
    videoSelected: '選択済みの動画',
    changeLabel: '変更',
    removeLabel: '削除',
  },
  de: {
    changeImage: 'Bild ändern',
    videoSelected: 'Ausgewähltes Video',
    changeLabel: 'Ändern',
    removeLabel: 'Entfernen',
  },
  id: {
    changeImage: 'Ubah gambar',
    videoSelected: 'Video terpilih',
    changeLabel: 'Ubah',
    removeLabel: 'Hapus',
  },
  ur: {
    changeImage: 'تصویر تبدیل کریں',
    videoSelected: 'منتخب ویڈیو',
    changeLabel: 'تبدیل کریں',
    removeLabel: 'ہٹائیں',
  },
};

// ─── calculate distance ───────────────────────────────────────────────────────
const calculateDistance = (userLat, userLon, companyLat, companyLon) => {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(companyLat - userLat);
  const dLon = toRad(companyLon - userLon);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(userLat)) *
      Math.cos(toRad(companyLat)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return (R * c).toFixed(1);
};

const getYouTubeEmbedUrl = (rawUrl = "") => {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./, "");

    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id ? `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${id}` : "";
    }

    if (host.includes("youtube.com")) {
      const fromQuery = url.searchParams.get("v");
      if (fromQuery) {
        return `https://www.youtube.com/embed/${fromQuery}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${fromQuery}`;
      }

      const parts = url.pathname.split("/").filter(Boolean);
      const shortsIndex = parts.indexOf("shorts");
      if (shortsIndex >= 0 && parts[shortsIndex + 1]) {
        const id = parts[shortsIndex + 1];
        return `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${id}`;
      }
    }
  } catch (_) {
    return "";
  }

  return "";
};

const getVimeoEmbedUrl = (rawUrl = "") => {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./, "");
    if (!host.includes("vimeo.com")) return "";

    const id = url.pathname.split("/").filter(Boolean).find((part) => /^\d+$/.test(part));
    return id ? `https://player.vimeo.com/video/${id}?autoplay=1&muted=1&loop=1&autopause=0` : "";
  } catch (_) {
    return "";
  }
};

const isDirectVideoUrl = (url = "") => {
  const lower = String(url || "").toLowerCase();
  return (
    lower.includes(".mp4") ||
    lower.includes(".mov") ||
    lower.includes(".m4v") ||
    lower.includes(".webm") ||
    lower.includes(".m3u8")
  );
};

const isVideoMedia = (value = "") => {
  const media = String(value || "").trim();
  if (!media) return false;
  if (isLocalAssetUri(media)) return true;
  return !!getYouTubeEmbedUrl(media) || !!getVimeoEmbedUrl(media) || isDirectVideoUrl(media);
};

const buildCarouselMediaSource = (rawValue = "") => {
  const media = resolveAvatarUri(rawValue, API_URL) || "";
  const youtube = getYouTubeEmbedUrl(media);
  const vimeo = getVimeoEmbedUrl(media);

  if (youtube || vimeo) {
    return {
      uri: youtube || vimeo,
    };
  }

  return {
    html: `
      <html>
        <body style="margin:0;background:#000;overflow:hidden;">
          <video autoplay muted loop playsinline style="width:100%;height:100%;object-fit:cover;" src="${media}"></video>
        </body>
      </html>
    `,
  };
};

// ─── main component ───────────────────────────────────────────────────────────
export default function CompanyDetailScreen({ route, navigation }) {
  const { user, isGuest } = useUser();
  const { t, language, activeLanguage } = useLanguage();
  const { colors: themeColors, isDark } = useTheme();
  const profilePalette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const profileAccent = isDark ? '#D8A8F5' : GOON_DESIGN_TOKENS.color.brandPressed;
  const profileSuccess = isDark ? '#70D6A4' : GOON_DESIGN_TOKENS.color.success;
  const profileWarning = isDark ? '#F2BE6E' : GOON_DESIGN_TOKENS.color.warning;
  const profileStyles = useMemo(() => {
    const palette = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
    const accentText = isDark ? '#D8A8F5' : GOON_DESIGN_TOKENS.color.brandPressed;
    const successText = isDark ? '#70D6A4' : GOON_DESIGN_TOKENS.color.success;
    const warningText = isDark ? '#F2BE6E' : GOON_DESIGN_TOKENS.color.warning;
    return {
      ...styles,
      profileEditorSheet: [styles.profileEditorSheet, { backgroundColor: palette.surface }],
      profileEditorHandle: [styles.profileEditorHandle, { backgroundColor: palette.border }],
      profileEditorHeader: [styles.profileEditorHeader, { borderBottomColor: palette.border }],
      profileEditorEyebrow: [styles.profileEditorEyebrow, { color: accentText }],
      profileEditorTitle: [styles.profileEditorTitle, { color: palette.text }],
      profileEditorClose: [styles.profileEditorClose, { backgroundColor: palette.surfaceRaised }],
      profileSectionTitle: [styles.profileSectionTitle, { color: palette.text }],
      profileFieldLabel: [styles.profileFieldLabel, { color: palette.textMuted }],
      profileInput: [styles.profileInput, { color: palette.text, backgroundColor: palette.background, borderColor: palette.border }],
      profileContactCard: [styles.profileContactCard, { backgroundColor: palette.surface, borderColor: palette.border }],
      profileContactRow: [styles.profileContactRow, { backgroundColor: palette.background, borderColor: palette.border }],
      profileContactIcon: [styles.profileContactIcon, { backgroundColor: palette.surfaceRaised }],
      profileContactLabel: [styles.profileContactLabel, { color: palette.textMuted }],
      profileContactInput: [styles.profileContactInput, { color: palette.text }],
      profileMediaItem: [styles.profileMediaItem, { borderColor: palette.border }],
      profileMediaPreview: [styles.profileMediaPreview, { backgroundColor: palette.surfaceRaised }],
      profileMediaLabel: [styles.profileMediaLabel, { color: palette.text }],
      profileMediaAction: [styles.profileMediaAction, { color: palette.textMuted }],
      profileLocateText: [styles.profileLocateText, { color: accentText }],
      profileLocationStatus: [styles.profileLocationStatus, { backgroundColor: isDark ? '#352719' : '#FFF4E4' }],
      profileLocationStatusText: [styles.profileLocationStatusText, { color: warningText }],
      profileLocationSuccess: [styles.profileLocationSuccess, { backgroundColor: isDark ? '#183427' : '#E8F5ED' }],
      profileLocationSuccessText: [styles.profileLocationSuccessText, { color: successText }],
      profileEditorFooter: [styles.profileEditorFooter, { backgroundColor: palette.surface, borderTopColor: palette.border }],
    };
  }, [isDark]);
  const serviceModalUi = SERVICE_MODAL_UI[language] || SERVICE_MODAL_UI.en;
  const tr = useCallback((key, fallback) => t(key, fallback), [t]);
  const companyId = route?.params?.companyId;
  const currentUserId = route?.params?.currentUserId ?? user?._id;
  const onboardingFlow = route?.params?.onboardingFlow === true;

  const [company, setCompany] = useState(null);
  const [serviceViewCounts, setServiceViewCounts] = useState(null);
  const [menuProducts, setMenuProducts] = useState([]);
  const [retailProducts, setRetailProducts] = useState([]);
  const [retailProductsLoading, setRetailProductsLoading] = useState(false);
  const [retailProductsError, setRetailProductsError] = useState('');
  const [menuCanCreate, setMenuCanCreate] = useState(false);
  const [menuProductsLoading, setMenuProductsLoading] = useState(false);
  const [menuProductsError, setMenuProductsError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [activeTab, setActiveTab] = useState("services");
  const [uploading, setUploading] = useState(false);
  const [galleryViewerVisible, setGalleryViewerVisible] = useState(false);
  const [galleryViewerIndex, setGalleryViewerIndex] = useState(0);
  const [carouselVideoLinkModalVisible, setCarouselVideoLinkModalVisible] = useState(false);
  const [carouselVideoLinkInput, setCarouselVideoLinkInput] = useState("");
  const [sectorModalVisible, setSectorModalVisible] = useState(false);
  const [designModalVisible, setDesignModalVisible] = useState(false);
  const [savingDesignPreset, setSavingDesignPreset] = useState(false);
  const [selectedDesignPresetId, setSelectedDesignPresetId] = useState('signature');
  const [selectedBusinessExperience, setSelectedBusinessExperience] = useState(null);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState([]);
  const [savingCategories, setSavingCategories] = useState(false);
  const [distance, setDistance] = useState(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);

  useEffect(() => {
    const requestedTab = route?.params?.initialTab;
    if (requestedTab === 'services' || requestedTab === 'gallery') setActiveTab(requestedTab);
  }, [route?.params?.initialTab]);

  const [editInfoModalVisible, setEditInfoModalVisible] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editLogo, setEditLogo] = useState("");
  const [editBackgroundImage, setEditBackgroundImage] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editLocationDetails, setEditLocationDetails] = useState({ neighborhood: '', city: '', state: '', country: '' });
  const [editServiceArea, setEditServiceArea] = useState({ visibilityType: 'local', radiusKm: null, cities: [] });
  const [editCoordinates, setEditCoordinates] = useState(null);
  const [locatingEditAddress, setLocatingEditAddress] = useState(false);
  const [editOpeningHours, setEditOpeningHours] = useState("");
  const [editWebsite, setEditWebsite] = useState("");
  const [editingSaving, setEditingSaving] = useState(false);
  const [contactErrors, setContactErrors] = useState({});

  const [modalVisible, setModalVisible] = useState(false);
  const [editMode, setEditMode] = useState("add");
  const [selectedService, setSelectedService] = useState(null);
  const [svcName, setSvcName] = useState("");
  const [svcPrice, setSvcPrice] = useState("");
  const [svcCategoryId, setSvcCategoryId] = useState(DEFAULT_BEAUTY_SERVICE_CATEGORIES[0].id);
  const [svcImages, setSvcImages] = useState([]);
  const [svcImageSource, setSvcImageSource] = useState('');
  const [svcVideo, setSvcVideo] = useState("");
  const [svcDescription, setSvcDescription] = useState("");
  const [svcBrand, setSvcBrand] = useState('');
  const [svcVehicleType, setSvcVehicleType] = useState('');
  const [svcTransmission, setSvcTransmission] = useState('');
  const [svcFuelType, setSvcFuelType] = useState('');
  const [svcSeats, setSvcSeats] = useState('');
  const [svcLuggage, setSvcLuggage] = useState('');
  const [svcPriceUnit, setSvcPriceUnit] = useState('day');
  const [svcTrunkCapacity, setSvcTrunkCapacity] = useState('');
  const [svcEngine, setSvcEngine] = useState('');
  const [svcFuelEconomy, setSvcFuelEconomy] = useState('');
  const [svcFeatures, setSvcFeatures] = useState('');
  const [saving, setSaving] = useState(false);
  const [validatingProfile, setValidatingProfile] = useState(false);

  const priceRef = useRef(null);
  const descriptionRef = useRef(null);
  const flatListRef = useRef(null);
  const galleryViewerRef = useRef(null);
  const profileEditorScrollRef = useRef(null);
  const scrollX = useRef(new Animated.Value(0)).current;

  const carouselImages = company?.carouselImages || [];
  const galleryImages = company?.galleryImages || [];
  const services = useMemo(() => (company?.services || []).map((service) => {
    const id = String(service?._id || '');
    return serviceViewCounts && Object.prototype.hasOwnProperty.call(serviceViewCounts, id) ? { ...service, viewCount: serviceViewCounts[id] } : service;
  }), [company?.services, serviceViewCounts]);
  const legacyBeautyServiceCategories = Array.isArray(company?.beautyServiceCategories) ? company.beautyServiceCategories : [];
  const localizedCategories = useBusinessTypes(CATEGORIES, activeLanguage);
  const selectedCategoryLabels = selectedCategoryIds
    .map((id) => localizedCategories.find((category) => category.id === id)?.label)
    .filter(Boolean);
  const primaryCategoryId = normalizeCompanyCategories(company)[0] || '';
  const isRestaurantBusiness = normalizeCompanyCategories(company).includes('2');
  const isVehicleRentalBusiness = normalizeCompanyCategories(company).includes('8');
  const isTechnologyBusiness = normalizeCompanyCategories(company).includes('1');
  const isBeautyBusiness = String(company?.businessTypeId || primaryCategoryId) === '3';
  const inferredServiceCategories = [...new Map(services.map((service) => {
    const label = String(service?.category || service?.categoryLabel || '').trim();
    const id = String(service?.categoryId || label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).trim();
    return id && label ? [id, { id, fr: label, en: label }] : null;
  }).filter(Boolean))].map(([id, category]) => category);
  const serviceCategories = Array.isArray(company?.serviceCategories) && company.serviceCategories.length
    ? company.serviceCategories
    : legacyBeautyServiceCategories.length
      ? legacyBeautyServiceCategories
      : isBeautyBusiness ? DEFAULT_BEAUTY_SERVICE_CATEGORIES : inferredServiceCategories;
  const isHealthBusiness = normalizeCompanyCategories(company).includes('4');
  const productCatalogCategoryId = getProductCatalogCategoryId(normalizeCompanyCategories(company));
  const isProductCatalogBusiness = !!productCatalogCategoryId;
  const primaryWorkspaceTab = isRestaurantBusiness ? 'menu' : 'services';
  const primaryWorkspaceLabel = isRestaurantBusiness
    ? tr('restaurantMenu', 'Menu')
    : isProductCatalogBusiness
      ? tr('productsTitle', activeLanguage === 'fr' ? 'Produits' : 'Products')
      : tr('services', activeLanguage === 'fr' ? 'Services' : 'Services');
  const useBeautyStyleExperience = !isRestaurantBusiness && !isProductCatalogBusiness;
  const serviceRequestCategoryId = getServiceRequestCategoryId(normalizeCompanyCategories(company));
  const isServiceRequestBusiness = !isRestaurantBusiness && !isTechnologyBusiness && !isBeautyBusiness && !isHealthBusiness && !!serviceRequestCategoryId;
  const categoryVisual = getCompanyCategoryVisual(
    primaryCategoryId,
    localizedCategories,
    tr('sectorsLabel', 'Business'),
    company?.designPresetId,
    company?.businessExperience?.layoutId,
  );
  const serviceCategoryVisual = getCompanyCategoryVisual(
    isTechnologyBusiness ? '1' : isBeautyBusiness ? '3' : isHealthBusiness ? '4' : isProductCatalogBusiness ? productCatalogCategoryId : isServiceRequestBusiness ? serviceRequestCategoryId : primaryCategoryId,
    localizedCategories,
    tr('sectorsLabel', 'Business'),
    company?.designPresetId,
  );
  useEffect(() => {
    setActiveTab((currentTab) => (
      isRestaurantBusiness ? 'menu' : currentTab === 'menu' ? 'services' : currentTab
    ));
  }, [isRestaurantBusiness]);

  useEffect(() => {
    let isCurrent = true;
    if (!companyId || !isRestaurantBusiness) {
      setMenuProducts([]);
      setMenuCanCreate(false);
      setMenuProductsError('');
      setMenuProductsLoading(false);
      return () => { isCurrent = false; };
    }

    setMenuProductsLoading(true);
    getProducts(companyId, { page: 1, limit: 100, status: 'active' })
      .then((result) => {
        if (isCurrent) {
          setMenuProducts(result?.data || []);
          setMenuCanCreate(Boolean(result?.capabilities?.canCreate));
        }
      })
      .catch((error) => {
        if (isCurrent) {
          setMenuProducts([]);
          setMenuProductsError(error?.response?.data?.error || tr('menuLoadError', 'Unable to load the restaurant menu.'));
        }
      })
      .finally(() => {
        if (isCurrent) setMenuProductsLoading(false);
      });
    return () => { isCurrent = false; };
  }, [companyId, isRestaurantBusiness, tr]);

  useEffect(() => {
    let isCurrent = true;
    if (!companyId || !isProductCatalogBusiness) {
      setRetailProducts([]);
      setRetailProductsError('');
      setRetailProductsLoading(false);
      return () => { isCurrent = false; };
    }
    setRetailProductsLoading(true);
    getProducts(companyId, { page: 1, limit: 100, status: 'active' })
      .then((result) => { if (isCurrent) setRetailProducts(result?.data || []); })
      .catch((loadError) => {
        if (isCurrent) {
          setRetailProducts([]);
          setRetailProductsError(loadError?.response?.data?.error || tr('menuLoadError', 'Unable to load products.'));
        }
      })
      .finally(() => { if (isCurrent) setRetailProductsLoading(false); });
    return () => { isCurrent = false; };
  }, [companyId, isProductCatalogBusiness, tr]);

  const featuredDish = menuProducts.find((product) => product.isFeatured && product.isAvailable !== false);
  const ownerId =
    typeof company?.ownerId === "object"
      ? company?.ownerId?._id
      : company?.ownerId;
  const isOwner =
    company?.isOwner === true ||
    (!!company &&
      !!currentUserId &&
      String(ownerId || "") === String(currentUserId));
  const canEdit = isOwner;
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!companyId || !canEdit) {
      setServiceViewCounts(null);
      return () => { active = false; };
    }
    getServiceViewCounts(companyId).then((rows) => { if (active) setServiceViewCounts(Object.fromEntries(rows.map((row) => [String(row.id), row.viewCount]))); }).catch(() => { if (active) setServiceViewCounts(null); });
    return () => { active = false; };
  }, [companyId, canEdit]));
  const restaurantMenuImageSuggestions = getRestaurantMenuImageSuggestions(company?.starterMenuSuggestions, services);
  const draftFeaturedDish = canEdit && !menuProducts.length ? restaurantMenuImageSuggestions[0] : null;
  const featuredMenuImage = featuredDish?.imageUrl
    ? imgUrl(featuredDish.imageUrl)
    : draftFeaturedDish
      ? imgUrl(carouselImages[0] || company?.backgroundImage || draftFeaturedDish.imageUrl || '')
      : '';
  const setupState = useMemo(() => getCompanySetupState(company), [company]);
  const ownerCompanyStatus = useMemo(() => getOwnerCompanyStatus(company), [company]);
  const canViewCompany = useMemo(() => {
    if (!company) return false;
    return isOwner || isCompanyPubliclyVisible(company);
  }, [company, isOwner]);
  const shouldShowSetupGuide = canEdit && !setupState.isValidated;
  const shouldShowSetupSuccess = canEdit && onboardingFlow && setupState.isValidated;

  const ensureCanEdit = () => {
    if (canEdit) return true;
    Alert.alert(
      tr('accessDeniedTitle', 'Acces refuse'),
      tr('onlyOwnCompanyEdit', 'Vous ne pouvez modifier que vos entreprises.')
    );
    return false;
  };
  const appreciationSummary = company?.appreciationSummary || {};
  const appreciationLikes = Number(appreciationSummary.likes || 0);
  const appreciationTotal = Number(appreciationSummary.total || 0);
  const appreciationAvg =
    typeof appreciationSummary.averageRating === "number"
      ? appreciationSummary.averageRating
      : null;

  // ── load ──────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!carouselImages.length) 
      
      return;

    const interval = setInterval(() => {
      setCarouselIndex((prev) => {
        const next = (prev + 1) % carouselImages.length;
        try {
          flatListRef.current?.scrollToIndex({
            index: next,
            animated: true,
            viewPosition: 0.5,
          });
        } catch (error) {
          console.warn('scrollToIndex failed:', error);
        }
        return next;
      });
    }, 6000);

    return () => clearInterval(interval);
  }, [carouselImages.length]);

  useEffect(() => {
    if (!companyId || String(companyId) === "undefined" || String(companyId) === "null") {
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoadFailed(false);
    setLoading(true);

    (async () => {
      let cachedData = null;

      cachedData = await loadLocal(companyId, currentUserId);
      if (cachedData && cachedData._userId === currentUserId) {
        if (isMounted) {
          setCompany(cachedData);
          setLoading(false);
        }
      }

      try {
        const data = await getCompanyById(companyId);
        if (isMounted) {
          const mergedData = mergePersistedSetupState(data, cachedData);
          const dataWithUser = { ...mergedData, _userId: currentUserId };
          setCompany(dataWithUser);
          saveLocal(companyId, currentUserId, dataWithUser);
        }
      } catch (e) {
        // Keep the screen usable: show a message with Retry, no blocking alert.
        if (!cachedData && isMounted) {
          console.warn('load company failed:', e?.message || e);
          setLoadFailed(true);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [companyId, currentUserId, reloadKey]);

  // ── get user location and calculate distance ───────────────────────────────────
  useEffect(() => {
    if (!company?.latitude || !company?.longitude) return;

    let isMounted = true;

    (async () => {
      try {
        setLocationLoading(true);
        const { status } = await Location.requestForegroundPermissionsAsync();
        
        if (status === "granted") {
          const userLocation = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          
          if (isMounted && userLocation?.coords) {
            const dist = calculateDistance(
              userLocation.coords.latitude,
              userLocation.coords.longitude,
              company.latitude,
              company.longitude
            );
            setDistance(parseFloat(dist));
          }
        }
      } catch (err) {
        console.log("Location error:", err);
      } finally {
        if (isMounted) setLocationLoading(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [company?.latitude, company?.longitude]);

  useEffect(() => {
    if (!company) return;
    setSelectedCategoryIds(normalizeCompanyCategories(company));
  }, [company]);

  useEffect(() => {
    if (!company) return;
    setSelectedDesignPresetId(
      company.designPresetId || recommendBusinessDesignPresetId(normalizeCompanyCategories(company)[0])
    );
  }, [company?._id, company?.designPresetId, company?.categoryId, company?.categoryIds?.join(',')]);

  // ── optimistic update ─────────────────────────────────────────────────────────
  const applyUpdate = useCallback(
    (updater) => {
      setCompany((prev) => {
        const next = updater(prev);
        saveLocal(companyId, currentUserId, next);
        return next;
      });
    },
    [companyId, currentUserId],
  );

  const saveServiceCategories = async (categories) => {
    if (!ensureCanEdit()) return false;
    const previousCategories = {
      serviceCategories: company?.serviceCategories,
      beautyServiceCategories: company?.beautyServiceCategories,
    };
    const normalizedCategories = categories.map((category) => ({
      id: String(category.id || '').trim(),
      fr: String(category.fr || '').trim(),
      en: String(category.en || '').trim(),
    })).filter((category) => category.id && category.fr && category.en);
    const categoryPayload = {
      serviceCategories: normalizedCategories,
      ...(isBeautyBusiness ? { beautyServiceCategories: normalizedCategories } : {}),
    };
    applyUpdate((previous) => ({ ...previous, ...categoryPayload }));
    try {
      await patchCompany(companyId, categoryPayload);
      return true;
    } catch (error) {
      applyUpdate((previous) => ({ ...previous, ...previousCategories }));
      Alert.alert(tr('error', 'Erreur'), getApiErrorMessage(error, activeLanguage === 'fr' ? 'Impossible d’enregistrer les catégories.' : 'Unable to save categories.'));
      return false;
    }
  };

  useEffect(() => {
    if (!company?.profileValidatedAt || setupState.isReadyToValidate) return;

    applyUpdate((prev) => {
      if (!prev?.profileValidatedAt) return prev;
      return {
        ...prev,
        profileValidatedAt: null,
        setupStatus: 'draft',
      };
    });

    patchCompany(companyId, {
      profileValidatedAt: null,
      setupStatus: 'draft',
    }).catch((error) => {
      if (isSetupPatchUnsupported(error)) {
        return;
      }
    });
  }, [company?.profileValidatedAt, companyId, setupState.isReadyToValidate, applyUpdate]);

  const [qrModalVisible, setQrModalVisible] = useState(false);

  const onShare = async () => {
    try {
      const downloadLines = [APP_DOWNLOAD_URLS.universal, APP_DOWNLOAD_URLS.ios, APP_DOWNLOAD_URLS.android].filter(Boolean);
      const baseMessage = `${tr('shareCompanyMessage', 'Decouvre cette entreprise sur notre app')} : ${company?.name} 🚀`;
      const message = downloadLines.length ? `${baseMessage}\n\n${downloadLines.join('\n')}` : baseMessage;

      await Share.share({
        message,
        title: company?.name,
      });
    } catch (_) {}
  };

  const handleBackPress = useCallback(() => {
    if (navigation?.canGoBack?.()) {
      navigation.goBack();
      return;
    }

    navigation.navigate('ProHome');
  }, [navigation]);

  const handleSetupStepPress = (stepKey) => {
    if (stepKey === 'carousel') {
      addCarouselMedia();
      return;
    }

    if (stepKey === 'services') {
      setActiveTab('services');
      openAdd();
      return;
    }

    if (stepKey === 'contact') {
      openEditInfoModal();
    }
  };

  const validateCompanyProfile = async () => {
    if (!ensureCanEdit()) return;

    if (!setupState.isReadyToValidate) {
      Alert.alert(
        tr('companySetupIncompleteTitle', 'Completion required'),
        tr('companySetupFooterHint', 'Complete required elements before validating the company.')
      );
      return;
    }

    const previousProfileValidatedAt = company?.profileValidatedAt || null;
    const normalizedCategoryIds = normalizeCompanyCategories(company);
    const primaryCategoryId = String(company?.categoryId || normalizedCategoryIds[0] || '').trim();

    const localCarouselImages = Array.isArray(company?.carouselImages)
      ? company.carouselImages.map((item) => String(item || '').trim()).filter(Boolean)
      : [];
    const localGalleryImages = Array.isArray(company?.galleryImages)
      ? company.galleryImages.map((item) => String(item || '').trim()).filter(Boolean)
      : [];

    let remoteCarouselImages = [];
    let remoteGalleryImages = [];
    try {
      const latestCompany = await getCompanyById(companyId);
      remoteCarouselImages = Array.isArray(latestCompany?.carouselImages)
        ? latestCompany.carouselImages.map((item) => String(item || '').trim()).filter(Boolean)
        : [];
      remoteGalleryImages = Array.isArray(latestCompany?.galleryImages)
        ? latestCompany.galleryImages.map((item) => String(item || '').trim()).filter(Boolean)
        : [];
    } catch (_) {
      // Best effort only: continue with local state if refresh fails.
    }

    const normalizedCarouselImages = localCarouselImages.length
      ? localCarouselImages
      : remoteCarouselImages;
    const normalizedGalleryImages = localGalleryImages.length
      ? localGalleryImages
      : remoteGalleryImages;
    const payload = {
      setupStatus: 'ready',
      profileValidatedAt: new Date().toISOString(),
      ...(primaryCategoryId ? { categoryId: primaryCategoryId } : {}),
      ...(normalizedCategoryIds.length ? { categoryIds: normalizedCategoryIds } : {}),
      ...(normalizedCarouselImages.length ? { carouselImages: normalizedCarouselImages } : {}),
      ...(normalizedGalleryImages.length ? { galleryImages: normalizedGalleryImages } : {}),
    };

    setValidatingProfile(true);
    applyUpdate((prev) => ({
      ...prev,
      ...payload,
    }));

    try {
      await patchCompany(companyId, payload);

      // Best effort refresh: the PATCH is the source of truth for save success.
      // Do not fail validation on transient GET errors right after the update.
      try {
        const refreshedCompany = await getCompanyById(companyId);
        if (refreshedCompany) {
          applyUpdate((prev) => ({
            ...prev,
            ...refreshedCompany,
          }));
        }
      } catch (refreshError) {
        console.warn('validateCompanyProfile refresh skipped:', refreshError?.message || refreshError);
      }
    } catch (error) {
      if (!isSetupPatchUnsupported(error)) {
        applyUpdate((prev) => ({
          ...prev,
          setupStatus: previousProfileValidatedAt ? 'ready' : 'draft',
          profileValidatedAt: previousProfileValidatedAt,
        }));
        Alert.alert(
          tr('error', 'Erreur'),
          tr('saveError', 'Impossible de valider la fiche entreprise pour le moment.')
        );
        return;
      }
    } finally {
      setValidatingProfile(false);
    }

    Alert.alert(
      tr('companyReadyTitle', 'Company ready'),
      tr('companyReadyBody', 'The company profile is now complete and ready to be presented professionally.'),
      [
        {
          text: tr('continueAction', 'Continuer'),
          onPress: () => {
            if (!onboardingFlow) return;
            navigation.reset({
              index: 0,
              routes: [{ name: 'ProHome' }],
            });
          },
        },
      ]
    );
  };

  const toggleSector = (id) => {
    setSelectedCategoryIds((prev) => (
      prev.includes(id)
        ? prev.filter((currentId) => currentId !== id)
        : [...prev, id]
    ));
  };

  const saveSectors = async () => {
    if (!selectedCategoryIds.length) {
      Alert.alert(tr('requiredFieldTitle', 'Champ requis'), tr('selectAtLeastOneSector', 'Selectionne au moins un secteur.'));
      return;
    }

    const normalized = [...new Set(selectedCategoryIds.map((id) => String(id).trim()).filter(Boolean))];
    const primaryCategoryId = normalized[0];
    const previousCategoryId = company?.categoryId;
    const previousCategoryIds = company?.categoryIds;

    setSavingCategories(true);
    applyUpdate((p) => ({
      ...p,
      categoryId: primaryCategoryId,
      categoryIds: normalized,
    }));

    try {
      await patchCompany(companyId, {
        categoryId: primaryCategoryId,
        categoryIds: normalized,
      });
      setSectorModalVisible(false);
    } catch (error) {
      applyUpdate((p) => ({
        ...p,
        categoryId: previousCategoryId,
        categoryIds: previousCategoryIds,
      }));
      Alert.alert(tr('error', 'Erreur'), tr('updateSectorError', 'Impossible de modifier les secteurs.'));
    } finally {
      setSavingCategories(false);
    }
  };

  const saveDesignPreset = async () => {
    if (!ensureCanEdit() || savingDesignPreset) return;
    const previousDesignPresetId = company?.designPresetId;
    const previousBusinessExperience = company?.businessExperience;
    const nextBusinessExperience = selectedBusinessExperience || createBusinessExperience(recommendBusinessLayout(primaryCategoryId), activeLanguage);
    setSavingDesignPreset(true);
    applyUpdate((previous) => ({
      ...previous,
      designPresetId: selectedDesignPresetId,
      businessExperience: nextBusinessExperience,
    }));
    try {
      await patchCompany(companyId, {
        designPresetId: selectedDesignPresetId,
        businessExperience: nextBusinessExperience,
      });
      setDesignModalVisible(false);
    } catch (error) {
      applyUpdate((previous) => ({
        ...previous,
        designPresetId: previousDesignPresetId,
        businessExperience: previousBusinessExperience,
      }));
      Alert.alert(
        tr('error', 'Error'),
        getApiErrorMessage(error, activeLanguage === 'fr' ? 'Impossible d’enregistrer ce style.' : 'Unable to save this style.'),
      );
    } finally {
      setSavingDesignPreset(false);
    }
  };

  // ─── EDIT INFO ────────────────────────────────────────────────────────────────
  const openEditInfoModal = () => {
    if (!ensureCanEdit()) return;
    setEditName(company?.name || "");
    setEditDescription(company?.description || "");
    setEditLogo(company?.logo || "");
    setEditBackgroundImage(company?.backgroundImage || "");
    setEditPhone(sanitizePhoneDigits(company?.phone || ""));
    setEditEmail(company?.email || "");
    setEditLocation(company?.location || "");
    setEditLocationDetails({
      neighborhood: company?.neighborhood || '',
      city: company?.city || '',
      state: company?.state || '',
      country: company?.country || '',
    });
    setEditServiceArea(company?.serviceArea || { visibilityType: 'local', radiusKm: null, cities: [] });
    setEditCoordinates(null);
    setEditOpeningHours(company?.openingHours || "");
    setEditWebsite(company?.website || "");
      setContactErrors({});
    setEditInfoModalVisible(true);
  };

  useEffect(() => {
    if (!route?.params?.editInfo || !company || !canEdit) return;
    openEditInfoModal();
    navigation.setParams({ editInfo: false });
  }, [route?.params?.editInfo, company?._id, canEdit]);

  const locateEditAddress = async () => {
    if (locatingEditAddress) return;
    setLocatingEditAddress(true);
    try {
      const result = await confirmCompanyAddress(editLocation, activeLanguage === 'fr');
      if (result) {
        setEditLocation(result.address);
        setEditCoordinates({ latitude: result.latitude, longitude: result.longitude });
        setEditLocationDetails({ neighborhood: result.neighborhood || '', city: result.city || '', state: result.state || '', country: result.country || '' });
      }
    } catch (error) {
      Alert.alert(tr('error', 'Error'), error.message);
    } finally {
      setLocatingEditAddress(false);
    }
  };

  const handleEditPhoneChange = (value) => {
    const digits = sanitizePhoneDigits(value);
    setEditPhone((current) => (current === digits ? current : digits));
    setContactErrors((current) => ({ ...current, phone: undefined }));
  };

  const saveInfoChanges = async () => {
    if (!ensureCanEdit()) return;
    if (!editName.trim()) {
      Alert.alert(tr('error', 'Error'), activeLanguage === 'fr' ? 'Le nom de l’entreprise est requis.' : 'Business name is required.');
      return;
    }
    const errors = getBusinessContactErrors({ phone: editPhone, email: editEmail }, company);
    setContactErrors(errors);
    if (Object.keys(errors).length) {
      requestAnimationFrame(() => profileEditorScrollRef.current?.scrollToEnd({ animated: true }));
      return;
    }
    setEditingSaving(true);
    const previousCompany = { ...company };
    try {
      let preparedAddress;
      try {
        preparedAddress = await prepareCompanyAddressForSave({
          address: editLocation,
          previousAddress: company?.location,
          existingCoordinates: company,
          confirmedCoordinates: editCoordinates,
          isFrench: activeLanguage === 'fr',
        });
      } catch (locationError) {
        const saveWithoutLocation = await new Promise((resolve) => {
          Alert.alert(
            activeLanguage === 'fr' ? 'Adresse non localisée' : 'Address not located',
            `${locationError.message}\n\n${activeLanguage === 'fr' ? 'Enregistrer sans position sur la carte ?' : 'Save without a map location?'}`,
            [
              { text: activeLanguage === 'fr' ? 'Annuler' : 'Cancel', style: 'cancel', onPress: () => resolve(false) },
              { text: activeLanguage === 'fr' ? 'Enregistrer sans position' : 'Save without location', onPress: () => resolve(true) },
            ],
            { cancelable: false },
          );
        });
        if (!saveWithoutLocation) return;
        preparedAddress = { address: editLocation.trim(), coordinates: null };
      }
      if (!preparedAddress) return;
      const locationDetailsToSave = preparedAddress.locationFields
        ? { ...editLocationDetails, ...preparedAddress.locationFields }
        : editLocationDetails;
      const logo = isLocalAssetUri(editLogo) ? await uploadImage(companyId, editLogo) : editLogo;
      const backgroundImage = isLocalAssetUri(editBackgroundImage) ? await uploadImage(companyId, editBackgroundImage) : editBackgroundImage;
      const updated = await patchCompany(companyId, {
        name: editName.trim(),
        description: editDescription.trim(),
        logo,
        backgroundImage,
        phone: editPhone.trim(),
        email: editEmail.trim(),
        location: preparedAddress.address,
        ...locationDetailsToSave,
        serviceArea: editServiceArea,
        openingHours: editOpeningHours.trim(),
        website: editWebsite.trim(),
        ...(preparedAddress.coordinates || {}),
      });
      applyUpdate((previous) => ({ ...previous, ...updated }));
      setEditInfoModalVisible(false);
      Alert.alert(tr('success', 'Succes'), tr('profileUpdated', 'Informations mises a jour.'));
    } catch (error) {
      applyUpdate(() => previousCompany);
      Alert.alert(tr('error', 'Erreur'), tr('saveError', 'Impossible de mettre a jour les informations.'));
    } finally {
      setEditingSaving(false);
    }
  };

  // ─── CAROUSEL SYNC ────────────────────────────────────────────────────────────────
  const syncCarousel = async (newImages) => {
    const previous = company?.carouselImages || [];
    applyUpdate((p) => ({ ...p, carouselImages: newImages }));
    try {
      await patchCompany(companyId, {
        carouselImages: newImages,
      });
    } catch (error) {
      applyUpdate((p) => ({ ...p, carouselImages: previous }));
      Alert.alert(
        tr('error', 'Erreur'),
        getApiErrorMessage(error, tr('galleryUpdateError', 'Impossible de mettre a jour les images.'))
      );
    }
  };

  // ─── ADD CAROUSEL ────────────────────────────────────────────────────────
  const addCarouselImage = async () => {
    if (!ensureCanEdit()) return;
    const localUri = await pickImage(tr);
    if (!localUri) return;

    const current = company.carouselImages || [];
    if (current.length >= 6)
       {
      Alert.alert(tr('limitReachedTitle', 'Limite atteinte'), tr('carouselLimitImages', 'Le carousel est limite a 6 images.'));
      return;
    }

    setUploading(true);
    try {
      const serverUrl = await uploadImage(companyId, localUri);
      const newImages = [...current, serverUrl];

      await syncCarousel(newImages);
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
        setCarouselIndex(newImages.length - 1);
      }, 200);
    } catch (err) {
      console.warn("Upload error:", err);
      Alert.alert(tr('error', 'Erreur'), tr('uploadDeviceImageError', "Impossible d'uploader l'image."));
    } finally {
      setUploading(false);
    }
  };

  const addCarouselVideoFromDevice = async () => {
    if (!ensureCanEdit()) return;
    const localUri = await pickVideo(tr);
    if (!localUri) return;

    const current = company.carouselImages || [];
    if (current.length >= 6) {
      Alert.alert(tr('limitReachedTitle', 'Limite atteinte'), tr('carouselLimitMedia', 'Le carousel est limite a 6 medias.'));
      return;
    }

    setUploading(true);
    try {
      const serverUrl = await uploadMedia(companyId, localUri, { mediaKind: 'video' });
      const newMedia = [...current, serverUrl];
      await syncCarousel(newMedia);
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
        setCarouselIndex(newMedia.length - 1);
      }, 200);
    } catch (err) {
      console.warn("Video upload error:", err);
      Alert.alert(tr('error', 'Erreur'), tr('videoUploadError', "Impossible d'uploader la video."));
    } finally {
      setUploading(false);
    }
  };

  const openCarouselVideoLinkModal = () => {
    if (!ensureCanEdit()) return;
    setCarouselVideoLinkInput("");
    setCarouselVideoLinkModalVisible(true);
  };

  const addCarouselVideoFromLink = async () => {
    if (!ensureCanEdit()) return;
    const current = company.carouselImages || [];
    if (current.length >= 6) {
      Alert.alert(tr('limitReachedTitle', 'Limite atteinte'), tr('carouselLimitMedia', 'Le carousel est limite a 6 medias.'));
      return;
    }

    const normalized = normalizeVideoValue(carouselVideoLinkInput);
    if (!normalized) {
      Alert.alert(tr('requiredFieldTitle', 'Lien requis'), tr('validVideoLinkRequired', 'Ajoute un lien video valide.'));
      return;
    }

    if (!normalized.startsWith("http://") && !normalized.startsWith("https://")) {
      Alert.alert(tr('requiredFieldTitle', 'Lien invalide'), tr('videoLinkMustStartHttp', 'Le lien doit commencer par http:// ou https://'));
      return;
    }

    if (!isVideoMedia(normalized)) {
      Alert.alert(tr('requiredFieldTitle', 'Lien video invalide'), tr('videoLinkInvalidFormat', 'Utilise un lien YouTube, Vimeo ou un lien direct vers un fichier video.'));
      return;
    }

    try {
      const newMedia = [...current, normalized];
      await syncCarousel(newMedia);
      setCarouselVideoLinkModalVisible(false);
      setCarouselVideoLinkInput("");
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
        setCarouselIndex(newMedia.length - 1);
      }, 200);
    } catch (err) {
      console.warn("Video link save error:", err);
      Alert.alert(tr('error', 'Erreur'), tr('addVideoLinkFailed', "Impossible d'ajouter le lien video."));
    }
  };

  const addCarouselMedia = () => {
    if (!ensureCanEdit()) return;
    Alert.alert(tr('addToCarousel', 'Ajouter au carousel'), tr('chooseMediaType', 'Choisis le type de media'), [
      { text: tr('photo', 'Photo'), onPress: addCarouselImage },
      { text: tr('videoFromGallery', 'Video (galerie)'), onPress: addCarouselVideoFromDevice },
      { text: tr('videoLink', 'Lien video'), onPress: openCarouselVideoLinkModal },
      { text: tr('cancelLabel', 'Annuler'), style: "cancel" },
    ]);
  };

  const replaceCarouselImage = async (idx) => {
    if (!ensureCanEdit()) return;
    const localUri = await pickImage(tr);
    if (!localUri) return;
    setUploading(true);
    try {
      const serverUrl = await uploadImage(companyId, localUri);
      const newImages = (company.carouselImages || []).map((img, i) =>
        i === idx ? serverUrl : img,
      );
      await syncCarousel(newImages);
    } catch (_) {
      Alert.alert(tr('error', 'Erreur'), tr('uploadDeviceImageError', "Impossible d'uploader l'image."));
    } finally {
      setUploading(false);
    }
  };

  const deleteCarouselImage = (idx) => {
    if (!ensureCanEdit()) return;
    Alert.alert(tr('delete', 'Supprimer'), tr('deleteImageConfirm', 'Supprimer cette image ?'), [
      { text: tr('cancelLabel', 'Annuler'), style: "cancel" },
      {
        text: tr('delete', 'Supprimer'),
        style: "destructive",
        onPress: () => {
          syncCarousel(
            (company.carouselImages || []).filter((_, i) => i !== idx),
          );
          setCarouselIndex(Math.max(0, idx - 1));
        },
      },
    ]);
  };

  const editCarouselImage = (idx) => {
    if (!ensureCanEdit()) return;
    Alert.alert(tr('photo', 'Image'), tr('chooseAction', 'Choisissez une action'), [
      { text: tr('replaceLabel', 'Remplacer'), onPress: () => replaceCarouselImage(idx) },
      {
        text: tr('delete', 'Supprimer'),
        style: "destructive",
        onPress: () => deleteCarouselImage(idx),
      },
      { text: tr('cancelLabel', 'Annuler'), style: "cancel" },
    ]);
  };

  // ─── GALLERY SYNC ────────────────────────────────────────────────────────
  const syncGallery = async (newImages) => {
    if (!ensureCanEdit()) return;
    const previous = company?.galleryImages || [];
    applyUpdate((p) => ({ ...p, galleryImages: newImages }));
    try {
      await patchCompany(companyId, { galleryImages: newImages });
    } catch (error) {
      applyUpdate((p) => ({ ...p, galleryImages: previous }));
      Alert.alert(tr('error', 'Erreur'), tr('galleryUpdateError', 'Impossible de mettre a jour la galerie.'));
      throw error;
    }
  };

  // ─── ADD GALLERY ─────────────────────────────────────────────────────────
  const addGalleryImage = async () => {
    if (!ensureCanEdit()) return;
    const uri = await pickImage(tr);
    if (!uri) return;

    setUploading(true);
    try {
      const url = await uploadImage(companyId, uri);
      const current = company?.galleryImages || [];
      await syncGallery([...current, url]);
    } catch (error) {
      const code = error?.response?.data?.code;
      if (code === 'MEDIA_PERSISTENCE_NOT_CONFIGURED') {
        Alert.alert(
          tr('error', 'Erreur'),
          tr(
            'uploadFailed',
            'Le stockage persistant des images n\'est pas configure. Contactez l\'administrateur pour activer Cloudinary.'
          )
        );
      } else {
        Alert.alert(tr('error', 'Erreur'), tr('uploadDeviceImageError', "Impossible d'uploader l'image."));
      }
    } finally {
      setUploading(false);
    }
  };

  // ─── DELETE GALLERY ───────────────────────────────────────────────────
  const deleteGallery = (i) => {
    if (!ensureCanEdit()) return;
    const newImages = (company?.galleryImages || []).filter(
      (_, idx) => idx !== i,
    );
    syncGallery(newImages);
  };

  // ─── REPLACE GALLERY ───────────────────────────────────────────────────
  const replaceGalleryImage = async (idx) => {
    if (!ensureCanEdit()) return;
    const uri = await pickImage(tr);
    if (!uri) return;

    setUploading(true);

    try {
      const url = await uploadImage(companyId, uri);
      const current = company?.galleryImages || [];
      const newGallery = current.map((img, i) => (i === idx ? url : img));
      await syncGallery(newGallery);
    } catch (e) {
      Alert.alert(tr('error', 'Erreur'), tr('replaceImageFailed', "Impossible de remplacer l'image"));
    } finally {
      setUploading(false);
    }
  };

  const editGalleryImage = (idx) => {
    if (!ensureCanEdit()) return;
    Alert.alert(tr('photo', 'Image'), tr('chooseAction', 'Choisissez une action'), [
      { text: tr('replaceLabel', 'Remplacer'), onPress: () => replaceGalleryImage(idx) },
      {
        text: tr('delete', 'Supprimer'),
        style: "destructive",
        onPress: () => deleteGallery(idx),
      },
      { text: tr('cancelLabel', 'Annuler'), style: "cancel" },
    ]);
  };

  const openGalleryViewer = (index) => {
    if (!galleryImages.length) return;
    const safeIndex = Math.max(0, Math.min(index, galleryImages.length - 1));
    setGalleryViewerIndex(safeIndex);
    setGalleryViewerVisible(true);
  };

  // ─── SERVICES ────────────────────────────────────────────────────────────────
  const openAdd = () => {
    if (!ensureCanEdit()) return;
    setEditMode("add");
    setSelectedService(null);
    setSvcName("");
    setSvcPrice("");
    setSvcCategoryId(serviceCategories[0]?.id || '');
    setSvcImages([]);
    setSvcImageSource('');
    setSvcVideo("");
    setSvcDescription("");
    setSvcBrand('');
    setSvcVehicleType('');
    setSvcTransmission('');
    setSvcFuelType('');
    setSvcSeats('');
    setSvcLuggage('');
    setSvcPriceUnit('day');
    setSvcTrunkCapacity('');
    setSvcEngine('');
    setSvcFuelEconomy('');
    setSvcFeatures('');
    setModalVisible(true);
  };

  const openEdit = (svc) => {
    if (!ensureCanEdit()) return;
    setEditMode("edit");
    setSelectedService(svc);
    setSvcName(svc.name);
    setSvcPrice(String(svc.price));
    setSvcCategoryId(svc.categoryId || serviceCategories.find((category) => category.fr === svc.category || category.en === svc.category)?.id || '');
    setSvcImages([...new Set([...(Array.isArray(svc.images) ? svc.images : []), svc.image].map((value) => String(value || '').trim()).filter(Boolean))].slice(0, MAX_SERVICE_IMAGES));
    setSvcImageSource(svc.imageSource || '');
    setSvcVideo(svc.video || "");
    setSvcDescription(svc.description || "");
    setSvcBrand(svc.brand || '');
    setSvcVehicleType(svc.vehicleType || '');
    setSvcTransmission(svc.transmission || '');
    setSvcFuelType(svc.fuelType || '');
    setSvcSeats(svc.seats == null ? '' : String(svc.seats));
    setSvcLuggage(svc.luggage == null ? '' : String(svc.luggage));
    setSvcPriceUnit(['day', 'week', 'month'].includes(svc.priceUnit) ? svc.priceUnit : 'day');
    setSvcTrunkCapacity(svc.trunkCapacity || '');
    setSvcEngine(svc.engine || '');
    setSvcFuelEconomy(svc.fuelEconomy || '');
    setSvcFeatures(Array.isArray(svc.features) ? svc.features.join(', ') : '');
    setModalVisible(true);
  };

  const pickServiceImages = async () => {
    if (!ensureCanEdit()) return;
    if (svcImages.length >= MAX_SERVICE_IMAGES) {
      Alert.alert(
        tr('limitReached', 'Limite atteinte'),
        activeLanguage === 'fr' ? `Vous pouvez ajouter ${MAX_SERVICE_IMAGES} images au maximum.` : `You can add ${MAX_SERVICE_IMAGES} images at most.`,
      );
      return;
    }
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status === 'denied') {
      Alert.alert(tr('permissionRequired', 'Permission requise'), tr('openPhotosSettings', 'Go to Settings -> [App] -> Photos and allow access.'));
      return;
    }
    if (status !== 'granted') return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_SERVICE_IMAGES - svcImages.length,
        quality: 0.8,
        exif: false,
      });
      if (result.canceled || !result.assets?.length) return;
      const uris = result.assets.map((asset) => asset.uri).filter(Boolean);
      setSvcImages((current) => [...new Set([...current, ...uris])].slice(0, MAX_SERVICE_IMAGES));
      setSvcImageSource('owner');
    } catch (err) {
      console.warn('ImagePicker error:', err);
      Alert.alert(tr('error', 'Erreur'), tr('openGalleryFailed', "Impossible d'ouvrir la galerie."));
    }
  };

  const removeServiceImage = (index) => {
    setSvcImages((current) => current.filter((_, position) => position !== index));
  };

  const makeServiceCover = (index) => {
    setSvcImages((current) => {
      if (index <= 0 || index >= current.length) return current;
      const next = [...current];
      const [picked] = next.splice(index, 1);
      return [picked, ...next];
    });
  };

  const pickServiceVideo = async () => {
    if (!ensureCanEdit()) return;
    const uri = await pickVideo(tr);
    if (uri) {
      setSvcVideo(uri);
    }
  };

  const saveService = async () => {
    if (!ensureCanEdit()) return;
    Keyboard.dismiss();
    if (!svcName.trim())
      return Alert.alert(tr('requiredFieldTitle', 'Champ requis'), tr('companyNameRequired', 'Le nom est obligatoire.'));

    const trimmedPrice = String(svcPrice || '').trim();
    const priceValue = trimmedPrice ? parseFloat(trimmedPrice) : 0;
    const selectedServiceCategory = serviceCategories.find((category) => category.id === svcCategoryId);
    const serviceCategoryLabel = selectedServiceCategory
      ? (activeLanguage === 'fr' ? selectedServiceCategory.fr || selectedServiceCategory.en : selectedServiceCategory.en || selectedServiceCategory.fr)
      : '';
    // Le prix est optionnel. S'il est fourni, il doit être un nombre positif.
    if (trimmedPrice && (Number.isNaN(priceValue) || priceValue < 0)) {
      return Alert.alert(tr('error', 'Erreur'), tr('servicePriceInvalid', 'Le prix doit etre un nombre positif valide.'));
    }

    const vehicleFields = isVehicleRentalBusiness ? {
      brand: svcBrand.trim(),
      vehicleType: svcVehicleType.trim(),
      transmission: svcTransmission.trim(),
      fuelType: svcFuelType.trim(),
      seats: svcSeats.trim() ? Number(svcSeats) : null,
      luggage: svcLuggage.trim() ? Number(svcLuggage) : null,
      priceUnit: svcPriceUnit,
      trunkCapacity: svcTrunkCapacity.trim(),
      engine: svcEngine.trim(),
      fuelEconomy: svcFuelEconomy.trim(),
      features: svcFeatures.split(',').map((feature) => feature.trim()).filter(Boolean),
    } : {};

    setSaving(true);
    try {
      const finalImages = [];
      for (const uri of svcImages) {
        if (!uri) continue;
        finalImages.push(isLocalAssetUri(uri) ? await uploadMedia(companyId, uri, { mediaKind: 'image' }) : uri);
      }
      const finalImage = finalImages[0] || '';
      let finalVideo = normalizeVideoValue(svcVideo);

      if (finalVideo && isLocalAssetUri(finalVideo)) {
        finalVideo = await uploadMedia(companyId, finalVideo, { mediaKind: 'video' });
      }

      if (editMode === "add") {
        const data = await createService(companyId, {
          name: svcName.trim(),
          price: priceValue,
          image: finalImage,
          images: finalImages,
          imageSource: svcImageSource,
          video: finalVideo,
          description: svcDescription,
          categoryId: svcCategoryId,
          category: serviceCategoryLabel,
          ...vehicleFields,
        });
        applyUpdate((p) => ({ ...p, services: [...(p.services || []), data] }));
      } else {
        const data = await patchService(companyId, selectedService._id, {
          name: svcName.trim(),
          price: priceValue,
          image: finalImage,
          images: finalImages,
          imageSource: svcImageSource,
          video: finalVideo,
          description: svcDescription,
          categoryId: svcCategoryId,
          category: serviceCategoryLabel,
          ...vehicleFields,
        });
        applyUpdate((p) => ({
          ...p,
          services: p.services.map((s) => (s._id === data._id ? data : s)),
        }));
      }
      setModalVisible(false);
    } catch (err) {
          getApiErrorMessage(error, tr('saveError', 'Impossible de valider la fiche entreprise pour le moment.'))
      Alert.alert(tr('error', 'Erreur'), tr('serviceSaveError', 'Impossible de sauvegarder le service.'));
    } finally {
      setSaving(false);
    }
  };

  const deleteService = (id) => {
    if (!ensureCanEdit()) return;
    Alert.alert(tr('delete', 'Supprimer'), tr('deleteServiceConfirm', 'Supprimer ce service ?'), [
      { text: tr('cancelLabel', 'Annuler'), style: "cancel" },
      {
        text: tr('delete', 'Supprimer'),
        style: "destructive",
        onPress: async () => {
          const previousServices = company?.services || [];
          applyUpdate((p) => ({
            ...p,
            services: p.services.filter((s) => s._id !== id),
          }));
          try {
            await removeService(companyId, id);
          } catch (err) {
            applyUpdate((p) => ({ ...p, services: previousServices }));
            Alert.alert(tr('error', 'Erreur'), tr('deleteServiceError', 'Impossible de supprimer le service.'));
          }
        },
      },
    ]);
  };

  // ─────────────────────────────────────────────────────────────────────────────
  if (loading && !company) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={PURPLE} />
      </View>
    );
  }
  if (!company) {
    if (loadFailed) {
      return (
        <View style={styles.center}>
          <Text style={styles.loadErrorTitle}>{activeLanguage === 'fr' ? 'Impossible de charger cette entreprise.' : 'Unable to load this business.'}</Text>
          <Text style={styles.loadErrorText}>{activeLanguage === 'fr' ? 'Vérifie ta connexion, puis réessaie.' : 'Check your connection, then try again.'}</Text>
          <TouchableOpacity
            style={styles.loadErrorButton}
            onPress={() => { setLoadFailed(false); setReloadKey((value) => value + 1); }}
            accessibilityRole="button"
          >
            <Text style={styles.loadErrorButtonText}>{tr('retry', 'Réessayer')}</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <View style={styles.center}>
        <Text>{tr('companyNotFound', 'Entreprise introuvable')}</Text>
      </View>
    );
  }

  if (!canViewCompany) {
    return (
      <View style={styles.center}>
        <Text>{tr('companyNotFound', 'Entreprise introuvable')}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.root, isRestaurantBusiness && { backgroundColor: themeColors.background }, { backgroundColor: categoryVisual.accent }] }>
      <StatusBar barStyle="light-content" backgroundColor={categoryVisual.accent} />

      {/* HEADER */}
      <SafeAreaView style={[styles.header, useBeautyStyleExperience && styles.beautyHeaderOverlay, { backgroundColor: categoryVisual.accent }]} edges={["top"]}>
        <View style={styles.headerRow}>
          <TouchableOpacity style={styles.iconBtn} onPress={handleBackPress}>
            <Text style={styles.iconText}>‹</Text>
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle} numberOfLines={1}>{company?.name}</Text>
            {canEdit && (
              <View
                style={[
                  styles.headerStatusBadge,
                  ownerCompanyStatus === 'draft' ? styles.headerStatusBadgeDraft : styles.headerStatusBadgeValidated,
                ]}
              >
                <Text
                  style={[
                    styles.headerStatusBadgeText,
                    ownerCompanyStatus === 'draft' ? styles.headerStatusBadgeTextDraft : styles.headerStatusBadgeTextValidated,
                  ]}
                >
                  {ownerCompanyStatus === 'draft'
                    ? tr('companyStatusDraft', 'Brouillon')
                    : tr('companyStatusValidated', 'Validee')}
                </Text>
              </View>
            )}
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => setQrModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={activeLanguage === 'fr' ? 'QR code de la boutique' : 'Shop QR code'}
            >
              <Text style={[styles.iconText, { fontSize: 13, fontWeight: '900', letterSpacing: 0.3 }]}>QR</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.iconBtn} onPress={onShare}>
              <Text style={styles.iconText}>⤴</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
      <QrShareModal
        visible={qrModalVisible}
        title={activeLanguage === 'fr' ? 'QR code de la boutique' : 'Shop QR code'}
        subtitle={company?.name || ''}
        hint={activeLanguage === 'fr' ? 'Scannez ce code pour ouvrir la boutique dans GoOn.' : 'Scan this code to open the shop in GoOn.'}
        qrImageUrl={companyId ? getCompanyQrImageUrl(company?._id || companyId) : ''}
        shareUrl={companyId ? getCompanyPublicLink(company?._id || companyId) : ''}
        shareMessage={companyId
          ? (activeLanguage === 'fr'
            ? `Découvre ${company?.name || 'ma boutique'} sur GoOn : ${getCompanyPublicLink(company?._id || companyId)}`
            : `Discover ${company?.name || 'my shop'} on GoOn: ${getCompanyPublicLink(company?._id || companyId)}`)
          : ''}
        onClose={() => setQrModalVisible(false)}
      />

      {/* Spinner upload global */}
      {uploading && (
        <View style={styles.uploadOverlay}>
          <ActivityIndicator size="large" color="#fff" />
          <Text style={styles.uploadText}>{tr('uploadingLabel', 'Upload en cours...')}</Text>
        </View>
      )}

      <ScrollView
        style={{ backgroundColor: isRestaurantBusiness ? themeColors.background : '#F6F6F9' }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 140 }}
      >
        {useBeautyStyleExperience ? (
          <BeautyFashionProfileExperience
            company={company}
            services={services}
            isFrench={activeLanguage === 'fr'}
            mode="pro"
            businessTypeLabel={categoryVisual.label || tr('sectorsLabel', 'Business')}
            isBeautyBusiness={isBeautyBusiness}
            accentColor={categoryVisual.accent}
            experienceSections={company?.businessExperience?.sections || []}
            canManage={canEdit}
            onOpenLocation={() => navigation.navigate('BusinessLocation', { companyId })}
            onOpenSectors={() => setSectorModalVisible(true)}
            onOpenBusinessModules={() => navigation.navigate('BusinessModules', {
              companyId: company._id,
              returnScreen: isBeautyBusiness ? 'BeautyDashboard' : 'BusinessDashboard',
            })}
            onOpenWorkspace={() => navigation.navigate(
              isBeautyBusiness ? 'BeautyDashboard' : 'BusinessDashboard',
              { companyId },
            )}
            onAddService={openAdd}
            onEditService={openEdit}
            onDeleteService={deleteService}
            onEditCover={() => carouselImages.length ? editCarouselImage(0) : addCarouselMedia()}
            onManagePayments={() => navigation.navigate('CompanyPaymentSettings', { companyId })}
            onReviewAIContent={() => navigation.navigate('AIContentDraft', { companyId })}
            onSaveCategories={saveServiceCategories}
            onAddGalleryImage={addGalleryImage}
            onEditGalleryImage={editGalleryImage}
          />
        ) : null}

        {canEdit && (
          <TouchableOpacity style={[styles.editInfoBtn, styles.profileEditBtn]} onPress={openEditInfoModal} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Modifier les informations de l’entreprise' : 'Edit business information'}>
            <Pencil size={15} color={categoryVisual.accent} />
            <Text style={styles.editInfoBtnText}>{activeLanguage === 'fr' ? 'Modifier les informations' : 'Edit business information'}</Text>
          </TouchableOpacity>
        )}

        {canEdit && (
          <TouchableOpacity
            style={styles.aiStudioCard}
            onPress={() => navigation.navigate('AIStudio', { companyId })}
            accessibilityRole="button"
            accessibilityLabel={activeLanguage === 'fr' ? 'Ouvrir GoOn AI Studio' : 'Open GoOn AI Studio'}
            activeOpacity={0.85}
          >
            <View style={styles.aiStudioIcon}>
              <Sparkles size={20} color="#FFFFFF" />
            </View>
            <View style={styles.aiStudioCopy}>
              <Text style={styles.aiStudioEyebrow}>GoOn AI</Text>
              <Text style={styles.aiStudioTitle}>{activeLanguage === 'fr' ? 'Studio IA' : 'AI Studio'}</Text>
              <Text style={styles.aiStudioSubtitle} numberOfLines={2}>
                {activeLanguage === 'fr'
                  ? 'Réponses aux avis, résumés, prix, traductions et campagnes.'
                  : 'Review replies, summaries, pricing, translations and campaigns.'}
              </Text>
            </View>
            <ArrowRight size={18} color="#FFFFFF" />
          </TouchableOpacity>
        )}

        {shouldShowSetupGuide && (
          <View style={styles.setupCard}>
            <View style={styles.setupHeaderRow}>
              <View style={styles.setupHeaderCopy}>
                <Text style={styles.setupEyebrow}>{tr('companySetupEyebrow', 'PROFILE SETUP')}</Text>
                <Text style={styles.setupTitle}>{tr('companySetupTitle', 'Finalize your company page')}</Text>
                <Text style={styles.setupSubtitle}>
                  {tr(
                    'companySetupSubtitle',
                    'Create a polished first impression by completing the required elements before validation.'
                  )}
                </Text>
              </View>
              <View style={[
                styles.setupStatusBadge,
                setupState.status === 'ready' && styles.setupStatusBadgeReady,
              ]}>
                <Text style={styles.setupStatusValue}>
                  {setupState.completedRequiredCount}/{setupState.totalRequiredCount}
                </Text>
                <Text style={styles.setupStatusLabel}>
                  {setupState.status === 'ready'
                    ? tr('companySetupReady', 'Ready')
                    : tr('companySetupDraft', 'Draft')}
                </Text>
              </View>
            </View>

            <View style={styles.setupProgressTrack}>
              <View style={[styles.setupProgressFill, { width: `${Math.max(8, Math.round(setupState.progress * 100))}%` }]} />
            </View>

            <View style={styles.setupStepsList}>
              {setupState.requiredSteps.map((step) => (
                <TouchableOpacity
                  key={step.key}
                  style={styles.setupStepCard}
                  activeOpacity={0.85}
                  onPress={() => handleSetupStepPress(step.key)}
                >
                  <View style={styles.setupStepIconWrap}>
                    <Text style={styles.setupStepIcon}>{step.icon}</Text>
                  </View>
                  <View style={styles.setupStepCopy}>
                    <View style={styles.setupStepTitleRow}>
                      <Text style={styles.setupStepTitle}>
                        {step.key === 'carousel'
                          ? tr('companySetupCarouselTitle', 'Add carousel media')
                          : tr('companySetupServicesTitle', 'Add services')}
                      </Text>
                      <View style={styles.setupRequiredPill}>
                        <Text style={styles.setupRequiredPillText}>{tr('requiredLabel', 'Required')}</Text>
                      </View>
                    </View>
                    <Text style={styles.setupStepDescription}>
                      {step.key === 'carousel'
                        ? tr('companySetupCarouselBody', 'At least one image or video in the carousel is required.')
                        : tr('companySetupServicesBody', 'Add at least two clear services with pricing to build trust quickly.')}
                    </Text>
                    <Text style={[styles.setupStepMeta, step.complete && styles.setupStepMetaDone]}>
                      {step.complete
                        ? tr('companySetupDone', 'Completed')
                        : `${step.current}/${step.target} ${tr('companySetupAdded', 'added')}`}
                    </Text>
                  </View>
                  <Text style={[styles.setupStepArrow, step.complete && styles.setupStepArrowDone]}>
                    {step.complete ? '✓' : '›'}
                  </Text>
                </TouchableOpacity>
              ))}

              {setupState.recommendedSteps.map((step) => (
                <TouchableOpacity
                  key={step.key}
                  style={styles.setupStepCardSoft}
                  activeOpacity={0.85}
                  onPress={() => handleSetupStepPress(step.key)}
                >
                  <View style={styles.setupStepIconWrapSoft}>
                    <Text style={styles.setupStepIcon}>{step.icon}</Text>
                  </View>
                  <View style={styles.setupStepCopy}>
                    <View style={styles.setupStepTitleRow}>
                      <Text style={styles.setupStepTitle}>{tr('companySetupContactTitle', 'Add contact details')}</Text>
                      <View style={styles.setupRecommendedPill}>
                        <Text style={styles.setupRecommendedPillText}>{tr('recommendedLabel', 'Recommended')}</Text>
                      </View>
                    </View>
                    <Text style={styles.setupStepDescription}>
                      {tr('companySetupContactBody', 'Phone, email or website help customers contact you faster.')}
                    </Text>
                    <Text style={[styles.setupStepMeta, step.complete && styles.setupStepMetaDone]}>
                      {step.complete ? tr('companySetupDone', 'Completed') : tr('companySetupOptionalHint', 'Optional but strongly recommended')}
                    </Text>
                  </View>
                  <Text style={[styles.setupStepArrow, step.complete && styles.setupStepArrowDone]}>
                    {step.complete ? '✓' : '›'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={[
                styles.setupPrimaryBtn,
                (!setupState.isReadyToValidate || validatingProfile) && styles.setupPrimaryBtnDisabled,
              ]}
              onPress={validateCompanyProfile}
              disabled={!setupState.isReadyToValidate || validatingProfile}
              activeOpacity={0.9}
            >
              <Text style={styles.setupPrimaryBtnText}>
                {validatingProfile
                  ? tr('validatingCompanyLabel', 'Validation...')
                  : tr('validateCompanyAction', 'Validate company')}
              </Text>
            </TouchableOpacity>
            <Text style={styles.setupFooterHint}>
              {tr('companySetupFooterHint', 'Validation unlocks a clean, complete profile once the required elements are in place.')}
            </Text>
          </View>
        )}

        {shouldShowSetupSuccess && (
          <View style={styles.setupSuccessBanner}>
            <Text style={styles.setupSuccessIcon}>✓</Text>
            <View style={styles.setupSuccessCopy}>
              <Text style={styles.setupSuccessTitle}>{tr('companyValidatedTitle', 'Company validated')}</Text>
              <Text style={styles.setupSuccessBody}>
                {tr('companyValidatedBody', 'The page now has the minimum content needed for a polished and trustworthy presentation.')}
              </Text>
            </View>
          </View>
        )}

        {/* INFO SECTION
        {(company?.phone || company?.email || company?.website || distance !== null) && (
          <View>
            <View style={styles.infoSectionHeader}>
              <Text style={styles.infoSectionTitle}>{tr('companyInfoTitle', 'Informations')}</Text>
              {canEdit && (
                <TouchableOpacity
                  style={styles.editInfoBtn}
                  onPress={openEditInfoModal}
                >
                  <Text style={styles.editInfoBtnText}>✏️ {tr('edit', 'Modifier')}</Text>
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.infoSection}>
            {company?.phone && (
              <View style={styles.infoRow}>
                <Text style={styles.infoIcon}>📞</Text>
                <Text style={styles.infoText}>{company.phone}</Text>
              </View>
            )}
            {company?.email && (
              <View style={styles.infoRow}>
                <Text style={styles.infoIcon}>📧</Text>
                <Text style={styles.infoText}>{company.email}</Text>
              </View>
            )}
            {distance !== null && (
              <View style={styles.infoRow}>
                <Text style={styles.infoIcon}>📏</Text>
                <Text style={styles.infoText}>
                  {locationLoading ? tr('calculatingLabel', 'Calcul...') : `${distance} km`}
                </Text>
              </View>
            )}
            {company?.website && (
              <View style={styles.infoRow}>
                <Text style={styles.infoIcon}>🔗</Text>
                <Text style={styles.infoText} numberOfLines={1}>{company.website}</Text>
              </View>
            )}
            </View>
          </View>
        )} */}

        <View>
          {canEdit && !isRestaurantBusiness && !isBeautyBusiness && !useBeautyStyleExperience && (
            <View style={styles.quickActionsRow}>
              <TouchableOpacity
                style={[styles.quickActionBtn, styles.quickActionBtnPrimary, { backgroundColor: categoryVisual.accent, borderColor: categoryVisual.accent }]}
                onPress={() => {
                  if (!isProductCatalogBusiness) {
                    openAdd();
                    return;
                  }
                  const tabsNavigation = navigation.getParent?.();
                  const routeNames = tabsNavigation?.getState?.().routeNames || [];
                  if (routeNames.includes('Inventory')) tabsNavigation.navigate('Inventory');
                  else navigation.navigate('BusinessModules', { companyId: company._id, returnScreen: 'BusinessDashboard' });
                }}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                {isProductCatalogBusiness ? <Grid2X2 size={15} color="#FFFFFF" /> : <CalendarDays size={15} color="#FFFFFF" />}
                <Text style={[styles.quickActionText, styles.quickActionTextPrimary]} numberOfLines={1}>
                  {isProductCatalogBusiness ? tr('productsTitle', 'Products') : tr('services', 'Services')}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.quickActionBtn, { backgroundColor: '#FFFFFF', borderColor: '#E8E1DB' }]}
                onPress={() => setSectorModalVisible(true)}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Tags size={15} color={categoryVisual.accent} />
                <Text style={[styles.quickActionText, { color: '#211D1B' }]} numberOfLines={1}>{tr('sectorsLabel', 'Sectors')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.quickActionBtn, { backgroundColor: '#FFFFFF', borderColor: '#E8E1DB' }]}
                onPress={() => navigation.navigate('BusinessModules', { companyId: company._id, returnScreen: 'BusinessDashboard' })}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Grid2X2 size={15} color={categoryVisual.accent} />
                <Text style={[styles.quickActionText, { color: '#211D1B' }]} numberOfLines={1}>{tr('businessModules', 'Modules métier')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.quickActionBtn, { backgroundColor: '#FFFFFF', borderColor: '#E8E1DB' }]}
                onPress={() => navigation.navigate('BusinessDashboard', { companyId: company._id })}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <LayoutDashboard size={15} color={categoryVisual.accent} />
                <Text style={[styles.quickActionText, { color: '#211D1B' }]} numberOfLines={1}>{tr('companyWorkspace', activeLanguage === 'fr' ? 'Espace Pro' : 'Workspace')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {canEdit && !isRestaurantBusiness && !isBeautyBusiness && !!selectedCategoryLabels.length && (
            <View style={styles.sectorBadgeWrap}>
              <View style={styles.sectorBadgeLabel}>
                <Tags size={12} color={categoryVisual.accent} />
                <Text style={[styles.sectorBadgeLabelText, { color: categoryVisual.accent }]}>
                  {activeLanguage === 'fr' ? 'Secteurs actifs' : 'Active sectors'}
                </Text>
              </View>
              {selectedCategoryLabels.slice(0, 6).map((label) => (
                <View key={label} style={[styles.sectorBadge, { backgroundColor: categoryVisual.background, borderColor: categoryVisual.shape }]}>
                  <Text style={[styles.sectorBadgeText, { color: categoryVisual.accent }]} numberOfLines={1}>{label}</Text>
                </View>
              ))}
              {selectedCategoryLabels.length > 6 && (
                <View style={[styles.sectorBadge, { backgroundColor: categoryVisual.background, borderColor: categoryVisual.shape }]}>
                  <Text style={[styles.sectorBadgeText, { color: categoryVisual.accent }]}>+{selectedCategoryLabels.length - 6}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {/* TABS */}
        {!useBeautyStyleExperience ? <View style={[styles.tabRow, styles.restaurantTabRow]}>
          {[primaryWorkspaceTab, 'sectors', 'modules', 'workspace'].map((tab) => {
            const Icon = {
              menu: Utensils,
              services: isProductCatalogBusiness ? Grid2X2 : CalendarDays,
              sectors: Tags,
              modules: Grid2X2,
              workspace: LayoutDashboard,
            }[tab];
            const isActive = tab === primaryWorkspaceTab && activeTab === primaryWorkspaceTab;
            const label = tab === primaryWorkspaceTab
              ? primaryWorkspaceLabel
              : tab === 'sectors'
                ? tr('sectorsLabel', 'Secteurs')
                : tab === 'modules'
                  ? tr('businessModules', 'Modules métier')
                  : tr('companyWorkspace', activeLanguage === 'fr' ? 'Espace Pro' : 'Workspace');

            return (
              <TouchableOpacity
                key={tab}
                accessibilityRole="button"
                accessibilityLabel={label}
                style={[
                  styles.tab,
                  styles.restaurantTab,
                  {
                    backgroundColor: isActive ? categoryVisual.accent : themeColors.surface,
                    borderColor: isActive ? categoryVisual.accent : themeColors.border,
                  },
                ]}
                onPress={() => {
                  if (tab === 'workspace') {
                    const workspaceRoute = isRestaurantBusiness
                      ? 'RestaurantDashboard'
                      : isBeautyBusiness ? 'BeautyDashboard' : 'BusinessDashboard';
                    navigation.navigate(workspaceRoute, { companyId });
                    return;
                  }
                  if (tab === 'sectors') {
                    setSectorModalVisible(true);
                    return;
                  }
                  if (tab === 'modules') {
                    navigation.navigate('BusinessModules', {
                      companyId: company._id,
                      returnScreen: isRestaurantBusiness ? 'RestaurantDashboard' : isBeautyBusiness ? 'BeautyDashboard' : 'BusinessDashboard',
                    });
                    return;
                  }
                  setActiveTab(tab);
                }}
              >
                {Icon ? (
                  <Icon size={17} color={isActive ? '#FFFFFF' : themeColors.muted} strokeWidth={2} />
                ) : null}
                <Text
                  style={[
                    styles.tabText,
                    styles.restaurantTabText,
                    { color: isActive ? '#FFFFFF' : themeColors.muted },
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View> : null}

        {activeTab === 'menu' && isRestaurantBusiness ? (
          <View style={[styles.restaurantMenuSection, { backgroundColor: themeColors.background, borderColor: themeColors.border }]}>
            <View style={styles.restaurantMenuHeader}>
              <View style={styles.restaurantMenuHeading}>
                <Text style={[styles.restaurantMenuEyebrow, { color: themeColors.pinkSoft }]}>{tr('restaurantMenu', 'MENU')}</Text>
                <Text style={[styles.restaurantMenuTitle, { color: themeColors.text }]}>{tr('restaurantMenuTitle', 'Menu & availability')}</Text>
              </View>
              {canEdit && menuCanCreate ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  style={styles.restaurantAddButton}
                  onPress={() => navigation.getParent()?.navigate('Inventory', { companyId })}
                >
                  <Text style={styles.restaurantAddButtonText}>＋ {tr('addMenuItem', 'Add item')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {!menuProductsLoading && !menuProductsError && (menuProducts.length || draftFeaturedDish) ? (
              <TouchableOpacity
                activeOpacity={0.9}
                style={[styles.proFeaturedBanner, { backgroundColor: themeColors.surfaceRaised }]}
                onPress={() => canEdit && navigation.getParent()?.navigate('Inventory', { companyId })}
              >
                {featuredMenuImage ? <Image source={{ uri: featuredMenuImage }} style={styles.proFeaturedImage} /> : null}
                <View style={styles.proFeaturedScrim} />
                <View style={[styles.proFeaturedBadge, { backgroundColor: themeColors.pink }]}>
                  <Text style={styles.proFeaturedBadgeText}>{draftFeaturedDish ? (activeLanguage === 'fr' ? 'Suggestion de menu · brouillon' : 'Menu suggestion · draft') : activeLanguage === 'fr' ? 'Coup de cœur · vu par les clients' : "Chef's pick · shown to customers"}</Text>
                </View>
                <Text style={styles.proFeaturedTitle} numberOfLines={2}>
                  {featuredDish?.name || draftFeaturedDish?.name || (activeLanguage === 'fr' ? 'Aucun plat du chef choisi. Active « Plat du chef » dans la fiche d’un plat.' : 'No chef’s pick yet. Turn on “Chef’s pick” in a dish.')}
                </Text>
              </TouchableOpacity>
            ) : null}
            {menuProductsLoading ? <ActivityIndicator color="#C4B5FD" style={styles.restaurantMenuLoader} /> : null}
            {!menuProductsLoading && menuProductsError ? <Text style={styles.restaurantMenuEmpty}>{menuProductsError}</Text> : null}
            {!menuProductsLoading && !menuProductsError && !menuProducts.length ? (
              <View style={styles.restaurantMenuEmptyState}>
                <Text style={styles.restaurantMenuEmptyIcon}>🍽️</Text>
                <Text style={styles.restaurantMenuEmpty}>{tr('menuEmpty', 'The restaurant menu is empty.')}</Text>
                {canEdit && menuCanCreate ? (
                  <TouchableOpacity style={styles.restaurantAddButton} onPress={() => navigation.getParent()?.navigate('Inventory', { companyId })}>
                    <Text style={styles.restaurantAddButtonText}>＋ {tr('addFirstMenuItem', 'Add the first dish')}</Text>
                  </TouchableOpacity>
                ) : null}
                {canEdit && restaurantMenuImageSuggestions.length ? (
                  <View style={styles.restaurantDraftMenu}>
                    <Text style={[styles.restaurantDraftMenuTitle, { color: themeColors.text }]}>{activeLanguage === 'fr' ? 'Suggestions de menu à personnaliser' : 'Menu suggestions to customize'}</Text>
                    <Text style={[styles.restaurantDraftMenuHint, { color: themeColors.muted }]}>{activeLanguage === 'fr' ? 'Brouillons privés · vérifie les plats, les photos et les prix avant publication.' : 'Private drafts · review dishes, photos, and prices before publishing.'}</Text>
                    {restaurantMenuImageSuggestions.map((item, index) => (
                      <View key={`${item.name}-${index}`} style={[styles.restaurantMenuRow, { borderTopColor: themeColors.border }]}>
                        {item.imageUrl ? <Image source={{ uri: imgUrl(item.imageUrl) }} style={styles.restaurantMenuImage} /> : <View style={[styles.restaurantMenuImageEmpty, { backgroundColor: themeColors.surfaceRaised }]}><Text>🍲</Text></View>}
                        <View style={styles.restaurantMenuItemCopy}>
                          <Text style={[styles.restaurantMenuItemName, { color: themeColors.text }]} numberOfLines={1}>{item.name}</Text>
                          <Text style={[styles.restaurantMenuItemMeta, { color: themeColors.muted }]} numberOfLines={1}>{item.category || (activeLanguage === 'fr' ? 'Suggestion' : 'Suggestion')} · {activeLanguage === 'fr' ? 'Prix à définir' : 'Price to set'}</Text>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
            {!menuProductsLoading && !menuProductsError ? menuProducts.map((item) => (
              <View key={String(item._id)} style={[styles.restaurantMenuRow, { borderTopColor: themeColors.border }]}>
                {item.imageUrl ? <Image source={{ uri: imgUrl(item.imageUrl) }} style={styles.restaurantMenuImage} /> : <View style={styles.restaurantMenuImageEmpty}><Text>🍲</Text></View>}
                <View style={styles.restaurantMenuItemCopy}>
                  <Text style={[styles.restaurantMenuItemName, { color: themeColors.text }]} numberOfLines={1}>{(item.tags || []).map((tag) => TAG_ICONS[tag]).filter(Boolean).join('') ? `${(item.tags || []).map((tag) => TAG_ICONS[tag]).filter(Boolean).join('')} ` : ''}{item.name}</Text>
                  <Text style={[styles.restaurantMenuItemMeta, { color: themeColors.muted }]} numberOfLines={1}>{item.category || tr('otherMenuItems', 'Other')} · {formatProductPrice(unitPrice(item), item.currency, activeLanguage === 'fr' ? 'fr-FR' : 'en-US')}{item.discountPercent > 0 ? ` (-${item.discountPercent}%)` : ''}</Text>
                  {item.prepTimeMinutes || item.calories || item.likesCount ? (
                    <Text style={[styles.restaurantMenuItemMeta, { color: themeColors.muted }]} numberOfLines={1}>
                      {item.prepTimeMinutes ? `⏱ ${item.prepTimeMinutes} min` : ''}{item.prepTimeMinutes && item.calories ? ' · ' : ''}{item.calories ? `${item.calories} kcal` : ''}{(item.prepTimeMinutes || item.calories) && item.likesCount ? ' · ' : ''}{item.likesCount ? `❤ ${item.likesCount}` : ''}
                    </Text>
                  ) : null}
                  {item.isFeatured || dishBadges(item, { new: activeLanguage === 'fr' ? 'Nouveau' : 'New', limited: activeLanguage === 'fr' ? 'Offre limitée' : 'Limited offer' }).length ? (
                    <Text style={[styles.restaurantMenuItemMeta, { color: themeColors.pinkSoft }]} numberOfLines={1}>
                      {[item.isFeatured ? (activeLanguage === 'fr' ? '⭐ Plat du chef' : '⭐ Chef’s pick') : '', ...dishBadges(item, { new: activeLanguage === 'fr' ? 'Nouveau' : 'New', limited: activeLanguage === 'fr' ? 'Offre limitée' : 'Limited offer' })].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                  {item.isAvailable === false ? <Text style={styles.restaurantMenuUnavailable}>{tr('unavailable', 'Unavailable')}</Text> : null}
                </View>
                {canEdit ? (
                  <TouchableOpacity onPress={() => navigation.getParent()?.navigate('Inventory', { companyId })} accessibilityRole="button">
                    <Text style={[styles.restaurantMenuManage, { color: themeColors.pinkSoft }]}>{tr('manage', 'Manage')} ↗</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )) : null}
          </View>
        ) : null}

        {/* SERVICES */}
        {activeTab === 'services' && isProductCatalogBusiness ? (
          <View style={{ marginHorizontal: 14, marginBottom: 36, padding: 16, borderRadius: 14, backgroundColor: themeColors.surface, borderWidth: 1, borderColor: themeColors.border }}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: themeColors.text }]}>
                {tr('retailCatalogTitle', activeLanguage === 'fr' ? 'Catalogue produit' : 'Product catalog')} · {retailProducts.length}
              </Text>
              {canEdit ? (
                <TouchableOpacity style={styles.addSvcBtn} onPress={() => navigation.getParent()?.navigate('Inventory', { companyId })}>
                  <Text style={styles.addSvcText}>{tr('manageProducts', activeLanguage === 'fr' ? 'Gérer' : 'Manage')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {retailProductsLoading ? <ActivityIndicator color={themeColors.pink} style={styles.restaurantMenuLoader} /> : null}
            {retailProductsError ? <Text style={styles.restaurantMenuEmpty}>{retailProductsError}</Text> : null}
            {!retailProductsLoading && !retailProductsError ? retailProducts.map((item) => (
              <View key={String(item._id)} style={[styles.restaurantMenuRow, { borderTopColor: themeColors.border }]}>
                {item.imageUrl ? <Image source={{ uri: imgUrl(item.imageUrl) }} style={styles.restaurantMenuImage} /> : <View style={[styles.restaurantMenuImageEmpty, { backgroundColor: themeColors.surfaceRaised }]}><Text>{serviceCategoryVisual.icon}</Text></View>}
                <View style={styles.restaurantMenuItemCopy}>
                  <Text style={[styles.restaurantMenuItemName, { color: themeColors.text }]} numberOfLines={1}>{item.name}</Text>
                  <Text style={[styles.restaurantMenuItemMeta, { color: themeColors.muted }]} numberOfLines={1}>{formatProductPrice(item.priceMinor, item.currency, activeLanguage === 'fr' ? 'fr-FR' : 'en-US')} · {tr('retailStockLabel', activeLanguage === 'fr' ? 'Stock' : 'Stock')} {item.stockOnHand}</Text>
                </View>
                {item.isAvailable === false ? <Text style={styles.restaurantMenuUnavailable}>{tr('unavailable', 'Unavailable')}</Text> : null}
              </View>
            )) : null}
            {!retailProductsLoading && !retailProductsError && !retailProducts.length ? (
              <View style={styles.restaurantMenuEmptyState}>
                <Text style={styles.restaurantMenuEmptyIcon}>{serviceCategoryVisual.icon}</Text>
                <Text style={styles.restaurantMenuEmpty}>{tr('retailProductsEmpty', activeLanguage === 'fr' ? 'Aucun produit actif dans le catalogue.' : 'No active products in the catalog.')}</Text>
                {canEdit ? <TouchableOpacity style={styles.addSvcBtn} onPress={() => navigation.getParent()?.navigate('Inventory', { companyId })}><Text style={styles.addSvcText}>{tr('manageProducts', activeLanguage === 'fr' ? 'Gérer les produits' : 'Manage products')}</Text></TouchableOpacity> : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {activeTab === 'services' && isBeautyBusiness ? (
          <View style={[styles.beautyAdminPanel, { backgroundColor: themeColors.background, borderColor: themeColors.border }]}>
            <View style={styles.beautyAdminHeader}>
              <View style={styles.beautyAdminHeading}>
                <Text style={[styles.beautyAdminEyebrow, { color: themeColors.pinkSoft }]}>{activeLanguage === 'fr' ? 'BEAUTÉ & MODE' : 'BEAUTY & FASHION'}</Text>
                <Text style={[styles.beautyAdminTitle, { color: themeColors.text }]}>{tr('beautyServicesTitle', activeLanguage === 'fr' ? 'Prestations beauté' : 'Beauty services')}</Text>
                <Text style={[styles.beautyAdminMeta, { color: themeColors.muted }]}>{services.length} {tr('serviceCountLabel', 'services')}</Text>
              </View>
              {canEdit ? (
                <TouchableOpacity style={[styles.beautyAddButton, { backgroundColor: themeColors.pink }]} onPress={openAdd} accessibilityRole="button">
                  <Plus size={16} color="#FFFFFF" />
                  <Text style={styles.beautyAddButtonText}>{tr('add', 'Ajouter')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {navigation.getParent?.()?.getState?.()?.routeNames?.includes('Booking') ? (
              <TouchableOpacity
                style={[styles.beautyAgendaButton, { backgroundColor: themeColors.surface, borderColor: themeColors.border }]}
                onPress={() => navigation.getParent()?.navigate('Booking', { companyId })}
                accessibilityRole="button"
              >
                <CalendarDays size={18} color={themeColors.pinkSoft} />
                <View style={styles.beautyAgendaCopy}>
                  <Text style={[styles.beautyAgendaTitle, { color: themeColors.text }]}>{tr('beautyAgenda', activeLanguage === 'fr' ? 'Agenda beauté' : 'Beauty calendar')}</Text>
                  <Text style={[styles.beautyAgendaSubtitle, { color: themeColors.muted }]}>{tr('beautyAgendaHint', activeLanguage === 'fr' ? 'Gérer les rendez-vous de vos prestations' : 'Manage appointments for your services')}</Text>
                </View>
                <Text style={[styles.beautyAgendaArrow, { color: themeColors.muted }]}>›</Text>
              </TouchableOpacity>
            ) : null}

            {services.length ? services.map((service, index) => (
              <View key={String(service?._id || `${service?.name || 'beauty-service'}-${index}`)} style={[styles.beautyServiceCard, { backgroundColor: themeColors.surface, borderColor: themeColors.border }]}>
                {service?.image ? (
                  <Image source={{ uri: imgUrl(service.image) }} style={styles.beautyServiceImage} />
                ) : (
                  <View style={[styles.beautyServiceImageFallback, { backgroundColor: themeColors.surfaceRaised }]}><Scissors size={20} color={themeColors.pinkSoft} /></View>
                )}
                <View style={styles.beautyServiceCopy}>
                  <Text style={[styles.beautyServiceName, { color: themeColors.text }]} numberOfLines={2}>{service?.name}</Text>
                  {service?.description ? <Text style={[styles.beautyServiceDescription, { color: themeColors.muted }]} numberOfLines={2}>{service.description}</Text> : null}
                  <Text style={[styles.beautyServicePrice, { color: themeColors.pinkSoft }]}>
                    {Number(service?.price) > 0
                      ? `$${Number(service.price).toFixed(2)}`
                      : tr('beautyQuoteLabel', activeLanguage === 'fr' ? 'Sur demande' : 'Price on request')}
                  </Text>
                  {canEdit && typeof service.viewCount === 'number' ? <Text style={[styles.beautyServiceDescription, { color: themeColors.muted }]}>{service.viewCount} {activeLanguage === 'fr' ? 'visiteurs uniques connectés' : 'unique signed-in visitors'}</Text> : null}
                </View>
                {canEdit ? (
                  <View style={styles.beautyServiceActions}>
                    <TouchableOpacity onPress={() => openEdit(service)} accessibilityRole="button" accessibilityLabel={tr('edit', 'Modifier')} style={[styles.beautyIconButton, { backgroundColor: themeColors.surfaceRaised }]}>
                      <Pencil size={14} color={themeColors.text} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => deleteService(service._id)} accessibilityRole="button" accessibilityLabel={tr('delete', 'Supprimer')} style={[styles.beautyIconButton, { backgroundColor: themeColors.surfaceRaised }]}>
                      <Trash2 size={14} color={themeColors.pinkSoft} />
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            )) : (
              <View style={[styles.beautyEmptyState, { backgroundColor: themeColors.surface, borderColor: themeColors.border }]}>
                <Scissors size={24} color={themeColors.pinkSoft} />
                <Text style={[styles.beautyEmptyTitle, { color: themeColors.text }]}>{tr('beautyNoServices', activeLanguage === 'fr' ? 'Aucune prestation beauté pour le moment.' : 'No beauty services yet.')}</Text>
                {canEdit ? <TouchableOpacity style={[styles.beautyAddButton, { backgroundColor: themeColors.pink }]} onPress={openAdd}><Plus size={16} color="#FFFFFF" /><Text style={styles.beautyAddButtonText}>{tr('beautyAddService', activeLanguage === 'fr' ? 'Ajouter une prestation' : 'Add a service')}</Text></TouchableOpacity> : null}
              </View>
            )}
          </View>
        ) : null}

        {activeTab === "services" && !isProductCatalogBusiness && !useBeautyStyleExperience && (
          <View>
            {canEdit && (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>
                  {isTechnologyBusiness
                    ? `${tr('technologyServicesTitle', activeLanguage === 'fr' ? 'Services Technologie et IT' : 'Technology & IT services')} · ${services.length}`
                    : isBeautyBusiness
                      ? `${tr('beautyServicesTitle', activeLanguage === 'fr' ? 'Prestations Beaute et Mode' : 'Beauty & Fashion services')} · ${services.length}`
                      : isHealthBusiness
                        ? `${tr('healthServicesTitle', activeLanguage === 'fr' ? 'Soins et services medicaux' : 'Health & Medical services')} · ${services.length}`
                        : isServiceRequestBusiness
                          ? `${serviceCategoryVisual.label} · ${services.length}`
                          : `${services.length} ${tr('serviceCountLabel', 'services')}`}
                </Text>
                <TouchableOpacity style={styles.addSvcBtn} onPress={openAdd}>
                  <Text style={styles.addSvcText}>+ {tr('add', 'Ajouter')}</Text>
                </TouchableOpacity>
              </View>
            )}
            <View style={styles.grid}>
              {services.map((s, i) => (
                <Pressable
                  key={s._id || i}
                  style={styles.card}
                  onPress={() => {
                    console.log('[DEBUG] Service tapped - isGuest:', isGuest, 'showAuthPrompt:', showAuthPrompt);
                    if (isGuest) { console.log('[DEBUG] Setting showAuthPrompt=true'); setShowAuthPrompt(true); return; }
                    navigation.navigate("ServiceDetail", {
                      service: s,
                      companyId: company._id,
                      businessCategoryId: isTechnologyBusiness ? '1' : isBeautyBusiness ? '3' : isHealthBusiness ? '4' : isServiceRequestBusiness ? serviceRequestCategoryId : primaryCategoryId,
                      appointmentLocation: company?.location || company?.address || company?.city || '',
                    });
                  }}
                >
                  {s.image ? (
                    <Image
                      source={{ uri: imgUrl(s.image) }}
                      style={styles.cardImg}
                    />
                  ) : (
                    <View style={[styles.cardImg, styles.noImg, (isTechnologyBusiness || isBeautyBusiness || isHealthBusiness || isServiceRequestBusiness) && { backgroundColor: serviceCategoryVisual.background }]}>
                      <Text style={styles.noImgIcon}>{s.video ? "🎬" : isTechnologyBusiness || isBeautyBusiness || isHealthBusiness || isServiceRequestBusiness ? serviceCategoryVisual.icon : "🛠"}</Text>
                    </View>
                  )}
                  {!!s.video && (
                    <View style={styles.videoBadge}>
                      <Text style={styles.videoBadgeText}>{tr('videoLabel', 'VIDEO')}</Text>
                    </View>
                  )}
                  {canEdit && (
                    <>
                      <TouchableOpacity
                        style={styles.editBadge}
                        onPress={() => openEdit(s)}
                      >
                        <Text style={{ fontSize: 12 }}>✏️</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.deleteBadge}
                        onPress={() => deleteService(s._id)}
                      >
                        <Text style={{ fontSize: 12 }}>🗑</Text>
                      </TouchableOpacity>
                    </>
                  )}
                  <BlurView intensity={10} tint="dark" style={styles.overlay} pointerEvents="none">
                    <Text style={styles.serviceName} numberOfLines={1}>
                      {s.name}
                    </Text>
                    {canEdit && typeof s.viewCount === 'number' ? <Text style={styles.serviceViewCount}>{s.viewCount} {activeLanguage === 'fr' ? 'visiteurs uniques connectés' : 'unique signed-in visitors'}</Text> : null}
                    {s.description ? (
                      <Text style={styles.serviceDescription} numberOfLines={2}>
                        {s.description}
                      </Text>
                    ) : null}
                    {s.price === null || s.price === undefined ? (
                      <Text style={styles.servicePrice}>
                        {tr('serviceRequestPriceLabel', activeLanguage === 'fr' ? 'Sur demande' : 'On request')}
                      </Text>
                    ) : (isTechnologyBusiness || isBeautyBusiness || isHealthBusiness || isServiceRequestBusiness) && Number(s.price || 0) <= 0 ? (
                      <Text style={styles.servicePrice}>
                        {isTechnologyBusiness
                          ? tr('technologyQuoteLabel', activeLanguage === 'fr' ? 'Sur devis' : 'On request')
                          : isBeautyBusiness
                            ? tr('beautyQuoteLabel', activeLanguage === 'fr' ? 'Sur demande' : 'Price on request')
                            : isHealthBusiness
                              ? tr('healthPriceLabel', activeLanguage === 'fr' ? 'Tarif a confirmer' : 'Price to confirm')
                              : tr('serviceRequestPriceLabel', activeLanguage === 'fr' ? 'Sur devis' : 'On request')}
                      </Text>
                    ) : Number(s.price) > 0 ? (
                      <Text style={styles.servicePrice}>
                        ${Number(s.price).toFixed(2)}
                      </Text>
                    ) : null}
                  </BlurView>
                </Pressable>
              ))}
              {services.length === 0 && (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyIcon}>{isTechnologyBusiness || isBeautyBusiness || isHealthBusiness || isServiceRequestBusiness ? serviceCategoryVisual.icon : '🛠'}</Text>
                  <Text style={styles.emptyText}>
                    {isTechnologyBusiness
                      ? tr('technologyNoServices', activeLanguage === 'fr' ? 'Les services informatiques apparaitront ici une fois ajoutes.' : 'IT services will appear here once they are added.')
                      : isBeautyBusiness
                        ? tr('beautyNoServices', activeLanguage === 'fr' ? 'Les prestations beaute et mode apparaitront ici une fois ajoutees.' : 'Beauty and fashion services will appear here once they are added.')
                        : isHealthBusiness
                          ? tr('healthNoServices', activeLanguage === 'fr' ? 'Les prestations de sante apparaitront ici une fois ajoutees.' : 'Health services will appear here once they are added.')
                          : isServiceRequestBusiness
                            ? tr('serviceRequestNoServices', activeLanguage === 'fr' ? 'Les prestations de cette categorie apparaitront ici une fois ajoutees.' : 'Services in this category will appear here once they are added.')
                            : tr('noServiceAddHint', 'No service. Tap + Add.')}
                  </Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* GALLERY */}
        {activeTab === "gallery" && !useBeautyStyleExperience && (
          <View>
            {canEdit && (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>
                  {galleryImages.length} {tr('photoCountLabel', 'photos')}
                </Text>
                <TouchableOpacity
                  style={[styles.addSvcBtn, uploading && { opacity: 0.5 }]}
                  onPress={addGalleryImage}
                  disabled={uploading}
                >
                  <Text style={styles.addSvcText}>+ {tr('add', 'Ajouter')}</Text>
                </TouchableOpacity>
              </View>
            )}
            <View style={styles.galleryGrid}>
              {galleryImages.map((uri, i) => (
                <View key={i} style={styles.galleryItemWrapper}>
                  <TouchableOpacity activeOpacity={0.92} onPress={() => openGalleryViewer(i)}>
                    <Image
                      source={{ uri: imgUrl(uri) }}
                      style={styles.galleryImg}
                    />
                  </TouchableOpacity>
                  {canEdit && (
                    <>
                      <TouchableOpacity
                        style={styles.galleryEditBadge}
                        onPress={() => editGalleryImage(i)}
                      >
                        <Text style={{ fontSize: 10 }}>✏️</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.galleryDeleteBadge}
                        onPress={() =>
                          Alert.alert(tr('delete', 'Supprimer'), tr('deleteImageConfirm', 'Supprimer cette image ?'), [
                            { text: tr('cancelLabel', 'Annuler'), style: "cancel" },
                            {
                              text: tr('delete', 'Supprimer'),
                              style: "destructive",
                              onPress: () => {
                                const newGallery = galleryImages.filter(
                                  (_, idx) => idx !== i,
                                );
                                syncGallery(newGallery);
                              },
                            },
                          ])
                        }
                      >
                        <Text style={{ fontSize: 10 }}>🗑</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              ))}
              {galleryImages.length === 0 && (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyIcon}>🖼</Text>
                  <Text style={styles.emptyText}>
                    {tr('noImageAddHint', 'No image. Tap + Add.')}
                  </Text>
                </View>
              )}
            </View>
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* EDIT INFO MODAL */}
      <Modal
        visible={editInfoModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => { if (!editingSaving && !locatingEditAddress) setEditInfoModalVisible(false); }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
          keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
        >
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View style={styles.modalOverlay}>
              <TouchableWithoutFeedback onPress={() => {}}>
                <View style={profileStyles.profileEditorSheet}>
                  <View style={profileStyles.profileEditorHandle} />
                  <View style={profileStyles.profileEditorHeader}>
                    <View style={profileStyles.profileEditorHeading}>
                      <Text style={profileStyles.profileEditorEyebrow}>{activeLanguage === 'fr' ? 'PROFIL ENTREPRISE' : 'BUSINESS PROFILE'}</Text>
                      <Text style={profileStyles.profileEditorTitle}>{activeLanguage === 'fr' ? 'Modifier les informations' : 'Edit business details'}</Text>
                    </View>
                    <TouchableOpacity style={profileStyles.profileEditorClose} onPress={() => setEditInfoModalVisible(false)} disabled={editingSaving || locatingEditAddress} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Fermer' : 'Close'}>
                      <X size={20} color={profilePalette.text} />
                    </TouchableOpacity>
                  </View>

                  <ScrollView ref={profileEditorScrollRef} style={profileStyles.profileEditorScroll} contentContainerStyle={profileStyles.profileEditorContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
                    <View style={profileStyles.profileEditorSection}>
                      <Text style={profileStyles.profileSectionTitle}>{activeLanguage === 'fr' ? 'Identité' : 'Identity'}</Text>
                      <Text style={profileStyles.profileFieldLabel}>{activeLanguage === 'fr' ? 'Nom de l’entreprise' : 'Business name'}</Text>
                      <TextInput value={editName} onChangeText={setEditName} placeholder={activeLanguage === 'fr' ? 'Nom de l’entreprise' : 'Business name'} placeholderTextColor={profilePalette.textMuted} style={profileStyles.profileInput} accessibilityLabel={activeLanguage === 'fr' ? 'Nom de l’entreprise' : 'Business name'} />
                      <Text style={profileStyles.profileFieldLabel}>Description</Text>
                      <TextInput value={editDescription} onChangeText={setEditDescription} placeholder={activeLanguage === 'fr' ? 'Présentez votre entreprise' : 'Describe your business'} placeholderTextColor={profilePalette.textMuted} style={[profileStyles.profileInput, profileStyles.profileDescription]} multiline accessibilityLabel="Description" />
                    </View>

                    <View style={profileStyles.profileEditorSection}>
                      <Text style={profileStyles.profileSectionTitle}>Images</Text>
                      <View style={profileStyles.profileMediaRow}>
                        {[
                          { key: 'logo', label: 'Logo', uri: editLogo, setUri: setEditLogo },
                          { key: 'background', label: activeLanguage === 'fr' ? 'Image de fond' : 'Background image', uri: editBackgroundImage, setUri: setEditBackgroundImage },
                        ].map((media) => (
                          <TouchableOpacity key={media.key} style={profileStyles.profileMediaItem} onPress={async () => { const uri = await pickImage(tr); if (uri) media.setUri(uri); }} disabled={editingSaving} accessibilityRole="button" accessibilityLabel={`${activeLanguage === 'fr' ? 'Modifier' : 'Change'} ${media.label}`}>
                            <View style={profileStyles.profileMediaPreview}>
                              {media.uri ? <Image source={{ uri: imgUrl(media.uri) }} style={profileStyles.profileMediaImage} /> : <ImagePlus size={22} color={profilePalette.textMuted} />}
                            </View>
                            <View style={profileStyles.profileMediaCopy}>
                              <Text style={profileStyles.profileMediaLabel}>{media.label}</Text>
                              <Text style={profileStyles.profileMediaAction}>{activeLanguage === 'fr' ? 'Modifier' : 'Change'}</Text>
                            </View>
                            <Pencil size={15} color={profilePalette.textMuted} />
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>

                    <View style={profileStyles.profileEditorSection}>
                      <Text style={profileStyles.profileSectionTitle}>{activeLanguage === 'fr' ? 'Adresse et horaires' : 'Location and hours'}</Text>
                      <Text style={profileStyles.profileFieldLabel}>{activeLanguage === 'fr' ? 'Adresse' : 'Address'}</Text>
                      <TextInput value={editLocation} onChangeText={(value) => { setEditLocation(value); setEditCoordinates(null); }} editable={!locatingEditAddress} placeholder={activeLanguage === 'fr' ? 'Rue, ville, région, code postal' : 'Street, city, region, postal code'} placeholderTextColor={profilePalette.textMuted} style={profileStyles.profileInput} accessibilityLabel={activeLanguage === 'fr' ? 'Adresse' : 'Address'} />
                      <TouchableOpacity onPress={locateEditAddress} disabled={locatingEditAddress || editingSaving} style={profileStyles.profileLocateButton} accessibilityRole="button">
                        {locatingEditAddress ? <ActivityIndicator size="small" color={profileAccent} /> : <Search size={16} color={profileAccent} />}
                        <Text style={profileStyles.profileLocateText}>{locatingEditAddress ? (activeLanguage === 'fr' ? 'Recherche...' : 'Searching...') : (activeLanguage === 'fr' ? 'Localiser cette adresse' : 'Find this address')}</Text>
                      </TouchableOpacity>
                      {editCoordinates ? (
                        <View style={[profileStyles.profileLocationStatus, profileStyles.profileLocationSuccess]}><CheckCircle2 size={16} color={profileSuccess} /><Text style={profileStyles.profileLocationSuccessText}>{activeLanguage === 'fr' ? 'Adresse localisée' : 'Address located'}</Text></View>
                      ) : editLocation.trim() && (editLocation.trim() !== String(company?.location || '').trim() || !Number.isFinite(company?.latitude) || !Number.isFinite(company?.longitude)) ? (
                        <View style={profileStyles.profileLocationStatus}><AlertCircle size={16} color={profileWarning} /><Text style={profileStyles.profileLocationStatusText}>{activeLanguage === 'fr' ? 'Adresse non localisée. Les alertes de proximité ne sont pas disponibles.' : 'Address not located. Nearby alerts are unavailable.'}</Text></View>
                      ) : editLocation.trim() ? (
                        <View style={[profileStyles.profileLocationStatus, profileStyles.profileLocationSuccess]}><MapPin size={16} color={profileSuccess} /><Text style={profileStyles.profileLocationSuccessText}>{activeLanguage === 'fr' ? 'Adresse localisée' : 'Address located'}</Text></View>
                      ) : null}
                      <BusinessHoursEditor key={`${companyId}:${editInfoModalVisible}`} value={editOpeningHours} onChange={setEditOpeningHours} isFrench={activeLanguage === 'fr'} isDark={isDark} palette={profilePalette} accent={profileAccent} disabled={editingSaving || locatingEditAddress} />
                      <BusinessServiceAreaEditor
                        location={editLocationDetails}
                        onLocationChange={setEditLocationDetails}
                        serviceArea={editServiceArea}
                        onServiceAreaChange={setEditServiceArea}
                        businessTypeId={company?.businessTypeId || company?.categoryIds?.[0] || company?.categoryId}
                        isFrench={activeLanguage === 'fr'}
                        disabled={editingSaving || locatingEditAddress}
                        accentColor={profileAccent}
                        palette={profilePalette}
                      />
                    </View>

                    <View style={profileStyles.profileEditorSection}>
                      <Text style={profileStyles.profileSectionTitle}>Contact</Text>
                      <View style={profileStyles.profileContactCard}>
                        <View style={profileStyles.profileContactRow}>
                          <View style={profileStyles.profileContactIcon}><Phone size={18} color={profileAccent} /></View>
                          <View style={profileStyles.profileContactBody}>
                            <Text style={profileStyles.profileContactLabel}>{activeLanguage === 'fr' ? 'Téléphone professionnel' : 'Business phone'}</Text>
                            <TextInput value={editPhone} onChangeText={handleEditPhoneChange} placeholder="+1 817 555 0123" placeholderTextColor={profilePalette.textMuted} style={profileStyles.profileContactInput} keyboardType="number-pad" autoComplete="tel" autoCapitalize="none" autoCorrect={false} maxLength={15} accessibilityLabel={activeLanguage === 'fr' ? 'Téléphone professionnel' : 'Business phone'} />
                            {contactErrors.phone ? <Text style={[profileStyles.profileContactError, { color: isDark ? '#FF8A80' : '#B42318' }]} accessibilityRole="alert">{activeLanguage === 'fr' ? 'Saisissez un numéro avec au moins 6 chiffres.' : 'Enter a phone number with at least 6 digits.'}</Text> : null}
                          </View>
                        </View>
                        <View style={profileStyles.profileContactRow}>
                          <View style={profileStyles.profileContactIcon}><Mail size={18} color={profileAccent} /></View>
                          <View style={profileStyles.profileContactBody}>
                            <Text style={profileStyles.profileContactLabel}>{activeLanguage === 'fr' ? 'Email professionnel' : 'Business email'}</Text>
                            <TextInput value={editEmail} onChangeText={(value) => { setEditEmail(value); setContactErrors((current) => ({ ...current, email: undefined })); }} placeholder="contact@example.com" placeholderTextColor={profilePalette.textMuted} style={profileStyles.profileContactInput} keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} accessibilityLabel={activeLanguage === 'fr' ? 'Email professionnel' : 'Business email'} />
                            {contactErrors.email ? <Text style={[profileStyles.profileContactError, { color: isDark ? '#FF8A80' : '#B42318' }]} accessibilityRole="alert">{activeLanguage === 'fr' ? 'Saisissez une adresse email valide.' : 'Enter a valid email address.'}</Text> : null}
                          </View>
                        </View>
                        <View style={profileStyles.profileContactRow}>
                          <View style={profileStyles.profileContactIcon}><Globe size={18} color={profileAccent} /></View>
                          <View style={profileStyles.profileContactBody}>
                            <Text style={profileStyles.profileContactLabel}>{activeLanguage === 'fr' ? 'Site web' : 'Website'}</Text>
                            <TextInput value={editWebsite} onChangeText={setEditWebsite} placeholder="https://" placeholderTextColor={profilePalette.textMuted} style={profileStyles.profileContactInput} keyboardType="url" autoComplete="url" autoCapitalize="none" autoCorrect={false} accessibilityLabel={activeLanguage === 'fr' ? 'Site web' : 'Website'} />
                          </View>
                        </View>
                      </View>
                    </View>
                  </ScrollView>

                  <SafeAreaView edges={['bottom']} style={profileStyles.profileEditorFooter}>
                    <TouchableOpacity style={[profileStyles.profileSaveButton, (editingSaving || locatingEditAddress) && profileStyles.profileSaveDisabled]} onPress={saveInfoChanges} disabled={editingSaving || locatingEditAddress} accessibilityRole="button">
                      {editingSaving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={profileStyles.profileSaveText}>{activeLanguage === 'fr' ? 'Enregistrer les modifications' : 'Save changes'}</Text>}
                    </TouchableOpacity>
                  </SafeAreaView>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={galleryViewerVisible}
        animationType="fade"
        transparent={false}
        onRequestClose={() => setGalleryViewerVisible(false)}
      >
        <SafeAreaProvider>
        <View style={styles.galleryViewerRoot}>
          <SafeAreaView style={styles.galleryViewerHeader} edges={["top"]}>
            <TouchableOpacity
              style={styles.galleryViewerCloseBtn}
              onPress={() => setGalleryViewerVisible(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.galleryViewerCloseText}>{tr('close', 'Fermer')}</Text>
            </TouchableOpacity>
            <Text style={styles.galleryViewerCounter}>
              {galleryImages.length ? `${galleryViewerIndex + 1} / ${galleryImages.length}` : "0 / 0"}
            </Text>
          </SafeAreaView>

          <FlatList
            ref={galleryViewerRef}
            data={galleryImages}
            keyExtractor={(_, idx) => `viewer-${idx}`}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={galleryViewerIndex}
            getItemLayout={(_, index) => ({
              length: width,
              offset: width * index,
              index,
            })}
            onScrollToIndexFailed={(info) => {
              const fallbackOffset = Math.max(0, info?.index || 0) * width;
              requestAnimationFrame(() => {
                galleryViewerRef.current?.scrollToOffset({ offset: fallbackOffset, animated: false });
              });
            }}
            onMomentumScrollEnd={(e) => {
              const index = Math.round(e.nativeEvent.contentOffset.x / width);
              setGalleryViewerIndex(index);
            }}
            renderItem={({ item }) => (
              <View style={styles.galleryViewerSlide}>
                <Image source={{ uri: imgUrl(item) }} style={styles.galleryViewerImage} />
              </View>
            )}
          />
        </View>
        </SafeAreaProvider>
      </Modal>

      <Modal
        visible={carouselVideoLinkModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setCarouselVideoLinkModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
          keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
        >
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View style={styles.modalOverlay}>
              <TouchableWithoutFeedback onPress={() => {}}>
                <View style={styles.modalSheet}>
                  <View style={styles.handle} />
                  <Text style={styles.modalTitle}>{tr('addVideoLinkTitle', 'Ajouter un lien video')}</Text>
                  <TextInput
                    placeholder={tr('videoLinkPlaceholder', 'https://youtube.com/...')}
                    placeholderTextColor="#9CA3AF"
                    value={carouselVideoLinkInput}
                    onChangeText={setCarouselVideoLinkInput}
                    style={styles.input}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <TouchableOpacity style={styles.saveBtn} onPress={addCarouselVideoFromLink}>
                    <Text style={styles.saveBtnText}>{tr('addToCarousel', 'Ajouter au carousel')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setCarouselVideoLinkModalVisible(false)}
                    style={styles.cancelBtn}
                  >
                    <Text style={styles.cancelText}>{tr('cancelLabel', 'Annuler')}</Text>
                  </TouchableOpacity>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={sectorModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setSectorModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
          keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
        >
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View style={styles.modalOverlay}>
              <TouchableWithoutFeedback onPress={() => {}}>
                <View style={styles.modalSheet}>
                  <View style={styles.handle} />
                  <Text style={styles.modalTitle}>{tr('editSectorsTitle', 'Modifier les secteurs')}</Text>
                  <Text style={styles.sectorHint}>{tr('selectMultipleSectorsHint', 'Tu peux selectionner plusieurs secteurs.')}</Text>

                  <ScrollView showsVerticalScrollIndicator={false} style={styles.sectorList}>
                    <View style={styles.sectorGrid}>
                      {localizedCategories.map((cat) => {
                        const selected = selectedCategoryIds.includes(cat.id);
                        return (
                          <TouchableOpacity
                            key={cat.id}
                            style={[styles.sectorChip, selected && styles.sectorChipSelected]}
                            onPress={() => toggleSector(cat.id)}
                            activeOpacity={0.85}
                          >
                            <Text style={styles.sectorChipIcon}>{cat.icon}</Text>
                            <Text style={[styles.sectorChipText, selected && styles.sectorChipTextSelected]} numberOfLines={2}>
                              {cat.label}
                            </Text>
                            {selected && <Text style={styles.sectorChipCheck}>✓</Text>}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>

                  <TouchableOpacity
                    style={[styles.saveBtn, savingCategories && { opacity: 0.6 }]}
                    onPress={saveSectors}
                    disabled={savingCategories}
                  >
                    {savingCategories ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.saveBtnText}>{tr('saveSectors', 'Enregistrer les secteurs')}</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity onPress={() => setSectorModalVisible(false)} style={styles.cancelBtn}>
                    <Text style={styles.cancelText}>{tr('cancelLabel', 'Annuler')}</Text>
                  </TouchableOpacity>
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={designModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setDesignModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, styles.designModalSheet]}>
            <View style={styles.handle} />
            <Text style={styles.modalTitle}>
              {activeLanguage === 'fr' ? 'Style de la vitrine' : 'Storefront design'}
            </Text>
            <Text style={styles.sectorHint}>
              {activeLanguage === 'fr'
                ? 'Prévisualise et applique une direction visuelle à cette entreprise.'
                : 'Preview and apply a visual direction to this business.'}
            </Text>
            <ScrollView style={styles.designModalScroll} contentContainerStyle={styles.designModalScrollContent} showsVerticalScrollIndicator={false}>
              <CompanyDesignPicker
                selectedId={selectedDesignPresetId}
                recommendedId={recommendBusinessDesignPresetId(primaryCategoryId)}
                onSelect={setSelectedDesignPresetId}
                language={activeLanguage}
                companyName={company?.name}
                description={company?.description}
                location={company?.location}
                categoryIcon={categoryVisual.icon}
                categoryVisual={getCompanyCategoryVisual(
                  primaryCategoryId,
                  localizedCategories,
                  tr('sectorsLabel', 'Business'),
                  'signature',
                )}
              />
              <View style={styles.storefrontStructureSection}>
                <Text style={styles.storefrontStructureTitle}>
                  {activeLanguage === 'fr' ? 'Structure de la vitrine' : 'Storefront structure'}
                </Text>
                <BusinessExperiencePicker
                  value={selectedBusinessExperience || company?.businessExperience || createBusinessExperience(recommendBusinessLayout(primaryCategoryId), activeLanguage)}
                  onChange={setSelectedBusinessExperience}
                  language={activeLanguage}
                />
              </View>
            </ScrollView>
            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: categoryVisual.accent }, savingDesignPreset && { opacity: 0.6 }]}
              onPress={saveDesignPreset}
              disabled={savingDesignPreset}
            >
              {savingDesignPreset
                ? <ActivityIndicator color="#FFFFFF" />
                : <Text style={styles.saveBtnText}>{activeLanguage === 'fr' ? 'Appliquer le style' : 'Apply style'}</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setDesignModalVisible(false)} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>{tr('cancelLabel', 'Cancel')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>







      {/* MODAL SERVICE AVEC DESCRIPTION */}
      <Modal visible={modalVisible} animationType="slide" transparent>
  <KeyboardAvoidingView
    behavior={Platform.OS === "ios" ? "padding" : "height"}
    style={styles.modalOverlay}
    keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
  >
    <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
      <View style={styles.modalOverlay}>
        <TouchableWithoutFeedback onPress={() => {}}>
          <View style={styles.modalSheet}>
            <View style={styles.handle} />
            
            <ScrollView 
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 40 }}
            >
              <View style={styles.modalTitleRow}>
                <Text style={styles.modalTitle}>
                  {editMode === "add"
                    ? tr('newServiceTitle', 'Nouveau service')
                    : tr('editServiceTitle', 'Modifier le service')}
                </Text>
                {editMode === "edit" && selectedService && (
                  <TouchableOpacity
                    style={styles.modalDeleteBtn}
                    onPress={() => {
                      setModalVisible(false);
                      setTimeout(
                        () => deleteService(selectedService._id),
                        300,
                      );
                    }}
                  >
                    <Text style={styles.modalDeleteText}>🗑 {tr('delete', 'Supprimer')}</Text>
                  </TouchableOpacity>
                )}
              </View>

              {isVehicleRentalBusiness ? (
                <View style={styles.servicePreviewCard}>
                  <Text style={styles.servicePreviewEyebrow}>{activeLanguage === 'fr' ? 'Aperçu client' : 'Client preview'}</Text>
                  <Text style={styles.servicePreviewName} numberOfLines={2}>
                    {getVehicleRentalDisplayName({ brand: svcBrand, name: svcName })
                      || (activeLanguage === 'fr' ? 'Nom du véhicule' : 'Vehicle name')}
                  </Text>
                  <View style={styles.servicePreviewRow}>
                    <Text style={styles.servicePreviewPrice}>
                      {svcPrice.trim() && !Number.isNaN(parseFloat(svcPrice))
                        ? `$${parseFloat(svcPrice).toFixed(2)} ${svcPriceUnit === 'week' ? (activeLanguage === 'fr' ? '/ semaine' : '/ week') : svcPriceUnit === 'month' ? (activeLanguage === 'fr' ? '/ mois' : '/ month') : (activeLanguage === 'fr' ? '/ jour' : '/ day')}`
                        : (activeLanguage === 'fr' ? 'Prix sur demande' : 'Price on request')}
                    </Text>
                    <Text style={styles.servicePreviewMeta} numberOfLines={1}>
                      {[
                        svcSeats.trim() ? `${svcSeats.trim()} ${activeLanguage === 'fr' ? 'places' : 'seats'}` : '',
                        svcTransmission.trim(),
                        svcFuelType.trim(),
                        svcEngine.trim(),
                      ].filter(Boolean).join(' · ') || (activeLanguage === 'fr' ? 'Détails à compléter' : 'Details to complete')}
                    </Text>
                  </View>
                </View>
              ) : null}

              <Text style={styles.serviceSectionLabel}>{activeLanguage === 'fr' ? 'Photo et vidéo' : 'Photo and video'}</Text>
              <View style={styles.serviceGallery}>
                {svcImages.map((uri, index) => (
                  <View key={`${uri}-${index}`} style={styles.serviceGalleryItem}>
                    <TouchableOpacity onPress={() => makeServiceCover(index)} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Définir comme couverture' : 'Set as cover'}>
                      <Image source={{ uri: imgUrl(uri) }} style={styles.serviceGalleryImage} />
                    </TouchableOpacity>
                    {index === 0 ? (
                      <View style={styles.serviceGalleryCover}>
                        <Text style={styles.serviceGalleryCoverText}>{activeLanguage === 'fr' ? 'Couverture' : 'Cover'}</Text>
                      </View>
                    ) : null}
                    <TouchableOpacity style={styles.serviceGalleryRemove} onPress={() => removeServiceImage(index)} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Retirer la photo' : 'Remove photo'}>
                      <Text style={styles.serviceGalleryRemoveText}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ))}
                {svcImages.length < MAX_SERVICE_IMAGES ? (
                  <TouchableOpacity
                    style={[styles.serviceGalleryAdd, !svcImages.length && styles.serviceGalleryAddWide]}
                    onPress={pickServiceImages}
                    accessibilityRole="button"
                  >
                    <ImagePlus size={16} color="#7C3AED" />
                    <Text style={styles.serviceGalleryAddText}>
                      {svcImages.length
                        ? (activeLanguage === 'fr' ? 'Ajouter' : 'Add')
                        : tr('chooseImages', activeLanguage === 'fr' ? 'Choisir des images' : 'Choose images')}
                    </Text>
                    <Text style={styles.serviceGalleryAddCount}>{svcImages.length}/{MAX_SERVICE_IMAGES}</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.serviceGalleryMax}>{MAX_SERVICE_IMAGES}/{MAX_SERVICE_IMAGES}</Text>
                )}
              </View>
              <Text style={styles.serviceGalleryHint}>
                {activeLanguage === 'fr'
                  ? 'Touchez une photo pour la mettre en couverture.'
                  : 'Tap a photo to make it the cover.'}
              </Text>

              {svcVideo ? (
                <View style={styles.videoPreviewCard}>
                  <Text style={styles.videoPreviewTitle}>🎬 {serviceModalUi.videoSelected}</Text>
                  <Text style={styles.videoPreviewSubtitle} numberOfLines={1}>
                    {isLocalAssetUri(svcVideo)
                      ? (svcVideo.split('/').pop() || 'video.mp4')
                      : svcVideo}
                  </Text>
                  <View style={styles.videoPreviewActions}>
                    <TouchableOpacity style={styles.secondaryPickBtn} onPress={pickServiceVideo}>
                      <Text style={styles.secondaryPickBtnText}>{serviceModalUi.changeLabel}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.secondaryPickBtnDanger} onPress={() => setSvcVideo("")}>
                      <Text style={styles.secondaryPickBtnText}>{serviceModalUi.removeLabel}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.pickBtnSecondary}
                  onPress={pickServiceVideo}
                >
                  <Text style={styles.pickBtnSecondaryText}>🎬 {tr('addVideo', 'Add video')}</Text>
                </TouchableOpacity>
              )}

              <TextInput
                placeholder={tr('videoLinkPlaceholder', 'Lien video (YouTube, Vimeo, mp4...)')}
                placeholderTextColor="#aaa"
                value={svcVideo}
                onChangeText={setSvcVideo}
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.serviceSectionLabel}>{activeLanguage === 'fr' ? 'Informations' : 'Information'}</Text>
              <TextInput
                placeholder={isVehicleRentalBusiness
                  ? (activeLanguage === 'fr' ? 'Nom du véhicule ou de l’offre' : 'Vehicle or rental offer name')
                  : isTechnologyBusiness
                  ? tr('technologyServiceNamePlaceholder', activeLanguage === 'fr' ? 'Nom de la prestation ou solution IT' : 'IT service or solution name')
                  : isBeautyBusiness
                    ? tr('beautyServiceNamePlaceholder', activeLanguage === 'fr' ? 'Nom de la prestation beaute ou mode' : 'Beauty or fashion service name')
                    : isHealthBusiness
                      ? tr('healthServiceNamePlaceholder', activeLanguage === 'fr' ? 'Nom du service ou de la consultation' : 'Service or consultation name')
                      : isServiceRequestBusiness
                        ? tr('serviceRequestNamePlaceholder', activeLanguage === 'fr' ? 'Nom du service ou de la prestation' : 'Service or offering name')
                        : tr('serviceNamePlaceholder', 'Nom du service')}
                placeholderTextColor="#aaa"
                value={svcName}
                onChangeText={setSvcName}
                style={styles.input}
                returnKeyType="next"
                onSubmitEditing={() => priceRef.current?.focus()}
                blurOnSubmit={false}
              />
              
              <TextInput
                ref={priceRef}
                placeholder={isVehicleRentalBusiness
                  ? (activeLanguage === 'fr' ? 'Tarif (ex. 120.00)' : 'Rate (e.g. 120.00)')
                  : isTechnologyBusiness
                  ? tr('technologyPricePlaceholder', activeLanguage === 'fr' ? 'Tarif (laisser vide pour un devis)' : 'Price (leave blank for a quote)')
                  : isHealthBusiness
                    ? tr('healthPricePlaceholder', activeLanguage === 'fr' ? 'Prix de la consultation (0 si a confirmer)' : 'Consultation price (0 if to be confirmed)')
                    : tr('pricePlaceholderSimple', 'Price (e.g. 12.00)')}
                placeholderTextColor="#aaa"
                value={svcPrice}
                onChangeText={setSvcPrice}
                keyboardType="decimal-pad"
                style={styles.input}
                returnKeyType="next"
                onSubmitEditing={() => descriptionRef.current?.focus()}
                blurOnSubmit={false}
              />

              {isVehicleRentalBusiness ? (
                <View style={styles.priceUnitField}>
                  <Text style={styles.vehicleDetailsHeading}>{activeLanguage === 'fr' ? 'Prix facturé' : 'Price charged'}</Text>
                  <View style={styles.serviceCategoryChoices}>
                    {[
                      { id: 'day', fr: 'Par jour', en: 'Per day' },
                      { id: 'week', fr: 'Par semaine', en: 'Per week' },
                      { id: 'month', fr: 'Par mois', en: 'Per month' },
                    ].map((unit) => {
                      const selected = svcPriceUnit === unit.id;
                      return (
                        <TouchableOpacity
                          key={unit.id}
                          style={[styles.serviceCategoryChip, selected && styles.serviceCategoryChipSelected]}
                          onPress={() => setSvcPriceUnit(unit.id)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                        >
                          <Text style={[styles.serviceCategoryChipText, selected && styles.serviceCategoryChipTextSelected]}>
                            {activeLanguage === 'fr' ? unit.fr : unit.en}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {isVehicleRentalBusiness ? (
                <View style={styles.vehicleDetailsEditor}>
                  <Text style={styles.vehicleDetailsHeading}>{activeLanguage === 'fr' ? 'Détails du véhicule' : 'Vehicle details'}</Text>
                  <View style={styles.vehicleDetailsRow}>
                    <TextInput placeholder={activeLanguage === 'fr' ? 'Marque' : 'Brand'} placeholderTextColor="#8A938D" value={svcBrand} onChangeText={setSvcBrand} style={[styles.input, styles.vehicleDetailsInput]} />
                    <TextInput placeholder={activeLanguage === 'fr' ? 'Type (SUV, berline...)' : 'Type (SUV, sedan...)'} placeholderTextColor="#8A938D" value={svcVehicleType} onChangeText={setSvcVehicleType} style={[styles.input, styles.vehicleDetailsInput]} />
                  </View>
                  <View style={styles.vehicleDetailsRow}>
                    <TextInput placeholder={activeLanguage === 'fr' ? 'Boîte' : 'Transmission'} placeholderTextColor="#8A938D" value={svcTransmission} onChangeText={setSvcTransmission} style={[styles.input, styles.vehicleDetailsInput]} />
                    <TextInput placeholder={activeLanguage === 'fr' ? 'Carburant' : 'Fuel'} placeholderTextColor="#8A938D" value={svcFuelType} onChangeText={setSvcFuelType} style={[styles.input, styles.vehicleDetailsInput]} />
                  </View>
                  <View style={styles.vehicleDetailsRow}>
                    <TextInput placeholder={activeLanguage === 'fr' ? 'Places' : 'Seats'} placeholderTextColor="#8A938D" value={svcSeats} onChangeText={setSvcSeats} keyboardType="number-pad" style={[styles.input, styles.vehicleDetailsInput]} />
                    <TextInput placeholder={activeLanguage === 'fr' ? 'Bagages' : 'Bags'} placeholderTextColor="#8A938D" value={svcLuggage} onChangeText={setSvcLuggage} keyboardType="number-pad" style={[styles.input, styles.vehicleDetailsInput]} />
                  </View>
                  <View style={styles.vehicleDetailsRow}>
                    <TextInput placeholder={activeLanguage === 'fr' ? 'Moteur (ex. 2.0L)' : 'Engine (e.g. 2.0L)'} placeholderTextColor="#8A938D" value={svcEngine} onChangeText={setSvcEngine} style={[styles.input, styles.vehicleDetailsInput]} />
                    <TextInput placeholder={activeLanguage === 'fr' ? 'Coffre (ex. 473L)' : 'Trunk capacity (e.g. 473L)'} placeholderTextColor="#8A938D" value={svcTrunkCapacity} onChangeText={setSvcTrunkCapacity} style={[styles.input, styles.vehicleDetailsInput]} />
                  </View>
                  <TextInput placeholder={activeLanguage === 'fr' ? 'Consommation (ex. 32 MPG combiné)' : 'Fuel economy (e.g. 32 MPG combined)'} placeholderTextColor="#8A938D" value={svcFuelEconomy} onChangeText={setSvcFuelEconomy} style={styles.input} />
                  <TextInput placeholder={activeLanguage === 'fr' ? 'Équipements (séparés par des virgules)' : 'Features (comma separated)'} placeholderTextColor="#8A938D" value={svcFeatures} onChangeText={setSvcFeatures} style={styles.input} />
                </View>
              ) : null}

              {serviceCategories.length ? (
                <View style={styles.serviceCategoryField}>
                  <Text style={styles.serviceCategoryLabel}>{activeLanguage === 'fr' ? 'Catégorie de la prestation' : 'Service category'}</Text>
                  <View style={styles.serviceCategoryChoices}>
                    {serviceCategories.map((category) => {
                      const selected = svcCategoryId === category.id;
                      const label = activeLanguage === 'fr' ? (category.fr || category.en) : (category.en || category.fr);
                      return (
                        <TouchableOpacity
                          key={category.id}
                          style={[styles.serviceCategoryChip, selected && styles.serviceCategoryChipSelected]}
                          onPress={() => setSvcCategoryId(category.id)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                        >
                          <Text style={[styles.serviceCategoryChipText, selected && styles.serviceCategoryChipTextSelected]}>{label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <TextInput
                ref={descriptionRef}
                placeholder={isTechnologyBusiness
                  ? tr('technologyDescriptionPlaceholder', activeLanguage === 'fr' ? 'Precisez le besoin, les plateformes, les livrables et le support.' : 'Describe the need, platforms, deliverables and support.')
                  : isBeautyBusiness
                    ? tr('beautyDescriptionPlaceholder', activeLanguage === 'fr' ? 'Precisez le type de prestation, les options et les marques concernees.' : 'Describe the service, options and relevant brands.')
                    : isHealthBusiness
                      ? tr('healthDescriptionPlaceholder', activeLanguage === 'fr' ? 'Decrivez le service, la specialite et les modalites. N’ajoutez pas de donnees medicales personnelles.' : 'Describe the service, specialty and appointment details. Do not include personal health information.')
                      : isServiceRequestBusiness
                        ? tr('serviceRequestDescriptionPlaceholder', activeLanguage === 'fr' ? 'Precisez le contenu, les modalites et ce qui est inclus.' : 'Describe what is included and how the service works.')
                        : tr('serviceDescriptionOptional', 'Service description (optional)')}
                placeholderTextColor="#aaa"
                value={svcDescription}
                onChangeText={setSvcDescription}
                style={[styles.input, styles.textArea]}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                returnKeyType="done"
                onSubmitEditing={saveService}
                blurOnSubmit={true}
              />

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                onPress={saveService}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveBtnText}>{tr('save', 'Enregistrer')}</Text>
                )}
              </TouchableOpacity>
              
              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setModalVisible(false);
                }}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelText}>{tr('cancelLabel', 'Annuler')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </TouchableWithoutFeedback>
      </View>
    </TouchableWithoutFeedback>
  </KeyboardAvoidingView>
</Modal>
      {/* ── Auth Prompt Modal ──────────────────────────────────────────── */}
      <AuthPromptModal
        visible={showAuthPrompt}
        onClose={() => setShowAuthPrompt(false)}
        onSignIn={() => { setShowAuthPrompt(false); navigation.navigate('Login'); }}
        onSignUp={() => { setShowAuthPrompt(false); navigation.navigate('Register'); }}
        onContinueAsGuest={() => setShowAuthPrompt(false)}
      />
    </View>
  );
}

// ─── styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F6F6F9" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24 },
  loadErrorTitle: { color: "#19171D", fontSize: 16, fontWeight: "700", textAlign: "center" },
  loadErrorText: { color: "#68636F", fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 6 },
  loadErrorButton: { marginTop: 14, minHeight: 44, paddingHorizontal: 22, borderRadius: 10, backgroundColor: PURPLE, alignItems: "center", justifyContent: "center" },
  loadErrorButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },

  uploadOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.6)",
    zIndex: 999,
    justifyContent: "center",
    alignItems: "center",
  },
  uploadText: { color: "#fff", marginTop: 12, fontWeight: "600", fontSize: 15 },

  header: {
    backgroundColor: PURPLE,
    paddingBottom: 14,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.25,
        shadowOffset: { width: 0, height: 6 },
        shadowRadius: 12,
      },
      android: { elevation: 8 },
    }),
  },
  // paddingBottom here used to be 0, so no padding showed under the buttons.
  beautyHeaderOverlay: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30, paddingBottom: 16, shadowOpacity: 0, elevation: 0 },
  beautyHeaderIconBtn: { backgroundColor: 'rgba(0,0,0,0.3)', borderRadius: 20 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  headerCenter: { flex: 1, alignItems: "center", paddingHorizontal: 8 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerTitle: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "700",
    maxWidth: 200,
  },
  headerStatusBadge: {
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  headerStatusBadgeDraft: {
    backgroundColor: 'rgba(254, 243, 199, 0.94)',
    borderColor: 'rgba(217, 119, 6, 0.28)',
  },
  headerStatusBadgeValidated: {
    backgroundColor: 'rgba(220, 252, 231, 0.94)',
    borderColor: 'rgba(34, 197, 94, 0.26)',
  },
  headerStatusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  headerStatusBadgeTextDraft: {
    color: '#92400E',
  },
  headerStatusBadgeTextValidated: {
    color: '#166534',
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.18)",
    justifyContent: "center",
    alignItems: "center",
  },
  iconText: { color: "#fff", fontSize: 20, fontWeight: "bold" },

  setupCard: {
    marginHorizontal: 16,
    marginTop: 18,
    padding: 18,
    borderRadius: 24,
    backgroundColor: '#FFF9F1',
    borderWidth: 1,
    borderColor: '#F6D9AE',
    shadowColor: '#A16207',
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 18,
    elevation: 4,
  },
  setupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  setupHeaderCopy: { flex: 1 },
  setupEyebrow: {
    color: '#B45309',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 6,
  },
  setupTitle: {
    color: '#1F2937',
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 6,
  },
  setupSubtitle: {
    color: '#6B7280',
    fontSize: 13,
    lineHeight: 19,
  },
  setupStatusBadge: {
    minWidth: 72,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: '#FFF1D6',
    alignItems: 'center',
  },
  setupStatusBadgeReady: {
    backgroundColor: '#DCFCE7',
  },
  setupStatusValue: {
    color: '#111827',
    fontSize: 18,
    fontWeight: '800',
  },
  setupStatusLabel: {
    color: '#6B7280',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  setupProgressTrack: {
    height: 10,
    borderRadius: 999,
    backgroundColor: '#F3E8D0',
    marginTop: 18,
    overflow: 'hidden',
  },
  setupProgressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#F59E0B',
  },
  setupStepsList: {
    marginTop: 16,
    gap: 12,
  },
  setupStepCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F3E8D0',
    gap: 12,
  },
  setupStepCardSoft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: 20,
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#F4E7CC',
    gap: 12,
  },
  setupStepIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  setupStepIconWrapSoft: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#F9EFD8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  setupStepIcon: { fontSize: 18 },
  setupStepCopy: { flex: 1 },
  setupStepTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  setupStepTitle: {
    flex: 1,
    color: '#111827',
    fontSize: 15,
    fontWeight: '700',
  },
  setupRequiredPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#FDE68A',
  },
  setupRequiredPillText: {
    color: '#92400E',
    fontSize: 10,
    fontWeight: '800',
  },
  setupRecommendedPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#E5E7EB',
  },
  setupRecommendedPillText: {
    color: '#4B5563',
    fontSize: 10,
    fontWeight: '800',
  },
  setupStepDescription: {
    color: '#6B7280',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 5,
  },
  setupStepMeta: {
    color: '#B45309',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 8,
  },
  setupStepMetaDone: {
    color: GREEN,
  },
  setupStepArrow: {
    color: '#B45309',
    fontSize: 24,
    fontWeight: '400',
    marginTop: 6,
  },
  setupStepArrowDone: {
    color: GREEN,
    fontWeight: '800',
  },
  setupPrimaryBtn: {
    marginTop: 18,
    backgroundColor: '#19151D',
    borderRadius: 18,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setupPrimaryBtnDisabled: {
    backgroundColor: '#9CA3AF',
  },
  setupPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  setupFooterHint: {
    marginTop: 10,
    color: '#6B7280',
    fontSize: 12,
    lineHeight: 17,
  },
  setupSuccessBanner: {
    marginHorizontal: 16,
    marginTop: 18,
    padding: 16,
    borderRadius: 20,
    backgroundColor: '#ECFDF3',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  setupSuccessIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: GREEN,
    color: '#fff',
    textAlign: 'center',
    lineHeight: 34,
    fontWeight: '800',
    overflow: 'hidden',
  },
  setupSuccessCopy: { flex: 1 },
  setupSuccessTitle: {
    color: '#065F46',
    fontSize: 15,
    fontWeight: '800',
  },
  setupSuccessBody: {
    color: '#047857',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },

  // Info Section
  infoSection: {
    backgroundColor: "rgba(139, 47, 201, 0.08)",
    borderLeftWidth: 4,
    borderLeftColor: PURPLE,
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  infoIcon: {
    fontSize: 18,
    width: 24,
  },
  infoText: {
    fontSize: 13,
    fontWeight: "500",
    color: "#333",
    flex: 1,
  },

  infoSectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 8,
  },
  infoSectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: PURPLE,
  },
  editInfoBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "rgba(139, 47, 201, 0.1)",
    borderWidth: 1,
    borderColor: PURPLE,
  },
  editInfoBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: PURPLE,
  },
  profileEditBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, marginHorizontal: 16, marginVertical: 12 },
  profileEditorSheet: { height: '90%', maxHeight: '96%', backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  profileEditorHandle: { width: 36, height: 4, backgroundColor: '#D5DED9', borderRadius: 2, alignSelf: 'center', marginTop: 10 },
  profileEditorHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 22, paddingTop: 18, paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: '#EDF1EE' },
  profileEditorHeading: { flex: 1, paddingRight: 12 },
  profileEditorEyebrow: { fontSize: 10, fontWeight: '800', color: '#608074', marginBottom: 5 },
  profileEditorTitle: { fontSize: 21, lineHeight: 27, fontWeight: '800', color: '#1C2A24' },
  profileEditorClose: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F5F2' },
  profileEditorScroll: { flex: 1 },
  profileEditorContent: { paddingHorizontal: 22, paddingBottom: 28 },
  profileEditorSection: { paddingTop: 22 },
  profileSectionTitle: { fontSize: 15, fontWeight: '800', color: '#20322A', marginBottom: 15 },
  profileFieldLabel: { fontSize: 12, fontWeight: '700', color: '#53645B', marginBottom: 7 },
  profileInput: { minHeight: 48, borderWidth: 1, borderColor: '#DDE6E0', borderRadius: 8, paddingHorizontal: 13, paddingVertical: 12, marginBottom: 16, fontSize: 15, color: '#1E3027', backgroundColor: '#FAFCFA' },
  profileDescription: { minHeight: 100, textAlignVertical: 'top' },
  profileContactCard: { gap: 10, marginTop: 2, marginBottom: 4, padding: 12, borderWidth: 1, borderRadius: 18 },
  profileContactRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderRadius: 14 },
  profileContactIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  profileContactBody: { flex: 1, minWidth: 0, gap: 3 },
  profileContactLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.2 },
  profileContactInput: { minHeight: 26, paddingHorizontal: 0, paddingVertical: 2, marginBottom: 0, borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent', fontSize: 15 },
  profileContactError: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  profileMediaRow: { gap: 9 },
  profileMediaItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderWidth: 1, borderColor: '#E4ECE6', borderRadius: 8 },
  profileMediaPreview: { width: 52, height: 52, borderRadius: 6, backgroundColor: '#EDF4EF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  profileMediaImage: { width: '100%', height: '100%' },
  profileMediaCopy: { flex: 1, gap: 3 },
  profileMediaLabel: { fontSize: 13, fontWeight: '700', color: '#24352C' },
  profileMediaAction: { fontSize: 12, color: '#688076' },
  profileLocateButton: { minHeight: 42, flexDirection: 'row', gap: 8, alignItems: 'center', alignSelf: 'flex-start', marginTop: -7, marginBottom: 10, paddingRight: 10 },
  profileLocateText: { color: GOON_DESIGN_TOKENS.color.brand, fontSize: 13, fontWeight: '700' },
  profileLocationStatus: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 11, backgroundColor: '#FFF7E9', borderRadius: 8, marginBottom: 16 },
  profileLocationStatusText: { flex: 1, color: '#80571F', fontSize: 12, lineHeight: 18 },
  profileLocationSuccess: { backgroundColor: '#EDF7F1' },
  profileLocationSuccessText: { flex: 1, color: '#176B55', fontSize: 12, lineHeight: 18, fontWeight: '600' },
  profileEditorFooter: { paddingHorizontal: 22, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#E8EFEB', backgroundColor: '#FFFFFF' },
  profileSaveButton: { minHeight: 50, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: GOON_DESIGN_TOKENS.color.brand, alignItems: 'center', justifyContent: 'center', marginBottom: 10, paddingHorizontal: 14 },
  profileSaveDisabled: { opacity: 0.55 },
  profileSaveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', textAlign: 'center' },

  carouselLabel: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    gap: 8,
  },
  carouselLabelText: { fontSize: 14, color: "#555", fontWeight: "600" },
  carouselCounter: { fontSize: 13, color: PURPLE, fontWeight: "700" },
  carouselImg: {
    paddingLeft: 16,
    paddingRight: 16,
    borderRadius: 16,
    width,
    height: 230,
    resizeMode: "cover",
    paddingTop: 20,
  },
  carouselMediaVideoWrap: {
    width,
    height: 230,
    paddingLeft: 16,
    paddingRight: 16,
  },
  carouselMediaVideo: {
    flex: 1,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#000",
  },
  carouselVideoPill: {
    position: "absolute",
    bottom: 12,
    left: 24,
    backgroundColor: "rgba(0,0,0,0.7)",
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  carouselVideoPillText: {
    color: "#fff",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  emptyCarousel: {
    width,
    height: 160,
    backgroundColor: PURPLE_LIGHT,
    justifyContent: "center",
    alignItems: "center",
  },
  emptyCarouselText: { color: "#888", fontSize: 14 },

  editImgBtn: {
    position: "absolute",
    top: 10,
    right: 10,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 20,
    width: 38,
    height: 38,
    justifyContent: "center",
    alignItems: "center",
  },
  editImgIcon: { fontSize: 16 },
  deleteImgBtn: {
    position: "absolute",
    top: 10,
    right: 56,
    backgroundColor: "rgba(239,68,68,0.85)",
    borderRadius: 20,
    width: 38,
    height: 38,
    justifyContent: "center",
    alignItems: "center",
  },
  deleteImgIcon: { fontSize: 16 },

  dots: { flexDirection: "row", justifyContent: "center", marginVertical: 10 },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: PURPLE_MID,
    marginHorizontal: 3,
  },
  dotActive: { width: 20, backgroundColor: PURPLE, borderRadius: 3 },

  addImgBtn: {
    backgroundColor: PURPLE,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: "center",
  },
  addImgText: { color: "#fff", fontWeight: "700", fontSize: 14 },

  quickActionsRow: {
    flexDirection: "row",
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: "wrap",
    paddingHorizontal: 16,
    marginTop: 12,
    marginBottom: 12,
  },
  quickActionBtn: {
    width: '48%',
    minHeight: 46,
    flexDirection: 'row',
    backgroundColor: "#F3EEFF",
    borderWidth: 1,
    borderColor: "#D8CCFF",
    borderRadius: 11,
    alignItems: "center",
    justifyContent: 'flex-start',
    gap: 8,
    paddingHorizontal: 6,
    paddingVertical: 9,
  },
  quickActionBtnPrimary: { paddingHorizontal: 11 },
  quickActionText: {
    color: PURPLE,
    fontWeight: "700",
    fontSize: 11,
    lineHeight: 15,
    flexShrink: 1,
  },
  quickActionTextPrimary: { color: '#FFFFFF', fontWeight: '800' },
  sectorBadgeLabel: { flexDirection: 'row', alignItems: 'center', gap: 5, marginRight: 2, paddingHorizontal: 2 },
  sectorBadgeLabelText: { fontSize: 10, fontWeight: '700' },
  sectorBadgeWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  sectorBadge: {
    backgroundColor: "#F3EEFF",
    borderWidth: 1,
    borderColor: "#DDD6FE",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: "60%",
  },
  sectorBadgeText: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: "700",
  },

  tabRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 20,
    gap: 10,
  },
  restaurantTabRow: { flexWrap: 'wrap', gap: 8 },
  restaurantTab: {
    flex: 0,
    width: '48%',
    minHeight: 50,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  restaurantTabText: { color: '#A8A1AA', fontSize: 12, paddingHorizontal: 0, fontWeight: '700', flexShrink: 1 },
  tab: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: "#fff",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "transparent",
  },
  tabActive: { backgroundColor: PURPLE },
  tabActiveOutline: { borderColor: PURPLE, backgroundColor: "#fff" },
  tabText: { fontWeight: "700", fontSize: 14, color: "#888" },
  tabTextActive: { color: "#fff" },
  tabTextOutline: { color: PURPLE },

  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: "#333" },
  restaurantMenuSection: { marginHorizontal: 14, marginBottom: 36, padding: 16, borderRadius: 16, backgroundColor: '#100D13', borderWidth: 1, borderColor: '#302B35' },
  beautyAdminPanel: { marginHorizontal: 14, marginBottom: 36, padding: 16, borderRadius: 14, borderWidth: 1 },
  beautyAdminHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 },
  beautyAdminHeading: { flex: 1 },
  beautyAdminEyebrow: { fontSize: 9, fontWeight: '800' },
  beautyAdminTitle: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  beautyAdminMeta: { fontSize: 11, marginTop: 3 },
  beautyAddButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 9 },
  beautyAddButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  beautyAgendaButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, marginBottom: 12, borderRadius: 10, borderWidth: 1 },
  beautyAgendaCopy: { flex: 1 },
  beautyAgendaTitle: { fontSize: 12, fontWeight: '800' },
  beautyAgendaSubtitle: { fontSize: 10, marginTop: 3 },
  beautyAgendaArrow: { fontSize: 23, lineHeight: 25 },
  beautyServiceCard: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 92, padding: 10, marginTop: 8, borderRadius: 10, borderWidth: 1 },
  beautyServiceImage: { width: 68, height: 72, borderRadius: 8, backgroundColor: '#242029' },
  beautyServiceImageFallback: { width: 68, height: 72, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  beautyServiceCopy: { flex: 1 },
  beautyServiceName: { fontSize: 12, fontWeight: '800' },
  beautyServiceDescription: { fontSize: 10, lineHeight: 14, marginTop: 3 },
  beautyServicePrice: { fontSize: 11, fontWeight: '800', marginTop: 5 },
  beautyServiceActions: { gap: 6 },
  beautyIconButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  beautyEmptyState: { minHeight: 150, alignItems: 'center', justifyContent: 'center', gap: 9, padding: 18, marginTop: 8, borderRadius: 10, borderWidth: 1 },
  beautyEmptyTitle: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  restaurantMenuHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  restaurantMenuHeading: { flex: 1 },
  restaurantMenuEyebrow: { color: '#FF8298', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  restaurantMenuTitle: { color: '#F8F5F7', fontSize: 18, fontWeight: '800', marginTop: 4 },
  restaurantAddButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 11, borderRadius: 8, backgroundColor: '#8B2FC9' },
  restaurantAddButtonText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  restaurantMenuLoader: { marginVertical: 22 },
  restaurantMenuEmptyState: { alignItems: 'center', paddingVertical: 22, gap: 9 },
  restaurantMenuEmptyIcon: { fontSize: 28 },
  restaurantMenuEmpty: { color: '#A8A1AA', fontSize: 11, lineHeight: 16 },
  restaurantDraftMenu: { width: '100%', marginTop: 12, paddingTop: 12, borderTopWidth: 1, gap: 5 },
  restaurantDraftMenuTitle: { fontSize: 12, fontWeight: '800' },
  restaurantDraftMenuHint: { fontSize: 10, lineHeight: 15, marginBottom: 4 },
  restaurantMenuRow: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: 1, borderTopColor: '#302B35' },
  restaurantMenuImage: { width: 52, height: 52, borderRadius: 9, backgroundColor: '#242029' },
  restaurantMenuImageEmpty: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#242029' },
  restaurantMenuItemCopy: { flex: 1 },
  restaurantMenuItemName: { color: '#F8F5F7', fontSize: 12, fontWeight: '700' },
  restaurantMenuItemMeta: { color: '#A8A1AA', fontSize: 10, marginTop: 4 },
  restaurantMenuUnavailable: { color: '#F2BE6E', fontSize: 9, fontWeight: '700', marginTop: 3 },
  restaurantMenuManage: { color: '#FF8298', fontSize: 10, fontWeight: '800', paddingVertical: 8, paddingLeft: 4 },
  proFeaturedBanner: { height: 130, marginBottom: 12, borderRadius: 18, overflow: 'hidden', justifyContent: 'flex-end' },
  proFeaturedImage: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%', resizeMode: 'cover' },
  proFeaturedScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.22)' },
  proFeaturedBadge: { position: 'absolute', top: 10, left: 10, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9 },
  proFeaturedBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  proFeaturedTitle: { color: '#FFFFFF', fontSize: 18, lineHeight: 23, fontWeight: '800', padding: 14, textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  addSvcBtn: {
    backgroundColor: PURPLE_LIGHT,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addSvcText: { color: PURPLE, fontWeight: "700", fontSize: 13 },

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 50,
  },
  card: {
    width: "48%",
    height: 250,
    borderRadius: 16,
    overflow: "hidden",
    marginBottom: 14,
    backgroundColor: "#fff",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.12,
        shadowOffset: { width: 0, height: 4 },
        shadowRadius: 8,
      },
      android: { elevation: 4 },
    }),
  },
  cardImg: { width: "100%", height: "100%", resizeMode: "cover" },
  noImg: {
    backgroundColor: PURPLE_LIGHT,
    justifyContent: "center",
    alignItems: "center",
  },
  noImgIcon: { fontSize: 32 },
  videoBadge: {
    position: "absolute",
    bottom: 44,
    left: 8,
    backgroundColor: "rgba(0,0,0,0.72)",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    zIndex: 10,
  },
  videoBadgeText: {
    color: "#fff",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  editBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    backgroundColor: "rgba(255,255,255,0.9)",
    borderRadius: 8,
    width: 28,
    height: 28,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 10,
  },
  deleteBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    backgroundColor: "rgba(239,68,68,0.9)",
    borderRadius: 8,
    width: 28,
    height: 28,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 10,
  },
  overlay: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  serviceName: { color: "#fff", fontWeight: "700", fontSize: 14 },
  serviceViewCount: { color: '#FFFFFF', fontSize: 11, marginTop: 4 },
  serviceDescription: { color: "rgba(255,255,255,0.82)", fontSize: 12, marginTop: 3, lineHeight: 16 },
  servicePrice: { color: PURPLE_MID, fontSize: 13, marginTop: 4, fontWeight: "600" },

  emptyState: { width: "100%", alignItems: "center", paddingVertical: 40 },
  emptyIcon: { fontSize: 40, marginBottom: 10 },
  emptyText: { color: "#aaa", textAlign: "center", fontSize: 14 },

  galleryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 12,
    marginTop: 4,
    gap: 6,
  },
  galleryItemWrapper: { position: "relative" },
  galleryImg: {
    width: (width - 36) / 3,
    height: (width - 36) / 3,
    borderRadius: 10,
    resizeMode: "cover",
  },
  galleryEditBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    backgroundColor: "rgba(0,0,0,0.6)",
    borderRadius: 6,
    width: 24,
    height: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  galleryDeleteBadge: {
    position: "absolute",
    top: 4,
    left: 4,
    backgroundColor: "rgba(239,68,68,0.85)",
    borderRadius: 6,
    width: 24,
    height: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  galleryViewerRoot: {
    flex: 1,
    backgroundColor: "#05070B",
  },
  galleryViewerHeader: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 36,
  },
  galleryViewerCloseBtn: {
    backgroundColor: "rgba(255,255,255,0.16)",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginTop: 16,
  },
  galleryViewerCloseText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 13,
  },
  galleryViewerCounter: {
    color: "#E5E7EB",
    fontWeight: "700",
    fontSize: 13,
  },
  galleryViewerSlide: {
    width,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  galleryViewerImage: {
    width: "100%",
    height: "86%",
    resizeMode: "contain",
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 24,
    maxHeight: "90%",
  },
  designModalSheet: { maxHeight: '88%', paddingBottom: 16 },
  designModalScroll: { flexShrink: 1 },
  designModalScrollContent: { gap: 16, paddingBottom: 8 },
  storefrontStructureSection: { paddingTop: 14, borderTopWidth: 1, borderTopColor: '#E8E4EB', gap: 12 },
  storefrontStructureTitle: { color: '#202823', fontSize: 14, fontWeight: '800' },
  handle: {
    width: 40,
    height: 4,
    backgroundColor: "#E5E7EB",
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 18,
  },
  modalTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  modalTitle: { fontSize: 18, fontWeight: "800", color: "#222" },
  sectorHint: {
    color: "#6B7280",
    fontSize: 13,
    marginBottom: 10,
  },
  sectorList: {
    maxHeight: 370,
    marginBottom: 6,
  },
  sectorGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingBottom: 8,
  },
  sectorChip: {
    width: "48.5%",
    minHeight: 74,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F9FAFB",
    padding: 10,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  sectorChipSelected: {
    borderColor: PURPLE,
    backgroundColor: "#F3EEFF",
  },
  sectorChipIcon: {
    fontSize: 16,
    marginBottom: 4,
  },
  sectorChipText: {
    color: "#4B5563",
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
  },
  sectorChipTextSelected: {
    color: PURPLE,
  },
  sectorChipCheck: {
    position: "absolute",
    top: 6,
    right: 8,
    color: PURPLE,
    fontWeight: "800",
  },
  modalDeleteBtn: {
    backgroundColor: "#FEE2E2",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  modalDeleteText: { color: RED, fontWeight: "700", fontSize: 13 },

  pickBtn: {
    borderWidth: 1.5,
    borderColor: PURPLE,
    borderStyle: "dashed",
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginBottom: 14,
  },
  pickBtnText: { color: PURPLE, fontWeight: "700", fontSize: 14 },
  pickBtnSecondary: {
    borderWidth: 1,
    borderColor: PURPLE_MID,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    marginBottom: 14,
    backgroundColor: "#F8F6FF",
  },
  pickBtnSecondaryText: { color: PURPLE, fontWeight: "700", fontSize: 13 },
  previewWrapper: {
    borderRadius: 12,
    overflow: "hidden",
    marginBottom: 14,
    height: 160,
  },
  preview: { width: "100%", height: "100%", resizeMode: "cover" },
  previewOverlay: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingVertical: 8,
    alignItems: "center",
  },
  previewOverlayText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  removeImgBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    backgroundColor: "rgba(239,68,68,0.85)",
    borderRadius: 14,
    width: 26,
    height: 26,
    justifyContent: "center",
    alignItems: "center",
  },
  videoPreviewCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F9FAFB",
    padding: 12,
    marginBottom: 14,
  },
  videoPreviewTitle: {
    color: "#111827",
    fontSize: 13,
    fontWeight: "700",
  },
  videoPreviewSubtitle: {
    marginTop: 4,
    color: "#6B7280",
    fontSize: 12,
  },
  videoPreviewActions: {
    marginTop: 10,
    flexDirection: "row",
    gap: 8,
  },
  secondaryPickBtn: {
    flex: 1,
    backgroundColor: "#EDE9FE",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  secondaryPickBtnDanger: {
    flex: 1,
    backgroundColor: "#FEE2E2",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  secondaryPickBtnText: {
    color: "#4B5563",
    fontSize: 12,
    fontWeight: "700",
  },

  serviceCategoryField: { marginBottom: 12 },
  serviceCategoryLabel: { color: '#4B5563', fontSize: 13, fontWeight: '700', marginBottom: 8 },
  serviceCategoryChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  serviceCategoryChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  serviceCategoryChipSelected: { borderColor: '#F47732', backgroundColor: '#FFF0E6' },
  serviceCategoryChipText: { color: '#6B7280', fontSize: 12, fontWeight: '700' },
  serviceCategoryChipTextSelected: { color: '#D95F20' },
  vehicleDetailsEditor: { marginBottom: 8, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#F8F9FA' },
  priceUnitField: { marginBottom: 8, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  vehicleDetailsHeading: { color: '#202823', fontSize: 12, fontWeight: '800', marginBottom: 9 },
  servicePreviewCard: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#EADFD4', backgroundColor: '#FDF8F3', marginBottom: 12 },
  servicePreviewEyebrow: { color: '#9A6B3F', fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  servicePreviewName: { color: '#202823', fontSize: 15, fontWeight: '800', marginTop: 4 },
  servicePreviewRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 6 },
  servicePreviewPrice: { color: '#B4472B', fontSize: 13, fontWeight: '800' },
  servicePreviewMeta: { flexShrink: 1, color: '#6A766F', fontSize: 11, fontWeight: '600', textAlign: 'right' },
  serviceSectionLabel: { color: '#6A766F', fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 8, marginBottom: 6 },
  serviceGallery: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  serviceGalleryItem: { width: 86, height: 68, borderRadius: 10, overflow: 'hidden', backgroundColor: '#F1ECE7' },
  serviceGalleryImage: { width: '100%', height: '100%' },
  serviceGalleryCover: { position: 'absolute', left: 4, bottom: 4, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 4, backgroundColor: 'rgba(17,21,19,0.72)' },
  serviceGalleryCoverText: { color: '#FFFFFF', fontSize: 8, fontWeight: '800', letterSpacing: 0.3 },
  serviceGalleryRemove: { position: 'absolute', top: 4, right: 4, width: 20, height: 20, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: 'rgba(17,21,19,0.72)' },
  serviceGalleryRemoveText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  serviceGalleryAdd: { width: 86, height: 68, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 4, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: '#B493F2', backgroundColor: '#F8F3FF' },
  serviceGalleryAddWide: { width: '100%', height: 56, flexDirection: 'row', gap: 8 },
  serviceGalleryAddText: { color: '#6D28D9', fontSize: 11, fontWeight: '800', textAlign: 'center' },
  serviceGalleryAddCount: { color: '#8E7AAE', fontSize: 9, fontWeight: '700' },
  serviceGalleryMax: { alignSelf: 'center', color: '#8E7AAE', fontSize: 10, fontWeight: '700' },
  serviceGalleryHint: { color: '#8A938D', fontSize: 10, fontWeight: '600', marginBottom: 10 },
  vehicleDetailsRow: { flexDirection: 'row', gap: 8 },
  vehicleDetailsInput: { flex: 1, minWidth: 0 },

  input: {
    borderWidth: 1.5,
    borderColor: "#E5E7EB",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: "#333",
    marginBottom: 12,
    backgroundColor: "#FAFAFA",
  },
  textArea: {
    minHeight: 100,
    textAlignVertical: "top",
  },
  saveBtn: {
    backgroundColor: PURPLE,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 4,
  },
  saveBtnText: { color: "#fff", fontWeight: "800", fontSize: 16 },
  cancelBtn: { marginTop: 14, alignItems: "center" },
  cancelText: { color: "#888", fontSize: 14 },

  appreciationFloatingBadge: {
    position: "absolute",
    zIndex: 60,
    left: 20,
    top: 189,
    backgroundColor: "rgba(20,20,24,0.88)",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    ...Platform.select({
      ios: {
        // shadowColor: "#000",
        // shadowOpacity: 0.25,
        // shadowOffset: { width: 0, height: 4 },
        // shadowRadius: 8,
      },
      android: { elevation: 6 },
    }),
  },
  appreciationFloatingTitle: {
    color: "#E5E7EB",
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  appreciationFloatingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  appreciationFloatingValue: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  appreciationFloatingDivider: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 11,
    fontWeight: "700",
  },
  aiStudioCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 14,
    borderRadius: 18,
    backgroundColor: PURPLE,
    shadowColor: "#8B2FC9",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 4,
  },
  aiStudioIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  aiStudioCopy: { flex: 1 },
  aiStudioEyebrow: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  aiStudioTitle: { color: "#FFFFFF", fontSize: 16, fontWeight: "900", marginTop: 1 },
  aiStudioSubtitle: { color: "rgba(255,255,255,0.86)", fontSize: 11.5, lineHeight: 16, marginTop: 2 },
});