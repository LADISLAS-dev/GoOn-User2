import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  ScrollView,
  StatusBar,
} from "react-native";
import { CalendarDays, ChevronLeft, MapPin, Star } from 'lucide-react-native';
import * as Device from 'expo-device';
import { WebView } from "react-native-webview";
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';
import { useLanguage } from '../context/LanguageContext';
import { useUser } from '../context/UserContext';
import AuthPromptModal from '../components/AuthPromptModal';
import { getServiceRequestCategoryId, isInPersonServiceCategory } from '../utils/businessTypes';
import { recordServiceView } from '../services/api';
import { getVehicleRentalDisplayName, getVehicleRentalPriceUnitLabel } from '../utils/vehicleRentalPresentation';
import FullScreenPhoto from '../components/FullScreenPhoto';

const { width } = Dimensions.get("window");

const SERVICE_DETAIL_COPY = {
  fr: {
    serviceNotFound: 'Service introuvable',
    videoContentAvailable: 'Contenu video disponible',
    details: 'Details',
    noDescription: 'Aucune description disponible pour ce service.',
    seeMore: 'Voir plus',
    seeLess: ' Voir moins',
    price: 'Prix',
    category: 'Catégorie',
    company: 'Entreprise',
    priceOnRequest: 'Sur demande',
    bookService: 'Reserver ce service ->',
  },
  en: {
    serviceNotFound: 'Service not found',
    videoContentAvailable: 'Video content available',
    details: 'Details',
    noDescription: 'No description available for this service.',
    seeMore: 'See More',
    seeLess: ' See Less',
    price: 'Price',
    category: 'Category',
    company: 'Business',
    priceOnRequest: 'Price on request',
    bookService: 'Book this service ->',
  },
  es: {
    serviceNotFound: 'Servicio no encontrado',
    videoContentAvailable: 'Contenido de video disponible',
    details: 'Detalles',
    noDescription: 'No hay descripcion disponible para este servicio.',
    seeMore: 'Ver mas',
    seeLess: ' Ver menos',
    price: 'Precio',
    bookService: 'Reservar este servicio ->',
  },
  pt: {
    serviceNotFound: 'Servico nao encontrado',
    videoContentAvailable: 'Conteudo de video disponivel',
    details: 'Detalhes',
    noDescription: 'Nenhuma descricao disponivel para este servico.',
    seeMore: 'Ver mais',
    seeLess: ' Ver menos',
    price: 'Preco',
    bookService: 'Reservar este servico ->',
  },
  zh: {
    serviceNotFound: '未找到服务',
    videoContentAvailable: '有可用视频内容',
    details: '详情',
    noDescription: '该服务暂无描述。',
    seeMore: '查看更多',
    seeLess: ' 收起',
    price: '价格',
    bookService: '预约此服务 ->',
  },
  hi: {
    serviceNotFound: 'सेवा नहीं मिली',
    videoContentAvailable: 'वीडियो सामग्री उपलब्ध है',
    details: 'विवरण',
    noDescription: 'इस सेवा के लिए कोई विवरण उपलब्ध नहीं है।',
    seeMore: 'और देखें',
    seeLess: ' कम देखें',
    price: 'कीमत',
    bookService: 'इस सेवा को बुक करें ->',
  },
  ar: {
    serviceNotFound: 'الخدمة غير موجودة',
    videoContentAvailable: 'يتوفر محتوى فيديو',
    details: 'التفاصيل',
    noDescription: 'لا يوجد وصف متاح لهذه الخدمة.',
    seeMore: 'عرض المزيد',
    seeLess: ' عرض اقل',
    price: 'السعر',
    bookService: 'احجز هذه الخدمة ->',
  },
  bn: {
    serviceNotFound: 'সেবা পাওয়া যায়নি',
    videoContentAvailable: 'ভিডিও কনটেন্ট উপলব্ধ',
    details: 'বিস্তারিত',
    noDescription: 'এই সেবার জন্য কোন বর্ণনা উপলব্ধ নেই।',
    seeMore: 'আরও দেখুন',
    seeLess: ' কম দেখুন',
    price: 'মূল্য',
    bookService: 'এই সেবাটি বুক করুন ->',
  },
  ru: {
    serviceNotFound: 'Услуга не найдена',
    videoContentAvailable: 'Доступен видеоконтент',
    details: 'Детали',
    noDescription: 'Для этой услуги описание недоступно.',
    seeMore: 'Показать еще',
    seeLess: ' Скрыть',
    price: 'Цена',
    bookService: 'Забронировать услугу ->',
  },
  ja: {
    serviceNotFound: 'サービスが見つかりません',
    videoContentAvailable: '動画コンテンツがあります',
    details: '詳細',
    noDescription: 'このサービスには説明がありません。',
    seeMore: 'もっと見る',
    seeLess: ' 閉じる',
    price: '価格',
    bookService: 'このサービスを予約する ->',
  },
  de: {
    serviceNotFound: 'Service nicht gefunden',
    videoContentAvailable: 'Videoinhalt verfugbar',
    details: 'Details',
    noDescription: 'Fur diesen Service ist keine Beschreibung verfugbar.',
    seeMore: 'Mehr sehen',
    seeLess: ' Weniger sehen',
    price: 'Preis',
    bookService: 'Diesen Service buchen ->',
  },
  id: {
    serviceNotFound: 'Layanan tidak ditemukan',
    videoContentAvailable: 'Konten video tersedia',
    details: 'Detail',
    noDescription: 'Tidak ada deskripsi yang tersedia untuk layanan ini.',
    seeMore: 'Lihat lebih banyak',
    seeLess: ' Lihat lebih sedikit',
    price: 'Harga',
    bookService: 'Pesan layanan ini ->',
  },
  ur: {
    serviceNotFound: 'سروس نہیں ملی',
    videoContentAvailable: 'ویڈیو مواد دستیاب ہے',
    details: 'تفصیلات',
    noDescription: 'اس سروس کے لیے کوئی تفصیل دستیاب نہیں ہے۔',
    seeMore: 'مزید دیکھیں',
    seeLess: ' کم دیکھیں',
    price: 'قیمت',
    bookService: 'اس سروس کو بک کریں ->',
  },
};

const resolveLanguageCode = (language) => {
  const safe = String(language || '').trim().toLowerCase();
  if (!safe) return 'en';
  const base = safe.split(/[-_]/)[0] || safe;
  return SERVICE_DETAIL_COPY[base] ? base : 'en';
};

const imgUrl = (src) => {
  return resolveAvatarUri(src, API_URL) || null;
};

const getYouTubeEmbedUrl = (rawUrl = "") => {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./, "");

    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id ? `https://www.youtube.com/embed/${id}` : "";
    }

    if (host.includes("youtube.com")) {
      const fromQuery = url.searchParams.get("v");
      if (fromQuery) return `https://www.youtube.com/embed/${fromQuery}`;

      const parts = url.pathname.split("/").filter(Boolean);
      const shortsIndex = parts.indexOf("shorts");
      if (shortsIndex >= 0 && parts[shortsIndex + 1]) {
        return `https://www.youtube.com/embed/${parts[shortsIndex + 1]}`;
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
    return id ? `https://player.vimeo.com/video/${id}` : "";
  } catch (_) {
    return "";
  }
};

const buildVideoHtml = (url) => {
  const youtube = getYouTubeEmbedUrl(url);
  const vimeo = getVimeoEmbedUrl(url);
  const iframeUrl = youtube || vimeo;

  if (iframeUrl) {
    return `
      <html>
        <body style="margin:0;background:#000;">
          <iframe
            src="${iframeUrl}"
            style="border:0;width:100%;height:100%;"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowfullscreen
          ></iframe>
        </body>
      </html>
    `;
  }

  const lower = String(url || "").toLowerCase();
  const isDirectVideo =
    lower.includes(".mp4") ||
    lower.includes(".mov") ||
    lower.includes(".m4v") ||
    lower.includes(".webm") ||
    lower.includes(".m3u8");

  if (isDirectVideo) {
    return `
      <html>
        <body style="margin:0;background:#000;">
          <video controls playsinline style="width:100%;height:100%;object-fit:cover;" src="${url}"></video>
        </body>
      </html>
    `;
  }

  return `
    <html>
      <body style="margin:0;background:#000;">
        <iframe
          src="${url}"
          style="border:0;width:100%;height:100%;"
          allow="autoplay; fullscreen"
          allowfullscreen
        ></iframe>
      </body>
    </html>
  `;
};

const detailStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F4F6F4' },
  hero: { height: 350, position: 'relative', backgroundColor: '#19151D' },
  heroImage: { width, height: 350, resizeMode: 'cover' },
  heroFallback: { width, height: 350, alignItems: 'center', justifyContent: 'center', backgroundColor: '#25352E' },
  heroFallbackText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  heroScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.12)' },
  heroFadeHigh: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 170, backgroundColor: 'rgba(12,16,14,0.10)' },
  heroFadeLow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 104, backgroundColor: 'rgba(12,16,14,0.24)' },
  videoBox: { width, height: 350, backgroundColor: '#19151D', overflow: 'hidden' },
  backButton: { position: 'absolute', top: 52, left: 18, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: 'rgba(17,21,19,0.68)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  galleryCount: { position: 'absolute', right: 18, bottom: 40, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 12, backgroundColor: 'rgba(17,21,19,0.78)', color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.3, overflow: 'hidden' },
  pagination: { position: 'absolute', bottom: 18, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.55)' },
  activeDot: { width: 18, backgroundColor: '#FFFFFF' },
  sheet: { flex: 1, marginTop: -22, zIndex: 1, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 28 },
  companyName: { color: '#6A766F', fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 8 },
  categoryBadge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: '#E8F2ED', marginBottom: 12 },
  categoryText: { color: '#176B55', fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  name: { color: '#202823', fontSize: 29, lineHeight: 35, fontWeight: '800', letterSpacing: -0.4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  location: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  locationText: { color: '#68756B', fontSize: 13, lineHeight: 18, flexShrink: 1 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 12, backgroundColor: '#FFF5E3' },
  ratingText: { color: '#805A15', fontSize: 10, fontWeight: '800' },
  section: { paddingTop: 24 },
  sectionTitle: { color: '#6A766F', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 10 },
  description: { color: '#3B463F', fontSize: 15, lineHeight: 22 },
  rentalSpecsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  rentalSpec: { minWidth: '30%', minHeight: 62, flexGrow: 1, justifyContent: 'center', paddingHorizontal: 11, paddingVertical: 9, borderRadius: 8, borderWidth: 1 },
  rentalSpecLabel: { fontSize: 9, fontWeight: '700', textTransform: 'uppercase' },
  rentalSpecValue: { fontSize: 13, fontWeight: '800', marginTop: 5 },
  rentalFeatures: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  rentalFeature: { paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderRadius: 8, fontSize: 10, fontWeight: '700', overflow: 'hidden' },
  videoLabel: { color: '#176B55', fontSize: 11, fontWeight: '700', marginTop: 8 },
  priceCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 24, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 14, backgroundColor: '#F7F5F2', borderWidth: 1, borderColor: '#E9E3DA' },
  priceLabel: { color: '#6A766F', fontSize: 10, fontWeight: '800', letterSpacing: 1.1, textTransform: 'uppercase' },
  price: { color: '#176B55', fontSize: 22, fontWeight: '800', letterSpacing: -0.3, marginTop: 4 },
  quotePill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: '#E8F2ED' },
  quoteText: { color: '#176B55', fontSize: 10, fontWeight: '800' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#EAE4DA' },
  footerPrice: { maxWidth: '42%' },
  footerPriceLabel: { color: '#6A766F', fontSize: 10, fontWeight: '800', letterSpacing: 1.1, textTransform: 'uppercase', marginBottom: 2 },
  footerPriceValue: { color: '#202823', fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  button: { flex: 1, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 12, borderRadius: 14, backgroundColor: '#176B55' },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#F4F6F4' },
  notFound: { color: '#526057', fontSize: 14 },
});

export default function ServiceDetailScreen({ route, navigation }) {
  const { language, t } = useLanguage();
  const isSimulator = Device.isDevice === false;
  const { isGuest } = useUser();
  const { service } = route.params || {};
  const companyId = route?.params?.companyId;
  useEffect(() => {
    if (!companyId || !service?._id || isGuest) return;
    recordServiceView(companyId, service._id).catch(() => null);
  }, [companyId, service?._id, isGuest]);
  const companyName = String(route?.params?.companyName || '').trim();
  const designVisual = route?.params?.designVisual || {};
  const categoryLabel = String(route?.params?.categoryLabel || service?.category || service?.categoryLabel || '').trim();
  const isTechnologyBusiness = String(route?.params?.businessCategoryId || '') === '1';
  const isBeautyBusiness = String(route?.params?.businessCategoryId || '') === '3';
  const isHealthBusiness = String(route?.params?.businessCategoryId || '') === '4';
  const isVehicleRental = route?.params?.vehicleRentalBooking === true;
  const rentalColors = isVehicleRental ? {
    accent: designVisual.accent || '#176B55',
    background: designVisual.background || '#F4F6F4',
    shape: designVisual.shape || '#DDE8E1',
    text: designVisual.text || '#202823',
    muted: designVisual.muted || '#68756B',
  } : null;
  const serviceRequestCategoryId = getServiceRequestCategoryId([route?.params?.businessCategoryId]);
  const isServiceRequestBusiness = !!serviceRequestCategoryId;
  const isQuoteBased = Number(service?.price || 0) <= 0;
  const [showFullDescription, setShowFullDescription] = useState(false);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [fullImageIndex, setFullImageIndex] = useState(null);
  const safeAreaInsets = useSafeAreaInsets();
  const copy = SERVICE_DETAIL_COPY[resolveLanguageCode(language)] || SERVICE_DETAIL_COPY.en;
  const hasVideo = !!service?.video;
  const videoUrl = hasVideo ? (resolveAvatarUri(service.video, API_URL) || null) : null;
  const videoHtml = videoUrl ? buildVideoHtml(videoUrl) : "";
  const serviceImages = [...new Set([
    route?.params?.selectedImage,
    service?.selectedImage,
    ...(Array.isArray(service?.images) ? service.images : []),
    service?.image,
  ].map((image) => String(image || '').trim()).filter(Boolean))];
  const rentalSpecs = isVehicleRental ? [
    ['Brand', service?.brand, 'Marque', 'Brand'],
    ['Seats', service?.seats, 'Places', 'Seats'],
    ['Transmission', service?.transmission, 'Boîte', 'Transmission'],
    ['Fuel', service?.fuelType, 'Carburant', 'Fuel'],
    ['Luggage', service?.luggage, 'Bagages', 'Bags'],
    ['Trunk', service?.trunkCapacity, 'Coffre', 'Trunk capacity'],
    ['Engine', service?.engine, 'Moteur', 'Engine'],
    ['Economy', service?.fuelEconomy, 'Consommation', 'Fuel economy'],
    ['Type', service?.vehicleType, 'Type', 'Type'],
  ].filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '') : [];
  const rentalFeatures = Array.isArray(service?.features) ? service.features.filter(Boolean) : [];

  if (!service) {
    return (
      <View style={detailStyles.centered}>
        <StatusBar barStyle="light-content" backgroundColor="transparent" />
        <Text style={detailStyles.notFound}>{copy.serviceNotFound}</Text>
      </View>
    );
  }

  // Fonction pour couper la description
  const getShortDescription = (text, maxLength = 100) => {
    if (!text) return copy.noDescription;
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + "... ";
  };

  // Vérifie si la description est longue
  const isLongDescription = (text) => {
    return text && text.length > 100;
  };

  const displayName = isVehicleRental ? (getVehicleRentalDisplayName(service) || service.name) : service.name;
  const priceLabel = isQuoteBased
    ? t('serviceRequestPriceLabel', copy.priceOnRequest)
    : isVehicleRental
      ? `$${Number(service.price || 0).toFixed(2)} ${getVehicleRentalPriceUnitLabel(service, language === 'fr')}`
      : `$${Number(service.price || 0).toFixed(2)}`;
  const actionLabel = isVehicleRental
    ? (language === 'fr' ? 'Choisir les dates' : 'Choose dates')
    : isHealthBusiness
    ? t('healthBookingAction', 'Request an appointment')
    : isBeautyBusiness
      ? t('beautyBookingAction', 'Book an appointment')
      : isServiceRequestBusiness && isQuoteBased
        ? t('serviceRequestAction', 'Request this service')
        : isTechnologyBusiness && isQuoteBased
          ? t('technologyConsultationAction', 'Request a consultation')
          : isQuoteBased ? t('serviceRequestAction', 'Request this service') : copy.bookService;

  const requestService = () => {
    if (isGuest) {
      setShowAuthPrompt(true);
      return;
    }
    navigation.navigate('CreateAppointment', {
      companyId,
      service,
      paymentOptions: route?.params?.paymentOptions || { stripe: false, paypal: false },
      vehicleRentalBooking: isVehicleRental,
      beautyFashionBooking: isBeautyBusiness,
      selectedServiceImage: route?.params?.selectedImage || service?.image || '',
      ...(isVehicleRental
        ? {
            appointmentTitlePrefix: language === 'fr' ? 'Location' : 'Rental',
            appointmentLocation: route?.params?.appointmentLocation || service?.rentalPickupLocation || '',
            defaultAppointmentType: 'in_person',
          }
        : isHealthBusiness
        ? { appointmentTitlePrefix: t('healthBookingPrefix', 'Consultation'), defaultAppointmentType: 'in_person', appointmentLocation: route?.params?.appointmentLocation || '' }
        : isBeautyBusiness
          ? { appointmentTitlePrefix: t('beautyBookingPrefix', 'Appointment'), defaultAppointmentType: 'in_person', appointmentLocation: route?.params?.appointmentLocation || '' }
          : isServiceRequestBusiness
            ? {
                ...(isQuoteBased ? { appointmentTitlePrefix: t('serviceRequestPrefix', 'Service request') } : {}),
                ...(isInPersonServiceCategory(serviceRequestCategoryId)
                  ? { defaultAppointmentType: 'in_person', appointmentLocation: route?.params?.appointmentLocation || '' }
                  : {}),
              }
            : isTechnologyBusiness && isQuoteBased
              ? { appointmentTitlePrefix: t('technologyConsultationPrefix', 'Consultation request') }
              : {}),
    });
  };

  return (
    <>
      <SafeAreaView style={[detailStyles.root, isVehicleRental && { backgroundColor: rentalColors.background }]} edges={['top', 'bottom']}>
        <StatusBar barStyle="light-content" backgroundColor={isVehicleRental ? rentalColors.accent : '#131715'} />
        <View style={detailStyles.hero}>
          {videoUrl && !isSimulator ? (
            <View style={detailStyles.videoBox}>
              <WebView source={{ html: videoHtml }} allowsInlineMediaPlayback mediaPlaybackRequiresUserAction javaScriptEnabled scrollEnabled={false} />
            </View>
          ) : serviceImages.length ? (
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(event) => setActiveImageIndex(Math.round(event.nativeEvent.contentOffset.x / width))}
            >
              {serviceImages.map((image, index) => <TouchableOpacity key={`${image}-${index}`} onPress={() => setFullImageIndex(index)} accessibilityRole="button" accessibilityLabel={`${language === 'fr' ? 'Agrandir la photo' : 'Enlarge photo'} ${index + 1}`}><Image source={{ uri: imgUrl(image) }} style={detailStyles.heroImage} /></TouchableOpacity>)}
            </ScrollView>
          ) : (
            <View style={detailStyles.heroFallback}><Text style={detailStyles.heroFallbackText}>{categoryLabel || copy.details}</Text></View>
          )}
          <View style={detailStyles.heroScrim} pointerEvents="none" />
          <View style={detailStyles.heroFadeHigh} pointerEvents="none" />
          <View style={detailStyles.heroFadeLow} pointerEvents="none" />
          <TouchableOpacity onPress={() => navigation.goBack()} style={detailStyles.backButton} accessibilityRole="button" accessibilityLabel={copy.back}>
            <ChevronLeft size={22} color="#FFFFFF" />
          </TouchableOpacity>
          {serviceImages.length > 1 ? (
            <>
              <Text style={detailStyles.galleryCount}>{activeImageIndex + 1} / {serviceImages.length}</Text>
              <View style={detailStyles.pagination}>{serviceImages.map((image, index) => <View key={`${image}-dot`} style={[detailStyles.dot, index === activeImageIndex && detailStyles.activeDot]} />)}</View>
            </>
          ) : null}
        </View>

        {/* Extra bottom space so the last card (price) scrolls above the fixed footer bar. */}
        {/* Fixed white sheet on the photo: only its text block scrolls, the rounded corners stay in place. */}
        <View style={[detailStyles.sheet, isVehicleRental && { marginTop: -44 }]}>
        <ScrollView style={detailStyles.scroll} contentContainerStyle={[detailStyles.content, { paddingBottom: safeAreaInsets.bottom + 116 }]} showsVerticalScrollIndicator={false}>
          {companyName ? <Text style={[detailStyles.companyName, isVehicleRental && { color: rentalColors.muted }]}>{companyName}</Text> : null}
          {categoryLabel ? <View style={[detailStyles.categoryBadge, isVehicleRental && { backgroundColor: rentalColors.shape }]}><Text style={[detailStyles.categoryText, isVehicleRental && { color: rentalColors.accent }]}>{copy.category} · {categoryLabel}</Text></View> : null}
          <Text style={[detailStyles.name, isVehicleRental && { color: rentalColors.text }]}>{displayName}</Text>
          {videoUrl && !isSimulator ? <Text style={detailStyles.videoLabel}>{copy.videoContentAvailable}</Text> : null}

          {(route?.params?.appointmentLocation || service.location || service.rating || service.reviewCount) ? (
            <View style={detailStyles.metaRow}>
              {route?.params?.appointmentLocation || service.location ? (
                <View style={detailStyles.location}><MapPin size={14} color={isVehicleRental ? rentalColors.accent : '#68756B'} /><Text style={[detailStyles.locationText, isVehicleRental && { color: rentalColors.muted }]} numberOfLines={2}>{route?.params?.appointmentLocation || service.location}</Text></View>
              ) : null}
              {service.rating || service.reviewCount ? (
                <View style={detailStyles.rating}><Star size={13} color="#B78220" fill="#B78220" /><Text style={detailStyles.ratingText}>{service.rating ? `${service.rating}/10` : ''}{service.reviewCount ? ` (${service.reviewCount})` : ''}</Text></View>
              ) : null}
            </View>
          ) : null}

          {!isVehicleRental ? (
            <View style={detailStyles.section}>
              <Text style={detailStyles.sectionTitle}>{copy.details}</Text>
              <Text style={detailStyles.description}>{service.description || copy.noDescription}</Text>
            </View>
          ) : null}

          {isVehicleRental && rentalSpecs.length ? (
            <View style={detailStyles.section}>
              <Text style={[detailStyles.sectionTitle, { color: rentalColors.text }]}>{language === 'fr' ? 'Caractéristiques' : 'Specifications'}</Text>
              <View style={detailStyles.rentalSpecsGrid}>
                {rentalSpecs.map(([key, value, frLabel, enLabel]) => (
                  <View key={key} style={[detailStyles.rentalSpec, { backgroundColor: rentalColors.shape, borderColor: `${rentalColors.accent}38` }]}>
                    <Text style={[detailStyles.rentalSpecLabel, { color: rentalColors.muted }]}>{language === 'fr' ? frLabel : enLabel}</Text>
                    <Text style={[detailStyles.rentalSpecValue, { color: rentalColors.text }]}>{value}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {isVehicleRental && rentalFeatures.length ? (
            <View style={detailStyles.section}>
              <Text style={[detailStyles.sectionTitle, { color: rentalColors.text }]}>{language === 'fr' ? 'Équipements inclus' : 'Included features'}</Text>
              <View style={detailStyles.rentalFeatures}>
                {rentalFeatures.map((feature, index) => <Text key={`${feature}-${index}`} style={[detailStyles.rentalFeature, { color: rentalColors.text, backgroundColor: rentalColors.background, borderColor: `${rentalColors.accent}38` }]}>✓  {feature}</Text>)}
              </View>
            </View>
          ) : null}

          {isVehicleRental ? (
            <View style={detailStyles.section}>
              <Text style={[detailStyles.sectionTitle, { color: rentalColors.text }]}>{copy.details}</Text>
              <Text style={[detailStyles.description, { color: rentalColors.muted }]}>{service.description || copy.noDescription}</Text>
            </View>
          ) : null}

          {/* The footer already shows the rate, so the card stays for non-rental services only. */}
          {!isVehicleRental ? (
            <View style={detailStyles.priceCard}>
              <View><Text style={detailStyles.priceLabel}>{copy.price}</Text><Text style={detailStyles.price}>{priceLabel}</Text></View>
              {isQuoteBased ? <View style={detailStyles.quotePill}><Text style={detailStyles.quoteText}>{t('serviceRequestPriceLabel', copy.priceOnRequest)}</Text></View> : null}
            </View>
          ) : null}
        </ScrollView>
        </View>

        <View style={[detailStyles.footer, isVehicleRental && { backgroundColor: rentalColors.background, borderTopColor: rentalColors.shape }]}>
          <View style={detailStyles.footerPrice}>
            <Text style={[detailStyles.footerPriceLabel, isVehicleRental && { color: rentalColors.muted }]}>{copy.price}</Text>
            <Text style={[detailStyles.footerPriceValue, isVehicleRental && { color: rentalColors.text }]} numberOfLines={1}>{priceLabel}</Text>
          </View>
          <TouchableOpacity style={[detailStyles.button, isVehicleRental && { backgroundColor: rentalColors.accent }]} onPress={requestService} accessibilityRole="button">
            <CalendarDays size={18} color="#FFFFFF" />
            <Text style={detailStyles.buttonText} numberOfLines={1}>{actionLabel}</Text>
          </TouchableOpacity>
        </View>
        <FullScreenPhoto visible={fullImageIndex !== null} uri={imgUrl(serviceImages[fullImageIndex])} onClose={() => setFullImageIndex(null)} isFrench={language === 'fr'} />
      </SafeAreaView>

      <AuthPromptModal
        visible={showAuthPrompt}
        onClose={() => setShowAuthPrompt(false)}
        onSignIn={() => { setShowAuthPrompt(false); navigation.replace('Login'); }}
        onSignUp={() => { setShowAuthPrompt(false); navigation.replace('Register'); }}
        featureName="manageBookings"
      />
    </>
  );
}

