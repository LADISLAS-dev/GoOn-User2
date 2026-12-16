import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  Image,
} from 'react-native';
import GoonSwitch from '../components/GoonSwitch';
import { Building2, Camera, CheckCircle2, FileText, Globe, Image as ImageIcon, Mail, MapPin, Phone, Sparkles, X } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { createCompany, generateBusinessDraft, getBusinessTypes } from '../services/api';
import { useUser } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';
import { useLazyImagePicker } from '../hooks/useLazyImagePicker';
import * as Location from 'expo-location';
import { confirmCompanyAddress } from '../utils/companyAddress';
import { API_URL } from '../env';
import { auth } from '../services/firebase';
import { isLocalAssetUri } from '../utils/profileUtils';
import { getCategoryLabel } from '../utils/categoryLabels';
import { getBusinessModuleLabel, getBusinessModulePreviewKeys } from '../utils/businessTypes';
import { recommendBusinessDesignPresetId } from '../utils/businessDesignPresets';
import CompanyDesignPicker from '../components/CompanyDesignPicker';
import { getCompanyCategoryVisual } from '../components/CompanyCategoryVisual';
import BusinessExperiencePicker from '../components/BusinessExperiencePicker';
import BusinessServiceAreaEditor from '../components/BusinessServiceAreaEditor';
import { createBusinessExperience, recommendBusinessLayout } from '../utils/businessExperienceLayouts';
import { sanitizePhoneDigits } from '../utils/businessContact';

const C = {
  purple:       '#8B2FC9',
  purpleLight:  '#F3E8FF',
  purpleDark:   '#6A1FA0',
  orange:       '#F47732',
  orangeLight:  '#FFF1E8',
  white:        '#FFFFFF',
  bg:           '#F8F4FC',
  card:         '#FFFFFF',
  separator:    '#EFE7F8',
  success:      '#27AE60',
  danger:       '#E74C3C',
  textPrimary:  '#1A1A2E',
  textSecondary:'#68636F',
  textTertiary: '#AEAEB2',
};

const CATEGORIES = [
  { id: '1', icon: '💻' },
  { id: '2', icon: '🍽️' },
  { id: '3', icon: '💄' },
  { id: '4', icon: '🏥' },
  { id: '5', icon: '📚' },
  { id: '6', icon: '💰' },
  { id: '7', icon: '🏠' },
  { id: '8', icon: '🚗' },
  { id: '9', icon: '🏨' },
  { id: '10', icon: '🎭' },
  { id: '11', icon: '⚽' },
  { id: '12', icon: '🏭' },
  { id: '13', icon: '🌾' },
  { id: '14', icon: '🔨' },
  { id: '15', icon: '🛍️' },
  { id: '16', icon: '⚖️' },
  { id: '17', icon: '💼' },
  { id: '18', icon: '📢' },
  { id: '19', icon: '📦' },
  { id: '20', icon: '⚡' },
  { id: '21', icon: '📡' },
  { id: '22', icon: '📰' },
  { id: '23', icon: '👥' },
  { id: '24', icon: '♻️' },
  { id: '25', icon: '🎨' },
  { id: '26', icon: '🐾' },
  { id: '27', icon: '🚙' },
  { id: '28', icon: '📷' },
  { id: '29', icon: '✈️' },
  { id: '30', icon: '🎉' },
  { id: '31', icon: '🛡️' },
  { id: '32', icon: '🔧' },
  { id: '33', icon: '⚙️' },
  { id: '34', icon: '🧹' },
  { id: '35', icon: '🌿' },
  { id: '36', icon: '🖨️' },
  { id: '37', icon: '💾' },
  { id: '38', icon: '🎯' },
  { id: '39', icon: '🌐' },
  { id: '40', icon: '📝' },
];

const PLATFORM_TEMPLATE_LABELS = {
  commerce: { fr: 'Commerce', en: 'Commerce' },
  services: { fr: 'Services', en: 'Services' },
  marketplace: { fr: 'Marketplace', en: 'Marketplace' },
  back_office: { fr: 'Back-office', en: 'Back office' },
};

const getCategorySubtitle = (id, t) => {
  const categoryId = String(id);
  if (['1', '21', '37', '39'].includes(categoryId)) return t('categorySubtitleDigital', 'Digital');
  if (['2', '9', '29'].includes(categoryId)) return t('categorySubtitleHospitality', 'Hospitality');
  if (['3', '11'].includes(categoryId)) return t('categorySubtitleLifestyle', 'Lifestyle');
  if (['4', '24'].includes(categoryId)) return t('categorySubtitleHealth', 'Health');
  if (['6', '16'].includes(categoryId)) return t('categorySubtitleExpertise', 'Expertise');
  if (['7', '14', '32', '33'].includes(categoryId)) return t('categorySubtitleInfrastructure', 'Infrastructure');
  if (['8', '19', '27'].includes(categoryId)) return t('categorySubtitleMobility', 'Mobility');
  if (['5', '17', '23'].includes(categoryId)) return t('categorySubtitleServices', 'Services');
  if (['18', '22', '38', '40'].includes(categoryId)) return t('categorySubtitleCommunication', 'Communication');
  return t('categorySubtitleBusiness', 'Business');
};

const CREATE_COMPANY_UI = {
  en: { sectionCompanyLogo: 'COMPANY LOGO', sectionMainInfo: 'MAIN INFORMATION', companyNameRequiredLabel: 'Company name *', sectionCategories: 'CATEGORIES', categoryHint: 'You can choose multiple sectors for the same company.', sectionContact: 'CONTACT', sectionLocation: 'LOCATION', addressCity: 'Address / City', detectingLocation: 'Detecting...', detectMyLocation: 'Detect my location', latitudeLabel: 'Latitude', longitudeLabel: 'Longitude', gpsPrecisionLabel: 'GPS precision', updatedAtLabel: 'Updated', sectionBackgroundImage: 'BACKGROUND IMAGE', backgroundImageHint: 'Select a background image for the company page (landscape format)', landscapeRecommended: 'Landscape format recommended', sectionOptions: 'OPTIONS', locationDetectedTitle: 'Location detected', locationUpdatedBody: 'GPS position updated.', locationFailed: 'Unable to get location.', userNotConnected: 'User not connected' },
  fr: { sectionCompanyLogo: 'LOGO DE L\'ENTREPRISE', sectionMainInfo: 'INFORMATIONS PRINCIPALES', companyNameRequiredLabel: 'Nom de l\'entreprise *', sectionCategories: 'CATEGORIES', categoryHint: 'Vous pouvez choisir plusieurs secteurs pour la meme entreprise.', sectionContact: 'CONTACT', sectionLocation: 'LOCALISATION', addressCity: 'Adresse / Ville', detectingLocation: 'Detection en cours...', detectMyLocation: 'Detecter ma localisation', latitudeLabel: 'Latitude', longitudeLabel: 'Longitude', gpsPrecisionLabel: 'Precision GPS', updatedAtLabel: 'Mis a jour', sectionBackgroundImage: 'IMAGE DE FOND', backgroundImageHint: 'Selectionnez une image de fond pour la fiche entreprise (format paysage)', landscapeRecommended: 'Format paysage recommande', sectionOptions: 'OPTIONS', locationDetectedTitle: 'Localisation detectee', locationUpdatedBody: 'Position GPS mise a jour.', locationFailed: 'Impossible d\'obtenir la localisation', userNotConnected: 'Utilisateur non connecte' },
  es: { sectionCompanyLogo: 'LOGOTIPO DE LA EMPRESA', sectionMainInfo: 'INFORMACION PRINCIPAL', companyNameRequiredLabel: 'Nombre de la empresa *', sectionCategories: 'CATEGORIAS', categoryHint: 'Puedes elegir varios sectores para la misma empresa.', sectionContact: 'CONTACTO', sectionLocation: 'UBICACION', addressCity: 'Direccion / Ciudad', detectingLocation: 'Detectando...', detectMyLocation: 'Detectar mi ubicacion', latitudeLabel: 'Latitud', longitudeLabel: 'Longitud', gpsPrecisionLabel: 'Precision GPS', updatedAtLabel: 'Actualizado', sectionBackgroundImage: 'IMAGEN DE FONDO', backgroundImageHint: 'Selecciona una imagen de fondo para la ficha de empresa (formato horizontal)', landscapeRecommended: 'Formato horizontal recomendado', sectionOptions: 'OPCIONES', locationDetectedTitle: 'Ubicacion detectada', locationUpdatedBody: 'Posicion GPS actualizada.', locationFailed: 'No se pudo obtener la ubicacion', userNotConnected: 'Usuario no conectado' },
  pt: { sectionCompanyLogo: 'LOGOTIPO DA EMPRESA', sectionMainInfo: 'INFORMACOES PRINCIPAIS', companyNameRequiredLabel: 'Nome da empresa *', sectionCategories: 'CATEGORIAS', categoryHint: 'Voce pode escolher varios setores para a mesma empresa.', sectionContact: 'CONTATO', sectionLocation: 'LOCALIZACAO', addressCity: 'Endereco / Cidade', detectingLocation: 'Detectando...', detectMyLocation: 'Detectar minha localizacao', latitudeLabel: 'Latitude', longitudeLabel: 'Longitude', gpsPrecisionLabel: 'Precisao GPS', updatedAtLabel: 'Atualizado', sectionBackgroundImage: 'IMAGEM DE FUNDO', backgroundImageHint: 'Selecione uma imagem de fundo para a pagina da empresa (formato paisagem)', landscapeRecommended: 'Formato paisagem recomendado', sectionOptions: 'OPCOES', locationDetectedTitle: 'Localizacao detectada', locationUpdatedBody: 'Posicao GPS atualizada.', locationFailed: 'Nao foi possivel obter a localizacao', userNotConnected: 'Usuario nao conectado' },
  zh: { sectionCompanyLogo: '公司标志', sectionMainInfo: '主要信息', companyNameRequiredLabel: '公司名称 *', sectionCategories: '分类', categoryHint: '同一家公司可以选择多个行业。', sectionContact: '联系方式', sectionLocation: '位置', addressCity: '地址 / 城市', detectingLocation: '检测中...', detectMyLocation: '检测我的位置', latitudeLabel: '纬度', longitudeLabel: '经度', gpsPrecisionLabel: 'GPS 精度', updatedAtLabel: '更新时间', sectionBackgroundImage: '背景图片', backgroundImageHint: '为企业页面选择一张背景图（横向格式）', landscapeRecommended: '推荐横向格式', sectionOptions: '选项', locationDetectedTitle: '已检测到位置', locationUpdatedBody: 'GPS 位置已更新。', locationFailed: '无法获取位置。', userNotConnected: '用户未连接' },
  hi: { sectionCompanyLogo: 'कंपनी लोगो', sectionMainInfo: 'मुख्य जानकारी', companyNameRequiredLabel: 'कंपनी का नाम *', sectionCategories: 'श्रेणियां', categoryHint: 'आप एक ही कंपनी के लिए कई सेक्टर चुन सकते हैं।', sectionContact: 'संपर्क', sectionLocation: 'स्थान', addressCity: 'पता / शहर', detectingLocation: 'पता लगाया जा रहा है...', detectMyLocation: 'मेरा स्थान पता करें', latitudeLabel: 'अक्षांश', longitudeLabel: 'देशांतर', gpsPrecisionLabel: 'GPS सटीकता', updatedAtLabel: 'अपडेट किया गया', sectionBackgroundImage: 'पृष्ठभूमि छवि', backgroundImageHint: 'कंपनी पेज के लिए पृष्ठभूमि छवि चुनें (लैंडस्केप)', landscapeRecommended: 'लैंडस्केप प्रारूप अनुशंसित', sectionOptions: 'विकल्प', locationDetectedTitle: 'स्थान मिल गया', locationUpdatedBody: 'GPS स्थिति अपडेट हुई।', locationFailed: 'स्थान प्राप्त नहीं हो सका।', userNotConnected: 'उपयोगकर्ता कनेक्ट नहीं है' },
  ar: { sectionCompanyLogo: 'شعار الشركة', sectionMainInfo: 'المعلومات الرئيسية', companyNameRequiredLabel: 'اسم الشركة *', sectionCategories: 'الفئات', categoryHint: 'يمكنك اختيار عدة قطاعات لنفس الشركة.', sectionContact: 'التواصل', sectionLocation: 'الموقع', addressCity: 'العنوان / المدينة', detectingLocation: 'جارٍ التحديد...', detectMyLocation: 'تحديد موقعي', latitudeLabel: 'خط العرض', longitudeLabel: 'خط الطول', gpsPrecisionLabel: 'دقة GPS', updatedAtLabel: 'تم التحديث', sectionBackgroundImage: 'صورة الخلفية', backgroundImageHint: 'اختر صورة خلفية لصفحة الشركة (تنسيق أفقي)', landscapeRecommended: 'يوصى بالتنسيق الأفقي', sectionOptions: 'الخيارات', locationDetectedTitle: 'تم تحديد الموقع', locationUpdatedBody: 'تم تحديث موقع GPS.', locationFailed: 'تعذر الحصول على الموقع.', userNotConnected: 'المستخدم غير متصل' },
  bn: { sectionCompanyLogo: 'কোম্পানির লোগো', sectionMainInfo: 'প্রধান তথ্য', companyNameRequiredLabel: 'কোম্পানির নাম *', sectionCategories: 'বিভাগ', categoryHint: 'একই কোম্পানির জন্য একাধিক সেক্টর বেছে নিতে পারেন।', sectionContact: 'যোগাযোগ', sectionLocation: 'অবস্থান', addressCity: 'ঠিকানা / শহর', detectingLocation: 'সনাক্ত করা হচ্ছে...', detectMyLocation: 'আমার অবস্থান শনাক্ত করুন', latitudeLabel: 'অক্ষাংশ', longitudeLabel: 'দ্রাঘিমাংশ', gpsPrecisionLabel: 'GPS নির্ভুলতা', updatedAtLabel: 'আপডেট হয়েছে', sectionBackgroundImage: 'পটভূমির ছবি', backgroundImageHint: 'কোম্পানি পেজের জন্য একটি ব্যাকগ্রাউন্ড ছবি বেছে নিন (ল্যান্ডস্কেপ)', landscapeRecommended: 'ল্যান্ডস্কেপ ফরম্যাট সুপারিশকৃত', sectionOptions: 'বিকল্প', locationDetectedTitle: 'অবস্থান সনাক্ত হয়েছে', locationUpdatedBody: 'GPS অবস্থান আপডেট হয়েছে।', locationFailed: 'অবস্থান পাওয়া যায়নি।', userNotConnected: 'ব্যবহারকারী সংযুক্ত নয়' },
  ru: { sectionCompanyLogo: 'ЛОГОТИП КОМПАНИИ', sectionMainInfo: 'ОСНОВНАЯ ИНФОРМАЦИЯ', companyNameRequiredLabel: 'Название компании *', sectionCategories: 'КАТЕГОРИИ', categoryHint: 'Вы можете выбрать несколько секторов для одной компании.', sectionContact: 'КОНТАКТЫ', sectionLocation: 'МЕСТОПОЛОЖЕНИЕ', addressCity: 'Адрес / Город', detectingLocation: 'Определение...', detectMyLocation: 'Определить мое местоположение', latitudeLabel: 'Широта', longitudeLabel: 'Долгота', gpsPrecisionLabel: 'Точность GPS', updatedAtLabel: 'Обновлено', sectionBackgroundImage: 'ФОНОВОЕ ИЗОБРАЖЕНИЕ', backgroundImageHint: 'Выберите фоновое изображение для страницы компании (горизонтальный формат)', landscapeRecommended: 'Рекомендуется горизонтальный формат', sectionOptions: 'ПАРАМЕТРЫ', locationDetectedTitle: 'Местоположение определено', locationUpdatedBody: 'GPS-позиция обновлена.', locationFailed: 'Не удалось получить местоположение.', userNotConnected: 'Пользователь не подключен' },
  ja: { sectionCompanyLogo: '会社ロゴ', sectionMainInfo: '基本情報', companyNameRequiredLabel: '会社名 *', sectionCategories: 'カテゴリ', categoryHint: '同じ会社に複数の業種を選択できます。', sectionContact: '連絡先', sectionLocation: '所在地', addressCity: '住所 / 市区町村', detectingLocation: '検出中...', detectMyLocation: '現在地を検出', latitudeLabel: '緯度', longitudeLabel: '経度', gpsPrecisionLabel: 'GPS精度', updatedAtLabel: '更新日時', sectionBackgroundImage: '背景画像', backgroundImageHint: '会社ページの背景画像を選択してください（横長推奨）', landscapeRecommended: '横長形式を推奨', sectionOptions: 'オプション', locationDetectedTitle: '位置を検出しました', locationUpdatedBody: 'GPS位置を更新しました。', locationFailed: '位置情報を取得できません。', userNotConnected: 'ユーザー未接続' },
  de: { sectionCompanyLogo: 'FIRMENLOGO', sectionMainInfo: 'HAUPTINFORMATIONEN', companyNameRequiredLabel: 'Firmenname *', sectionCategories: 'KATEGORIEN', categoryHint: 'Sie können mehrere Sektoren für dasselbe Unternehmen auswählen.', sectionContact: 'KONTAKT', sectionLocation: 'STANDORT', addressCity: 'Adresse / Stadt', detectingLocation: 'Wird erkannt...', detectMyLocation: 'Meinen Standort erkennen', latitudeLabel: 'Breitengrad', longitudeLabel: 'Längengrad', gpsPrecisionLabel: 'GPS-Genauigkeit', updatedAtLabel: 'Aktualisiert', sectionBackgroundImage: 'HINTERGRUNDBILD', backgroundImageHint: 'Wählen Sie ein Hintergrundbild für die Unternehmensseite (Querformat)', landscapeRecommended: 'Querformat empfohlen', sectionOptions: 'OPTIONEN', locationDetectedTitle: 'Standort erkannt', locationUpdatedBody: 'GPS-Position aktualisiert.', locationFailed: 'Standort konnte nicht abgerufen werden.', userNotConnected: 'Benutzer nicht verbunden' },
  id: { sectionCompanyLogo: 'LOGO PERUSAHAAN', sectionMainInfo: 'INFORMASI UTAMA', companyNameRequiredLabel: 'Nama perusahaan *', sectionCategories: 'KATEGORI', categoryHint: 'Anda dapat memilih beberapa sektor untuk perusahaan yang sama.', sectionContact: 'KONTAK', sectionLocation: 'LOKASI', addressCity: 'Alamat / Kota', detectingLocation: 'Mendeteksi...', detectMyLocation: 'Deteksi lokasi saya', latitudeLabel: 'Lintang', longitudeLabel: 'Bujur', gpsPrecisionLabel: 'Presisi GPS', updatedAtLabel: 'Diperbarui', sectionBackgroundImage: 'GAMBAR LATAR', backgroundImageHint: 'Pilih gambar latar untuk halaman perusahaan (format lanskap)', landscapeRecommended: 'Format lanskap disarankan', sectionOptions: 'OPSI', locationDetectedTitle: 'Lokasi terdeteksi', locationUpdatedBody: 'Posisi GPS diperbarui.', locationFailed: 'Tidak dapat memperoleh lokasi.', userNotConnected: 'Pengguna tidak terhubung' },
  ur: { sectionCompanyLogo: 'کمپنی لوگو', sectionMainInfo: 'اہم معلومات', companyNameRequiredLabel: 'کمپنی کا نام *', sectionCategories: 'زمرے', categoryHint: 'آپ ایک ہی کمپنی کے لیے کئی شعبے منتخب کر سکتے ہیں۔', sectionContact: 'رابطہ', sectionLocation: 'مقام', addressCity: 'پتہ / شہر', detectingLocation: 'پتہ لگایا جا رہا ہے...', detectMyLocation: 'میرا مقام معلوم کریں', latitudeLabel: 'عرض بلد', longitudeLabel: 'طول بلد', gpsPrecisionLabel: 'GPS درستگی', updatedAtLabel: 'اپ ڈیٹ ہوا', sectionBackgroundImage: 'پس منظر کی تصویر', backgroundImageHint: 'کمپنی صفحے کے لیے پس منظر کی تصویر منتخب کریں (افقی فارمیٹ)', landscapeRecommended: 'افقی فارمیٹ تجویز کردہ', sectionOptions: 'اختیارات', locationDetectedTitle: 'مقام مل گیا', locationUpdatedBody: 'GPS مقام اپ ڈیٹ ہو گیا۔', locationFailed: 'مقام حاصل نہیں ہو سکا۔', userNotConnected: 'صارف منسلک نہیں' },
};

// ─── Sous-composants ──────────────────────────────────────────────────────────
function SectionLabel({ text }) {
  return (
    <View style={styles.sectionLabelRow}>
      <View style={styles.sectionLabelBar} />
      <Text style={styles.sectionLabel}>{text}</Text>
    </View>
  );
}

function FieldCard({ children }) {
  return <View style={styles.fieldCard}>{children}</View>;
}

function ContactField({ icon, label, placeholder, value, onChangeText, keyboardType, autoComplete, autoCapitalize = 'sentences', autoCorrect = true, maxLength }) {
  return (
    <View style={styles.contactRow}>
      <View style={styles.contactIconWrap}>{icon}</View>
      <View style={styles.contactBody}>
        <Text style={styles.contactLabel}>{label}</Text>
        <TextInput
          style={styles.contactInput}
          placeholder={placeholder}
          placeholderTextColor={C.textTertiary}
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType || 'default'}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize}
          autoCorrect={autoCorrect}
          maxLength={maxLength}
          returnKeyType="next"
          selectionColor={C.purple}
        />
      </View>
    </View>
  );
}

function Field({ icon, label, placeholder, value, onChangeText, multiline, keyboardType, maxLength, editable = true }) {
  return (
    <View style={styles.field}>
      <View style={styles.fieldHeader}>
        {icon ? <View style={styles.fieldIconWrap}>{icon}</View> : null}
        <Text style={styles.fieldLabel}>{label}</Text>
      </View>
      <TextInput
        style={[styles.fieldInput, multiline && styles.fieldInputMulti]}
        placeholder={placeholder}
        placeholderTextColor={C.textTertiary}
        value={value}
        editable={editable}
        onChangeText={onChangeText}
        multiline={multiline}
        keyboardType={keyboardType || 'default'}
        maxLength={maxLength}
        returnKeyType={multiline ? 'default' : 'next'}
        selectionColor={C.purple}
      />
      {maxLength && value.length > 0 && (
        <Text style={styles.charCount}>{value.length}/{maxLength}</Text>
      )}
    </View>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function CreateCompanyScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { t, language, activeLanguage } = useLanguage();
  const tr = useCallback((key, fallback) => {
    const value = t(key);
    return value === key ? fallback : value;
  }, [t]);
  const ui = CREATE_COMPANY_UI[language] || CREATE_COMPANY_UI.en;
  const imagePicker = useLazyImagePicker();
  const [businessTypes, setBusinessTypes] = useState(CATEGORIES);

  const { defaultCategoryId = '', defaultCategoryName = '' } = route.params || {};

  // Formulaire
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [phone, setPhone] = useState('');
  const handlePhoneChange = useCallback((value) => {
    const digits = sanitizePhoneDigits(value);
    setPhone((current) => (current === digits ? current : digits));
  }, []);
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [location, setLocation] = useState('');
  const [locationDetails, setLocationDetails] = useState({ neighborhood: '', city: '', state: '', country: '' });
  const [serviceArea, setServiceArea] = useState({ visibilityType: 'local', radiusKm: null, cities: [] });
  const [backgroundImage, setBackgroundImage] = useState(null);
  const [categorySearch, setCategorySearch] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState(() => defaultCategoryId ? [String(defaultCategoryId)] : []);
  const [designPresetId, setDesignPresetId] = useState(() => recommendBusinessDesignPresetId(defaultCategoryId));
  const [businessExperience, setBusinessExperience] = useState(() => (
    createBusinessExperience(recommendBusinessLayout(defaultCategoryId), activeLanguage)
  ));
  const [loading, setLoading] = useState(false);
  const [aiBrief, setAiBrief] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDraft, setAiDraft] = useState(null);
  const [selectedAiServiceIndexes, setSelectedAiServiceIndexes] = useState([]);
  const [selectedAiProductIndexes, setSelectedAiProductIndexes] = useState([]);
  const [useStarterTemplate, setUseStarterTemplate] = useState(true);
  const [logo, setLogo] = useState(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationAccuracy, setLocationAccuracy] = useState(null);
  const [locationUpdatedAt, setLocationUpdatedAt] = useState(null);

  useEffect(() => {
    let isCurrent = true;
    getBusinessTypes()
      .then((types) => {
        if (!isCurrent || !types.length) return;
        setBusinessTypes(types.map((type) => {
          const localLabel = getCategoryLabel(type.key, activeLanguage);
          return {
            id: type.key,
            icon: type.icon,
            moduleKeys: type.moduleKeys || [],
            label: type.labels?.[activeLanguage] || (localLabel !== type.key ? localLabel : type.labels?.en),
          };
        }));
      })
      .catch((error) => console.warn('Unable to load business types:', error?.message || error));

    return () => {
      isCurrent = false;
    };
  }, [activeLanguage]);

  const localizedCategories = useMemo(
    () => businessTypes.map((category) => ({
      ...category,
      label: category.label || getCategoryLabel(category.id, activeLanguage),
    })),
    [businessTypes, activeLanguage]
  );
  const selectedCategory = localizedCategories.find(c => c.id === selectedCategoryIds[0]) || null;
  const orderedCategories = [...localizedCategories].sort((a, b) => {
    const aSelected = selectedCategoryIds.includes(a.id);
    const bSelected = selectedCategoryIds.includes(b.id);
    if (aSelected && !bSelected) return -1;
    if (bSelected && !aSelected) return 1;
    return a.label.localeCompare(b.label);
  });
  const filteredCategories = orderedCategories.filter((category) => (
    category.label.toLowerCase().includes(categorySearch.trim().toLowerCase())
  ));
  const previewModuleKeys = aiDraft?.platformConfig?.modules
    ? [...new Set([
      ...(aiDraft.platformConfig.modules.required || []),
      ...(aiDraft.platformConfig.modules.optional || []),
    ])]
    : getBusinessModulePreviewKeys(localizedCategories, selectedCategoryIds);
  const isValid = name.trim().length >= 2 && selectedCategoryIds.length > 0;
  const { user } = useUser();

  const toggleCategory = (id) => {
    const previousPrimary = selectedCategoryIds[0] || defaultCategoryId || '';
    const next = selectedCategoryIds.includes(id)
      ? selectedCategoryIds.filter((categoryId) => categoryId !== id)
      : [...selectedCategoryIds, id];
    setSelectedCategoryIds(next);
    const nextPrimary = next[0] || defaultCategoryId || '';
    if (nextPrimary !== previousPrimary) {
      if (aiDraft) {
        setAiDraft(null);
        setSelectedAiServiceIndexes([]);
        setSelectedAiProductIndexes([]);
      }
      setDesignPresetId(recommendBusinessDesignPresetId(nextPrimary));
      setBusinessExperience(createBusinessExperience(recommendBusinessLayout(nextPrimary), activeLanguage));
    }
  };

  // Fonction pour choisir une image
  const pickLogo = async () => {
    const { status } = await imagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
        Alert.alert(t('permissionRequired'), t('permissionGalleryLogo'));
      return;
    }

    const result = await imagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setLogo(result.assets[0].uri);
    }
  };

  // Fonction pour choisir l'image de background
  const pickBackgroundImage = async () => {
    const { status } = await imagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(t('permissionRequired'), t('permissionGallery'));
      return;
    }

    const result = await imagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setBackgroundImage(result.assets[0].uri);
    }
  };

  // Fonction pour supprimer le logo
  const removeLogo = () => {
    setLogo(null);
  };

  // Fonction pour supprimer l'image de background
  const removeBackgroundImage = () => {
    setBackgroundImage(null);
  };

  const handleGenerateBusinessDraft = async () => {
    const brief = aiBrief.trim();
    if (brief.length < 10) {
      Alert.alert(t('error'), tr('aiBusinessBriefRequired', 'Décrivez votre activité en au moins 10 caractères.'));
      return;
    }

    setAiLoading(true);
    try {
      const draft = await generateBusinessDraft({ brief, language: activeLanguage });
      setAiDraft(draft);
      setSelectedAiServiceIndexes((draft.services || []).map((_, index) => index));
      setSelectedAiProductIndexes((draft.contentDraft?.suggestedProducts || []).map((_, index) => index));
      setName((current) => current.trim() ? current : draft.companyName || '');
      setDescription((current) => current.trim() ? current : draft.description || '');
      setLocation((current) => current.trim() ? current : draft.location || '');
      if (draft.businessTypeKey && localizedCategories.some((category) => category.id === draft.businessTypeKey)) {
        setSelectedCategoryIds([draft.businessTypeKey]);
        setDesignPresetId(draft.designPresetId || recommendBusinessDesignPresetId(draft.businessTypeKey));
        setBusinessExperience(draft.businessExperience || createBusinessExperience(recommendBusinessLayout(draft.businessTypeKey), activeLanguage));
      }
    } catch (error) {
      Alert.alert(
        t('error'),
        error.response?.data?.error || tr('aiBusinessDraftFailed', 'Impossible de générer la proposition. Vérifiez la configuration IA du backend.'),
      );
    } finally {
      setAiLoading(false);
    }
  };

  const locateAddress = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const result = await confirmCompanyAddress(location, activeLanguage === 'fr');
      if (result) {
        setLocation(result.address);
        setLatitude(String(result.latitude));
        setLongitude(String(result.longitude));
        setLocationDetails({ neighborhood: result.neighborhood || '', city: result.city || '', state: result.state || '', country: result.country || '' });
        setLocationAccuracy(null);
        setLocationUpdatedAt(new Date());
      }
    } catch (error) {
      Alert.alert(t('error'), error.message);
    } finally {
      setLocating(false);
    }
  };

  // Obtenir la localisation actuelle
  const getMyLocation = async () => {
    if (locating) return;

    try {
      setLocating(true);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(t('permissionRequired'), t('permissionLocation'));
        return;
      }

      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
        const geocoded = await Location.reverseGeocodeAsync({
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
        });

        if (Array.isArray(geocoded) && geocoded[0]) {
          const item = geocoded[0];
          const addressParts = [
            item.name,
            item.street,
            item.city,
            item.region,
            item.postalCode,
            item.country,
          ]
            .map((part) => String(part || '').trim())
            .filter(Boolean);
          const detectedAddress = [...new Set(addressParts)].join(', ');

          if (detectedAddress) {
            setLocation(detectedAddress);
            setLatitude(loc.coords.latitude.toString());
            setLongitude(loc.coords.longitude.toString());
            setLocationDetails({
              neighborhood: String(item.district || item.subregion || item.suburb || '').trim(),
              city: String(item.city || '').trim(),
              state: String(item.region || '').trim(),
              country: String(item.country || '').trim(),
            });
            setLocationAccuracy(Number.isFinite(loc.coords.accuracy) ? Math.round(loc.coords.accuracy) : null);
            setLocationUpdatedAt(new Date());
          } else {
            throw new Error('Address not found');
          }
        } else {
          throw new Error('Address not found');
        }

      Alert.alert(ui.locationDetectedTitle, ui.locationUpdatedBody);
    } catch (error) {
      Alert.alert(t('error'), ui.locationFailed);
    } finally {
      setLocating(false);
    }
  };

  const handleCreate = async () => {
    if (!isValid || loading || locating) return;

    if (!user?._id) {
      Alert.alert(t('error'), ui.userNotConnected);
      return;
    }

    setLoading(true);

    try {
      let uploadedLogoUrl = '';
      let uploadedBackgroundUrl = '';
      
      // Upload du logo si sélectionné
      if (logo && isLocalAssetUri(logo)) {
        setUploadingImage(true);
        const formData = new FormData();
        formData.append('image', {
          uri: logo,
          name: 'logo.jpg',
          type: 'image/jpeg',
        });

        const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
        const headers = token ? { Authorization: `Bearer ${token}` } : {};

        const uploadRes = await fetch(`${API_URL}/companies/upload-temp`, {
          method: 'POST',
          body: formData,
          headers,
        });
        if (!uploadRes.ok) {
          const errorText = await uploadRes.text();
          throw new Error(`Upload failed: ${errorText}`);
        }
        const uploadData = await uploadRes.json();
        if (uploadData.url) {
          uploadedLogoUrl = uploadData.url;
        }
        setUploadingImage(false);
      }

      // Upload de l'image de background si sélectionnée
      if (backgroundImage && isLocalAssetUri(backgroundImage)) {
        setUploadingImage(true);
        const formData = new FormData();
        formData.append('image', {
          uri: backgroundImage,
          name: 'background.jpg',
          type: 'image/jpeg',
        });

        const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
        const headers = token ? { Authorization: `Bearer ${token}` } : {};

        const uploadRes = await fetch(`${API_URL}/companies/upload-temp`, {
          method: 'POST',
          body: formData,
          headers,
        });
        if (!uploadRes.ok) {
          const errorText = await uploadRes.text();
          throw new Error(`Background upload failed: ${errorText}`);
        }
        const uploadData = await uploadRes.json();
        if (uploadData.url) {
          uploadedBackgroundUrl = uploadData.url;
        }
        setUploadingImage(false);
      }

      // Création de l'entreprise avec le logo et background
      const formData = new FormData();
      formData.append('name', name.trim());
      formData.append('description', description.trim());
      formData.append('phone', phone.trim());
      formData.append('email', email.trim());
      formData.append('website', website.trim());
      const locationValue = location.trim();
      formData.append('location', locationValue);
      const primaryCategoryId = selectedCategoryIds[0] || defaultCategoryId || '1';
      formData.append('categoryId', primaryCategoryId);
      formData.append('businessTypeId', primaryCategoryId);
      formData.append('designPresetId', designPresetId);
      formData.append('businessExperience', JSON.stringify(businessExperience));
      if (aiDraft?.platformConfig) {
        formData.append('platformConfig', JSON.stringify(aiDraft.platformConfig));
      }
      if (aiDraft?.contentDraft) {
        formData.append('aiContentDraft', JSON.stringify({
          ...aiDraft.contentDraft,
          suggestedProducts: aiDraft.contentDraft.suggestedProducts
            .filter((_, index) => selectedAiProductIndexes.includes(index)),
        }));
      }
      formData.append('categoryIds', JSON.stringify(selectedCategoryIds));
      formData.append('useStarterTemplate', String(useStarterTemplate));
      formData.append('language', activeLanguage);
      const selectedServices = (aiDraft?.services || [])
        .filter((_, index) => selectedAiServiceIndexes.includes(index))
        .map((service) => ({ name: service.name, description: service.description || '', category: service.category || '' }));
      if (selectedServices.length) {
        formData.append('services', JSON.stringify(selectedServices));
      }
      // Compatibility fallback for backends expecting owner id in payload.
      formData.append('ownerId', String(user._id));
      formData.append('ownerid', String(user._id));
      if (user.firebaseUid) {
        formData.append('firebaseUid', String(user.firebaseUid));
      }
      if (uploadedLogoUrl) {
        formData.append('logo', uploadedLogoUrl);
      }
      if (uploadedBackgroundUrl) {
        formData.append('backgroundImage', uploadedBackgroundUrl);
      }
      // Localisation
      if (String(latitude).trim() !== '' && String(longitude).trim() !== '') {
        formData.append('latitude', parseFloat(latitude).toString());
        formData.append('longitude', parseFloat(longitude).toString());
        formData.append('locationAddress', locationValue);
      }
      formData.append('neighborhood', locationDetails.neighborhood);
      formData.append('city', locationDetails.city);
      formData.append('state', locationDetails.state);
      formData.append('country', locationDetails.country);
      formData.append('serviceArea', JSON.stringify(serviceArea));

      const created = await createCompany(formData);
      const newCompanyId = created?._id || created?.id;

      Alert.alert(
        t('companyCreatedTitle', '🎉 Entreprise créée !'),
        `"${created.name}" ${t('companyUpdated', 'a été ajoutée avec succès.')}`,
        [
          {
            text: 'OK',
            onPress: () => {
              // Amener l'utilisateur sur la page de son entreprise
              // pour finaliser la création et valider le profil.
              navigation.reset({
                index: 0,
                routes: [
                  {
                    name: 'MainTabs',
                    params: {
                      screen: 'CompanyHome',
                      params: {
                        screen: selectedCategoryIds.includes('2') ? 'RestaurantDashboard' : 'CompanyOverview',
                        params: {
                          companyId: newCompanyId,
                          currentUserId: user?._id || null,
                          onboardingFlow: true,
                          justCreatedCompany: true,
                        },
                      },
                    },
                  },
                ],
              });
            },
          },
        ]
      );
    } catch (e) {
      console.log('❌ CREATE ERROR:', e);
      Alert.alert(t('error'), e.response?.data?.error || tr('createCompanyFailed', 'Impossible de creer l\'entreprise'));
    } finally {
      setLoading(false);
    }
  };

  const screenContent = (
      <View style={styles.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.purple} />

        <SafeAreaView style={styles.header}>
          <View pointerEvents="none" style={styles.headerOrbOne} />
          <View pointerEvents="none" style={styles.headerOrbTwo} />
          <View style={styles.navRow}>
            <TouchableOpacity
              style={styles.navCancelBtn}
              onPress={() => navigation.goBack()}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel={t('cancelLabel', 'Annuler')}
            >
              <X size={15} color="#FFFFFF" strokeWidth={2.6} />
              <Text style={styles.navCancel} numberOfLines={1}>{t('cancelLabel', 'Annuler')}</Text>
            </TouchableOpacity>
            <Text style={styles.navTitle} numberOfLines={1}>{t('newCompany', 'Nouvelle entreprise')}</Text>
            <TouchableOpacity
              style={[styles.navCreateBtn, (!isValid || loading || uploadingImage || locating) && styles.navCreateBtnDisabled]}
              onPress={handleCreate}
              disabled={!isValid || loading || uploadingImage || locating}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={t('createLabel', 'Créer')}
            >
              {loading || uploadingImage ? (
                <ActivityIndicator color={C.white} size="small" />
              ) : (
                <Text style={styles.navCreate}>{t('createLabel', 'Créer')}</Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* SECTION LOGO */}
          <SectionLabel text={ui.sectionCompanyLogo} />
          <View style={styles.logoSection}>
            <View style={styles.logoOuter}>
              <TouchableOpacity style={styles.logoPicker} onPress={pickLogo} disabled={uploadingImage} activeOpacity={0.85}>
                {logo ? (
                  <View style={styles.logoPreviewContainer}>
                    <Image source={{ uri: logo }} style={styles.logoPreview} />
                    <View style={styles.logoEditBadge} pointerEvents="none">
                      <Camera size={14} color="#FFFFFF" strokeWidth={2.4} />
                    </View>
                    <TouchableOpacity
                      style={styles.removeLogoBtn}
                      onPress={removeLogo}
                      accessibilityRole="button"
                      accessibilityLabel={t('cancelLabel', 'Annuler')}
                    >
                      <X size={13} color="#FFFFFF" strokeWidth={2.8} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.logoPlaceholder}>
                    <View style={styles.logoCameraWrap}>
                      <Camera size={20} color="#FFFFFF" strokeWidth={2.3} />
                    </View>
                    <Text style={styles.logoPlaceholderText}>{t('addLogoLabel', 'Ajouter un logo')}</Text>
                    <Text style={styles.logoPlaceholderSub}>{t('squareFormatHint', 'Format carré recommandé')}</Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
            {uploadingImage && (
              <View style={styles.uploadingOverlay}>
                <ActivityIndicator size="large" color={C.purple} />
                <Text style={styles.uploadingText}>{t('uploadingLabel', 'Upload en cours...')}</Text>
              </View>
            )}
          </View>

          <View style={styles.aiCard}>
            <View pointerEvents="none" style={styles.aiGlowOne} />
            <View pointerEvents="none" style={styles.aiGlowTwo} />
            <View style={styles.aiHeading}>
              <View style={styles.aiIconRing}>
                <View style={styles.aiIcon}><Sparkles size={18} color="#FFFFFF" strokeWidth={2.3} /></View>
              </View>
              <View style={styles.aiHeadingText}>
                <Text style={styles.aiTitle}>{tr('createBusinessWithAI', 'Créer mon business avec IA')}</Text>
                <Text style={styles.aiSubtitle}>{tr('aiBusinessPromptHint', 'Décrivez votre activité, votre ville et vos clients.')}</Text>
              </View>
            </View>
            <TextInput
              value={aiBrief}
              onChangeText={setAiBrief}
              placeholder={tr('aiBusinessPromptPlaceholder', 'Ex. Restaurant africain à Dallas, cuisine familiale et événements privés')}
              placeholderTextColor="#8B7FA8"
              selectionColor={C.orange}
              style={styles.aiPromptInput}
              multiline
              maxLength={1000}
              accessibilityLabel={tr('createBusinessWithAI', 'Créer mon business avec IA')}
            />
            <TouchableOpacity
              style={[styles.aiGenerateButton, aiLoading && styles.aiGenerateButtonDisabled]}
              onPress={handleGenerateBusinessDraft}
              disabled={aiLoading || loading}
              activeOpacity={0.85}
            >
              {aiLoading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Sparkles size={16} color="#FFFFFF" strokeWidth={2.4} />}
              <Text style={styles.aiGenerateButtonText}>{aiLoading ? tr('aiGenerating', 'Préparation...') : tr('generateDraft', 'Générer une proposition')}</Text>
            </TouchableOpacity>
            {aiDraft && (
              <View style={styles.aiResult}>
                <Text style={styles.aiResultTitle}>{tr('aiDraftReview', 'Proposition à vérifier')}</Text>
                {!!aiDraft.slogan && <Text style={styles.aiSlogan}>{aiDraft.slogan}</Text>}
                {!!aiDraft.customerIntro && <Text style={styles.aiResultText}>{aiDraft.customerIntro}</Text>}
                {!!aiDraft.platformConfig && (
                  <Text style={styles.aiResultText}>
                    {activeLanguage === 'fr' ? 'Modèle' : 'Template'} · {PLATFORM_TEMPLATE_LABELS[aiDraft.platformConfig.family]?.[activeLanguage] || aiDraft.platformConfig.family}
                    {!!aiDraft.platformConfig.navigation?.length && ` · ${aiDraft.platformConfig.navigation.map((item) => item.label).join(' · ')}`}
                  </Text>
                )}
                {!!aiDraft.recommendedModules?.length && (
                  <>
                    <Text style={styles.aiResultLabel}>{tr('aiSuggestedModules', 'Modules suggérés')}</Text>
                    <View style={styles.aiModuleList}>
                      {aiDraft.recommendedModules.map((module) => (
                        <Text key={module.key} style={styles.aiModule}>{module.label}</Text>
                      ))}
                    </View>
                  </>
                )}
                {!!aiDraft.contentDraft && (
                  <>
                    <Text style={styles.aiResultLabel}>{activeLanguage === 'fr' ? 'Contenus proposés par l’IA' : 'AI content suggestions'}</Text>
                    <Text style={styles.aiDisclaimer}>{activeLanguage === 'fr' ? 'Tout reste en brouillon. Les produits ne sont ni publiés ni ajoutés au stock.' : 'Everything remains a draft. Products are not published or added to inventory.'}</Text>
                    {!!aiDraft.contentDraft.businessHighlights?.length && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Atouts proposés (à vérifier)' : 'Suggested strengths (review first)'} · {aiDraft.contentDraft.businessHighlights.join(' · ')}</Text>}
                    {!!aiDraft.contentDraft.suggestedCategories?.length && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Catégories' : 'Categories'} · {aiDraft.contentDraft.suggestedCategories.join(' · ')}</Text>}
                    {!!aiDraft.contentDraft.businessTags?.length && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Tags' : 'Tags'} · {aiDraft.contentDraft.businessTags.join(' · ')}</Text>}
                    {!!aiDraft.contentDraft.welcomeMessage && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Accueil' : 'Welcome'} · {aiDraft.contentDraft.welcomeMessage}</Text>}
                    {!!aiDraft.contentDraft.suggestedProducts?.length && (
                      <>
                        <Text style={styles.aiResultLabel}>{activeLanguage === 'fr' ? 'Idées de produits' : 'Product ideas'} · {selectedAiProductIndexes.length}/{aiDraft.contentDraft.suggestedProducts.length}</Text>
                        {aiDraft.contentDraft.suggestedProducts.map((product, index) => (
                          <View key={`${product.name}-${index}`} style={styles.aiServiceRow}>
                            <View style={styles.aiServiceCopy}>
                              <Text style={styles.aiServiceName}>{product.name}</Text>
                              {!!product.category && <Text style={styles.aiResultText}>{product.category}</Text>}
                              {!!product.description && <Text style={styles.aiResultText}>{product.description}</Text>}
                            </View>
                            <Text style={styles.aiServiceMeta}>{product.suggestedPrice == null ? '' : `${product.suggestedPrice}${product.currency ? ` ${product.currency}` : ''}`}</Text>
                            <GoonSwitch
                              value={selectedAiProductIndexes.includes(index)}
                              onValueChange={(enabled) => setSelectedAiProductIndexes((current) => (
                                enabled
                                  ? [...new Set([...current, index])].sort((left, right) => left - right)
                                  : current.filter((selectedIndex) => selectedIndex !== index)
                              ))}
                              trackColor={{ false: '#4A3A63', true: C.orange }}
                              thumbColor="#FFFFFF"
                              accessibilityLabel={`${activeLanguage === 'fr' ? 'Inclure l’idée' : 'Include idea'} ${product.name}`}
                            />
                          </View>
                        ))}
                      </>
                    )}
                    {!!aiDraft.contentDraft.logoIdeas?.length && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Pistes de logo' : 'Logo concepts'} · {aiDraft.contentDraft.logoIdeas.join(' · ')}</Text>}
                    {!!aiDraft.contentDraft.coverImageIdeas?.length && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Pistes de couverture' : 'Cover concepts'} · {aiDraft.contentDraft.coverImageIdeas.join(' · ')}</Text>}
                    {!!aiDraft.contentDraft.defaultNotifications?.length && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Notifications suggérées' : 'Suggested notifications'} · {aiDraft.contentDraft.defaultNotifications.map((item) => item.title).join(' · ')}</Text>}
                    {!!aiDraft.contentDraft.policies?.length && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Politiques (brouillons)' : 'Policy drafts'} · {aiDraft.contentDraft.policies.map((item) => item.title).join(' · ')}</Text>}
                    {!!aiDraft.contentDraft.faqs?.length && <Text style={styles.aiResultText}>FAQ · {aiDraft.contentDraft.faqs.map((item) => item.question).join(' · ')}</Text>}
                    {!!aiDraft.contentDraft.termsOfService && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Conditions d’utilisation proposées' : 'Suggested terms'} · {aiDraft.contentDraft.termsOfService}</Text>}
                    {!!aiDraft.contentDraft.privacyPolicy && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Confidentialité proposée' : 'Suggested privacy policy'} · {aiDraft.contentDraft.privacyPolicy}</Text>}
                  </>
                )}
                {!!aiDraft.services?.length && (
                  <>
                    <Text style={styles.aiResultLabel}>
                      {activeLanguage === 'fr' ? 'Services à inclure à la création' : 'Services to include at launch'}
                      {' · '}{selectedAiServiceIndexes.length}/{aiDraft.services.length}
                    </Text>
                    {!!aiDraft.serviceCategories?.length && (
                      <Text style={styles.aiResultText}>
                        {activeLanguage === 'fr' ? `Catégories de services (${aiDraft.serviceCategories.length})` : `Service categories (${aiDraft.serviceCategories.length})`}
                        {' · '}{aiDraft.serviceCategories.join(' · ')}
                      </Text>
                    )}
                    <Text style={styles.aiDisclaimer}>
                      {activeLanguage === 'fr'
                        ? 'Les noms et descriptions cochés seront ajoutés comme brouillons. Les prix et durées restent à configurer.'
                        : 'Selected names and descriptions will be added as drafts. Prices and durations still need to be set.'}
                    </Text>
                    {aiDraft.services.map((service, index) => (
                      <View key={`${service.name}-${index}`} style={styles.aiServiceRow}>
                        <View style={styles.aiServiceCopy}>
                          <Text style={styles.aiServiceName}>{service.name}</Text>
                          {!!service.description && <Text style={styles.aiResultText}>{service.description}</Text>}
                          {!!service.category && <Text style={styles.aiResultText}>{activeLanguage === 'fr' ? 'Catégorie' : 'Category'} · {service.category}</Text>}
                        </View>
                        <Text style={styles.aiServiceMeta}>
                          {service.suggestedPrice === null ? '' : `${service.suggestedPrice}${service.currency ? ` ${service.currency}` : ''}`}
                          {service.durationMinutes ? ` · ${service.durationMinutes} min` : ''}
                        </Text>
                        <GoonSwitch
                          value={selectedAiServiceIndexes.includes(index)}
                          onValueChange={(enabled) => setSelectedAiServiceIndexes((current) => (
                            enabled
                              ? [...new Set([...current, index])].sort((a, b) => a - b)
                              : current.filter((selectedIndex) => selectedIndex !== index)
                          ))}
                          trackColor={{ false: '#4A3A63', true: C.orange }}
                          thumbColor="#FFFFFF"
                          accessibilityLabel={`${activeLanguage === 'fr' ? 'Inclure' : 'Include'} ${service.name}`}
                        />
                      </View>
                    ))}
                  </>
                )}
                {!!aiDraft.seoKeywords?.length && (
                  <Text style={styles.aiKeywords}>{tr('aiKeywords', 'Mots-clés')}: {aiDraft.seoKeywords.join(' · ')}</Text>
                )}
              </View>
            )}
          </View>

          {/* Infos principales */}
          <SectionLabel text={ui.sectionMainInfo} />
          <FieldCard>
            <Field
              icon={<Building2 size={18} color={C.purple} strokeWidth={2.2} />}
              label={ui.companyNameRequiredLabel}
              placeholder={t('companyNamePlaceholderEx', 'Ex : Ahmed Company')}
              value={name}
              onChangeText={setName}
              maxLength={60}
            />
            <Field
              icon={<FileText size={18} color={C.purple} strokeWidth={2.2} />}
              label={t('description')}
              placeholder={t('describeActivity', 'Décrivez votre activité en quelques mots…')}
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={280}
            />
          </FieldCard>

          {/* Catégorie */}
          <SectionLabel text={ui.sectionCategories} />
          <Text style={styles.categoryHelperText}>
            {tr(
              'primaryBusinessTypeHint',
              activeLanguage === 'fr'
                ? 'Choisis d’abord le domaine principal. Tu peux ensuite ajouter des secteurs complémentaires.'
                : 'Choose the main business type first. You can add complementary sectors afterward.',
            )}
          </Text>
          <Text style={styles.primaryTypeText}>
            {selectedCategory
              ? `${tr('primaryBusinessType', activeLanguage === 'fr' ? 'Domaine principal' : 'Main business type')}: ${selectedCategory.label}`
              : tr('chooseBusinessType', activeLanguage === 'fr' ? 'Sélectionne un domaine principal' : 'Select a main business type')}
          </Text>
          <TextInput
            value={categorySearch}
            onChangeText={setCategorySearch}
            placeholder={tr('searchBusinessTypes', 'Rechercher un domaine')}
            placeholderTextColor={C.textSecondary}
            style={styles.categorySearch}
            accessibilityLabel={tr('searchBusinessTypes', 'Rechercher un domaine')}
          />
          <View style={styles.categoryGrid}>
            {filteredCategories.map((cat) => {
              const selectionIndex = selectedCategoryIds.indexOf(cat.id);
              const isSelected = selectionIndex >= 0;
              const isPrimary = selectionIndex === 0;
              return (
                <TouchableOpacity
                  key={cat.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${cat.label}${isPrimary ? (activeLanguage === 'fr' ? ', domaine principal' : ', main business type') : isSelected ? (activeLanguage === 'fr' ? ', secteur complémentaire' : ', complementary sector') : ''}`}
                  style={[
                    styles.catChip,
                    isSelected && styles.catChipSelected,
                    isPrimary && styles.catChipPrimary,
                  ]}
                  onPress={() => toggleCategory(cat.id)}
                  activeOpacity={0.78}
                >
                  <View style={[styles.catChipIconWrap, isSelected && styles.catChipIconWrapSelected]}>
                    <Text style={styles.catChipIcon}>{cat.icon}</Text>
                  </View>
                  <Text style={[styles.catChipLabel, isSelected && styles.catChipLabelSelected]}>
                    {cat.label}
                  </Text>
                  <Text style={[styles.catChipSubLabel, isSelected && styles.catChipSubLabelSelected]}>
                    {getCategorySubtitle(cat.id, t)}
                  </Text>
                  {isSelected && (
                    <View style={[styles.catChipRank, isPrimary && styles.catChipRankPrimary]}>
                      <Text style={[styles.catChipRankText, isPrimary && styles.catChipRankTextPrimary]}>
                        {selectionIndex + 1}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
          {!!previewModuleKeys.length && (
            <View style={styles.modulePreview}>
              <Text style={styles.modulePreviewTitle}>{tr('modulesEnabledForBusiness', 'Modules prévus pour ce domaine')}</Text>
              <View style={styles.modulePreviewList}>
                {previewModuleKeys.map((moduleKey) => (
                  <View key={moduleKey} style={styles.modulePreviewChip}>
                    <Text style={styles.modulePreviewText}>{getBusinessModuleLabel(moduleKey, activeLanguage)}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          <SectionLabel text={tr(
            'businessDesignStyle',
            activeLanguage === 'fr' ? 'Style de votre vitrine' : 'Storefront design',
          )} />
          <Text style={styles.categoryHelperText}>
            {tr(
              'businessDesignHint',
              activeLanguage === 'fr'
                ? 'Choisissez une direction visuelle. Elle sera appliquée à la vitrine de votre entreprise.'
                : 'Choose a visual direction. It will be applied to your business storefront.',
            )}
          </Text>
          <View style={styles.vitrineBlock}>
            <CompanyDesignPicker
              selectedId={designPresetId}
              recommendedId={recommendBusinessDesignPresetId(selectedCategoryIds[0] || defaultCategoryId)}
              onSelect={setDesignPresetId}
              language={activeLanguage}
              companyName={name}
              description={description}
              location={location}
              categoryIcon={selectedCategory?.icon}
              categoryVisual={getCompanyCategoryVisual(
                selectedCategoryIds[0],
                localizedCategories,
                tr('sectorsLabel', 'Business'),
                'signature',
              )}
            />
          </View>

          <SectionLabel text={activeLanguage === 'fr' ? 'Structure de la vitrine' : 'Storefront structure'} />
          <Text style={styles.categoryHelperText}>
            {activeLanguage === 'fr'
              ? 'Choisis une organisation adaptée au métier, puis active les sections utiles.'
              : 'Choose a business layout, then enable the sections you need.'}
          </Text>
          <View style={styles.vitrineBlock}>
            <BusinessExperiencePicker
              value={businessExperience}
              onChange={setBusinessExperience}
              language={activeLanguage}
            />
          </View>

          <View style={styles.templateOption}>
            <View style={styles.templateIconWrap}>
              <FileText size={18} color={C.purple} strokeWidth={2.2} />
            </View>
            <View style={styles.templateOptionCopy}>
              <Text style={styles.templateOptionTitle}>
                {activeLanguage === 'fr' ? 'Modèle prêt à personnaliser' : 'Starter workspace template'}
              </Text>
              <Text style={styles.templateOptionSubtitle}>
                {activeLanguage === 'fr'
                  ? 'Ajoute une couverture, une galerie et des services exemples modifiables.'
                  : 'Adds a cover, gallery, and editable example services.'}
              </Text>
            </View>
            <GoonSwitch
              value={useStarterTemplate}
              onValueChange={setUseStarterTemplate}
              trackColor={{ false: '#E5D8F2', true: C.purple }}
              thumbColor="#FFFFFF"
              accessibilityLabel={activeLanguage === 'fr' ? 'Créer avec un modèle de départ' : 'Create with a starter template'}
            />
          </View>

          {/* Contact */}
          <SectionLabel text={ui.sectionContact} />
          <View style={styles.contactCard}>
            <ContactField
              icon={<Phone size={18} color={C.purple} strokeWidth={2.2} />}
              label={t('phone')}
              placeholder={t('phonePlaceholderEx', '+221 77 000 00 00')}
              value={phone}
              onChangeText={handlePhoneChange}
              keyboardType="number-pad"
              autoComplete="tel"
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={15}
            />
            <ContactField
              icon={<Mail size={18} color={C.purple} strokeWidth={2.2} />}
              label={t('email')}
              placeholder={t('emailPlaceholderEx', 'contact@entreprise.com')}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <ContactField
              icon={<Globe size={18} color={C.purple} strokeWidth={2.2} />}
              label={t('website')}
              placeholder={t('websitePlaceholderEx', 'https://www.entreprise.com')}
              value={website}
              onChangeText={setWebsite}
              keyboardType="url"
              autoComplete="url"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          {/* Localisation */}
          <SectionLabel text={ui.sectionLocation} />
          <FieldCard>
            <Field
              icon={<MapPin size={18} color={C.purple} strokeWidth={2.2} />}
              label={ui.addressCity}
              placeholder={t('locationPlaceholderEx', 'Ex : Dakar, Sénégal')}
              value={location}
              editable={!locating}
              onChangeText={(value) => {
                setLocation(value);
                setLatitude('');
                setLongitude('');
                setLocationAccuracy(null);
                setLocationUpdatedAt(null);
              }}
            />
            <TouchableOpacity style={[styles.geoBtn, locating && styles.geoBtnDisabled]} onPress={locateAddress} disabled={locating} activeOpacity={0.82}>
              <MapPin size={16} color={C.purple} strokeWidth={2.3} />
              <Text style={styles.geoBtnText}>{activeLanguage === 'fr' ? 'Rechercher cette adresse' : 'Find this address'}</Text>
            </TouchableOpacity>
            {!!location && !latitude && !longitude && (
              <Text style={styles.coordMeta}>{activeLanguage === 'fr' ? 'Adresse non localisee : les alertes de proximite ne seront pas disponibles.' : 'Address not located: nearby alerts will not be available.'}</Text>
            )}
            <TouchableOpacity
              style={[styles.geoBtn, locating && styles.geoBtnDisabled]}
              onPress={getMyLocation}
              disabled={locating}
            >
              {locating ? (
                <ActivityIndicator size="small" color={C.purple} />
              ) : (
                <MapPin size={16} color={C.purple} strokeWidth={2.3} />
              )}
              <Text style={styles.geoBtnText}>
                {locating ? ui.detectingLocation : ui.detectMyLocation}
              </Text>
            </TouchableOpacity>
            {(latitude || longitude) && (
              <>
                    <View style={styles.coordsDisplay}>
                  <Text style={styles.coordLabel}>{ui.latitudeLabel}: <Text style={styles.coordValue}>{parseFloat(latitude).toFixed(4)}</Text></Text>
                  <Text style={styles.coordLabel}>{ui.longitudeLabel}: <Text style={styles.coordValue}>{parseFloat(longitude).toFixed(4)}</Text></Text>
                  {locationAccuracy !== null && (
                    <Text style={styles.coordLabel}>{ui.gpsPrecisionLabel}: <Text style={styles.coordValue}>~{locationAccuracy} m</Text></Text>
                  )}
                  {locationUpdatedAt && (
                    <Text style={styles.coordMeta}>{ui.updatedAtLabel}: {locationUpdatedAt.toLocaleTimeString()}</Text>
                  )}
                </View>
              </>
            )}
            <BusinessServiceAreaEditor
              location={locationDetails}
              onLocationChange={setLocationDetails}
              serviceArea={serviceArea}
              onServiceAreaChange={setServiceArea}
              businessTypeId={selectedCategoryIds[0] || defaultCategoryId}
              isFrench={activeLanguage === 'fr'}
              disabled={loading || locating}
              accentColor={C.purple}
            />
          </FieldCard>

          {/* Image de Background */}
          <SectionLabel text={ui.sectionBackgroundImage} />
          <Text style={styles.categoryHelperText}>{ui.backgroundImageHint}</Text>
          <View style={styles.backgroundSection}>
            <TouchableOpacity
              style={styles.backgroundPicker}
              onPress={pickBackgroundImage}
              disabled={uploadingImage}
            >
              {backgroundImage ? (
                <View style={styles.backgroundPreviewContainer}>
                  <Image source={{ uri: backgroundImage }} style={styles.backgroundPreview} />
                  <TouchableOpacity style={styles.removeBgBtn} onPress={removeBackgroundImage} accessibilityRole="button" accessibilityLabel={t('cancelLabel', 'Annuler')}>
                    <X size={16} color="#FFFFFF" strokeWidth={2.8} />
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.backgroundPlaceholder}>
                  <View style={styles.bgIconWrap}>
                    <ImageIcon size={22} color={C.purple} strokeWidth={2.1} />
                  </View>
                  <Text style={styles.bgPlaceholderText}>{tr('addImage', 'Ajouter image')}</Text>
                  <Text style={styles.bgPlaceholderSub}>{ui.landscapeRecommended}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          {/* Options */}
          <SectionLabel text={ui.sectionOptions} />
          <View style={styles.optionCard}>
            <View style={styles.optionRow}>
              <View style={styles.optionLeft}>
                <View style={styles.optionIconWrap}>
                  <CheckCircle2 size={20} color={C.purple} strokeWidth={2.2} />
                </View>
                <View style={styles.optionCopy}>
                  <Text style={styles.optionLabel}>{t('verifiedCompany', 'Entreprise vérifiée')}</Text>
                  <Text style={styles.optionSub}>{t('verifiedAdminNote', 'La vérification est effectuée par l’équipe GoOn après contrôle. Le badge de confiance s’affiche ensuite sur votre fiche.')}</Text>
                </View>
              </View>
            </View>
          </View>

          {!isValid && name.length > 0 && (
            <Text style={styles.validationHint}>{t('nameTooShort', 'Le nom doit contenir au moins 2 caractères.')}</Text>
          )}

          <TouchableOpacity
            style={[styles.createBtn, (!isValid || loading || uploadingImage || locating) && styles.createBtnDisabled]}
            onPress={handleCreate}
            disabled={!isValid || loading || uploadingImage || locating}
            activeOpacity={0.85}
          >
            {loading || uploadingImage ? (
              <ActivityIndicator color={C.white} />
            ) : (
              <>
                <Building2 size={19} color="#FFFFFF" strokeWidth={2.4} />
                <Text style={styles.createBtnText}>{t('createCompanyBtn', "Créer l'entreprise")}</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={{ height: 40 }} />
        </ScrollView>
      </View>
  );
  if (Platform.OS === 'ios') return screenContent;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      {screenContent}
    </KeyboardAvoidingView>
  );
}

// Styles
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 24 },

  header: {
    flex: 0, flexGrow: 0, flexShrink: 0, backgroundColor: C.purple, overflow: 'hidden',
    borderBottomLeftRadius: 24, borderBottomRightRadius: 24,
    shadowColor: '#4B0F72', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 14, elevation: 8,
  },
  headerOrbOne: { position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(244,119,50,0.24)', top: -95, right: -45 },
  headerOrbTwo: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(255,255,255,0.10)', bottom: -75, left: -20 },
  navRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  navCancelBtn: { minWidth: 80, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.16)' },
  navCancel: { fontSize: 12.5, fontWeight: '600', color: 'rgba(255,255,255,0.95)' },
  navTitle: { flex: 1, textAlign: 'center', fontSize: 16.5, fontWeight: '800', color: C.white, letterSpacing: 0.2 },
  navCreateBtn: { minWidth: 80, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.orange, shadowColor: '#1A081F', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.25, shadowRadius: 6, elevation: 4 },
  navCreateBtnDisabled: { opacity: 0.45, shadowOpacity: 0 },
  navCreate: { fontSize: 13, fontWeight: '800', color: C.white },

  sectionLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 22, marginBottom: 12, marginHorizontal: 16 },
  sectionLabelBar: { width: 4, height: 14, borderRadius: 2, backgroundColor: C.purple },
  sectionLabel: { fontSize: 11, fontWeight: '800', color: C.purpleDark, letterSpacing: 1.1 },

  logoSection: { alignItems: 'center', marginHorizontal: 16, marginBottom: 8, position: 'relative' },
  logoOuter: { width: 128, height: 128, borderRadius: 64, backgroundColor: 'rgba(139,47,201,0.07)', alignItems: 'center', justifyContent: 'center' },
  logoPicker: { alignItems: 'center', justifyContent: 'center', width: 112, height: 112, borderRadius: 56, overflow: 'hidden' },
  logoPreviewContainer: { width: 112, height: 112, borderRadius: 56, position: 'relative' },
  logoPreview: { width: 112, height: 112, borderRadius: 56, resizeMode: 'cover' },
  logoEditBadge: { position: 'absolute', bottom: 0, right: 4, width: 30, height: 30, borderRadius: 15, backgroundColor: C.orange, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: C.white },
  removeLogoBtn: { position: 'absolute', top: 2, right: 2, backgroundColor: 'rgba(26,15,38,0.74)', borderRadius: 14, width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)' },
  removeLogoText: { color: '#fff', fontSize: 12, fontWeight: 'bold' },
  logoPlaceholder: { width: 112, height: 112, borderRadius: 56, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.purple, borderStyle: 'dashed', paddingHorizontal: 10 },
  logoCameraWrap: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.purple, alignItems: 'center', justifyContent: 'center', marginBottom: 6, shadowColor: C.purple, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 6, elevation: 3 },
  logoPlaceholderIcon: { fontSize: 32, marginBottom: 6 },
  logoPlaceholderText: { fontSize: 11, color: C.purpleDark, fontWeight: '800', textAlign: 'center' },
  logoPlaceholderSub: { textAlign: 'center', fontSize: 8.5, lineHeight: 11, color: C.textSecondary, marginTop: 2 },
  uploadingOverlay: { position: 'absolute', width: 112, height: 112, borderRadius: 56, backgroundColor: 'rgba(255,255,255,0.88)', alignItems: 'center', justifyContent: 'center' },
  uploadingText: { fontSize: 10, color: C.purple, marginTop: 6, fontWeight: '600' },

  fieldCard: { backgroundColor: C.card, borderRadius: 22, marginHorizontal: 16, padding: 10, gap: 8, borderWidth: 1, borderColor: C.separator, shadowColor: '#4B0F72', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.06, shadowRadius: 14, elevation: 2 },
  field: { paddingHorizontal: 12, paddingVertical: 12, borderRadius: 16, backgroundColor: '#FBF9FE', borderWidth: 1, borderColor: '#F4EEFA' },
  fieldHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  fieldIconWrap: { width: 30, height: 30, borderRadius: 10, backgroundColor: C.purpleLight, alignItems: 'center', justifyContent: 'center' },
  fieldIcon: { fontSize: 18 },
  fieldLabel: { flex: 1, fontSize: 12, fontWeight: '700', color: C.textSecondary, letterSpacing: 0.2 },
  fieldInput: { fontSize: 15, color: C.textPrimary, padding: 0, paddingLeft: 38 },

  contactCard: { backgroundColor: C.card, borderRadius: 22, marginHorizontal: 16, padding: 12, gap: 10, borderWidth: 1, borderColor: C.separator, shadowColor: '#4B0F72', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.06, shadowRadius: 14, elevation: 2 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 16, backgroundColor: '#FBF9FE', borderWidth: 1, borderColor: '#F1E9FA' },
  contactIconWrap: { width: 40, height: 40, borderRadius: 14, backgroundColor: C.purpleLight, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  contactBody: { flex: 1, minWidth: 0, gap: 3 },
  contactLabel: { fontSize: 11, fontWeight: '800', color: C.textSecondary, letterSpacing: 0.2 },
  contactInput: { fontSize: 15, color: C.textPrimary, padding: 0, paddingVertical: 2, minHeight: 24 },
  fieldInputMulti: { minHeight: 72, textAlignVertical: 'top' },
  fieldDivider: { height: 0 },
  charCount: { fontSize: 10, color: C.textTertiary, textAlign: 'right', marginTop: 4 },

  aiCard: { marginHorizontal: 16, marginTop: 18, padding: 18, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(244,119,50,0.42)', backgroundColor: '#26123D', overflow: 'hidden', shadowColor: '#1B0A2E', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.22, shadowRadius: 18, elevation: 6 },
  aiGlowOne: { position: 'absolute', width: 170, height: 170, borderRadius: 85, backgroundColor: 'rgba(139,47,201,0.55)', top: -95, right: -45 },
  aiGlowTwo: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(244,119,50,0.18)', bottom: -75, left: -35 },
  aiHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  aiIconRing: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(244,119,50,0.18)', borderWidth: 1, borderColor: 'rgba(244,119,50,0.45)' },
  aiIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: C.orange },
  aiHeadingText: { flex: 1 },
  aiTitle: { color: C.white, fontSize: 16, fontWeight: '800', letterSpacing: 0.2 },
  aiSubtitle: { color: '#CBB9E6', fontSize: 12, lineHeight: 17, marginTop: 3 },
  aiPromptInput: { minHeight: 78, marginTop: 15, paddingHorizontal: 13, paddingVertical: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.96)', color: C.textPrimary, textAlignVertical: 'top', fontSize: 14 },
  aiGenerateButton: { minHeight: 48, marginTop: 11, paddingHorizontal: 16, borderRadius: 14, backgroundColor: C.orange, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, shadowColor: C.orange, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.35, shadowRadius: 10, elevation: 4 },
  aiGenerateButtonDisabled: { opacity: 0.55, shadowOpacity: 0 },
  aiGenerateButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  aiResult: { marginTop: 16, paddingTop: 15, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.18)' },
  aiResultTitle: { color: C.white, fontSize: 14, fontWeight: '800', marginBottom: 8 },
  aiSlogan: { color: '#FFB48A', fontSize: 14, fontWeight: '700', marginBottom: 6 },
  aiResultText: { color: '#D8CBEA', fontSize: 12, lineHeight: 18 },
  aiResultLabel: { color: '#FFD2B5', fontSize: 11, fontWeight: '800', marginTop: 12, marginBottom: 7, letterSpacing: 0.3 },
  aiModuleList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  aiModule: { overflow: 'hidden', borderRadius: 9, backgroundColor: 'rgba(139,47,201,0.45)', color: '#F1E5FF', paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, fontWeight: '700' },
  aiServiceRow: { minHeight: 42, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  aiServiceCopy: { flex: 1 },
  aiServiceName: { color: C.white, fontSize: 12, fontWeight: '700' },
  aiServiceMeta: { color: '#CBB9E6', fontSize: 11, textAlign: 'right' },
  aiDisclaimer: { color: '#BCA8DA', fontSize: 10, lineHeight: 15, marginBottom: 6 },
  aiKeywords: { color: '#CBB9E6', fontSize: 11, marginTop: 12, lineHeight: 16 },
  templateOption: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: C.separator, backgroundColor: '#FFFFFF', shadowColor: '#4B0F72', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 10, elevation: 2 },
  templateIconWrap: { width: 40, height: 40, borderRadius: 13, backgroundColor: C.purpleLight, alignItems: 'center', justifyContent: 'center' },
  templateOptionCopy: { flex: 1 },
  templateOptionTitle: { color: C.textPrimary, fontSize: 13, fontWeight: '800' },
  templateOptionSubtitle: { color: C.textSecondary, fontSize: 11, lineHeight: 16, marginTop: 4 },

  categoryHelperText: { fontSize: 12, lineHeight: 17, color: C.textSecondary, marginHorizontal: 16, marginBottom: 12 },
  vitrineBlock: { paddingHorizontal: 16 },
  primaryTypeText: { color: C.purpleDark, fontSize: 13, fontWeight: '700', marginHorizontal: 16, marginBottom: 8 },
  categorySearch: { minHeight: 46, marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: C.separator, borderRadius: 14, backgroundColor: C.card, color: C.textPrimary },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 16, rowGap: 10, columnGap: 8 },
  modulePreview: { marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: C.separator, backgroundColor: C.card },
  modulePreviewTitle: { color: C.textPrimary, fontSize: 12, fontWeight: '800', marginBottom: 8 },
  modulePreviewList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  modulePreviewChip: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 9, backgroundColor: C.purpleLight },
  modulePreviewText: { color: C.purpleDark, fontSize: 10, fontWeight: '700' },
  catChip: {
    width: '48%',
    minHeight: 122,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.separator,
    backgroundColor: C.card,
    paddingHorizontal: 10,
    paddingVertical: 12,
    alignItems: 'center',
    shadowColor: '#4B0F72',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 9,
    elevation: 2,
  },
  catChipSelected: { borderColor: '#CDB5EA', backgroundColor: '#F8F2FE' },
  catChipPrimary: { borderColor: C.purple, borderWidth: 1.5, backgroundColor: '#F3E8FF', shadowColor: C.purple, shadowOpacity: 0.16, shadowRadius: 10 },
  catChipIconWrap: { width: 40, height: 40, borderRadius: 13, backgroundColor: '#F6EFFD', alignItems: 'center', justifyContent: 'center', marginBottom: 9 },
  catChipIconWrapSelected: { backgroundColor: '#EADBFA' },
  catChipIcon: { fontSize: 20 },
  catChipLabel: { fontSize: 12, lineHeight: 16, color: C.textPrimary, fontWeight: '700', textAlign: 'center' },
  catChipLabelSelected: { color: C.purpleDark },
  catChipSubLabel: { fontSize: 10, color: C.textSecondary, marginTop: 'auto', paddingTop: 4, textAlign: 'center' },
  catChipSubLabelSelected: { color: C.purpleDark },
  catChipRank: { position: 'absolute', top: 7, right: 7, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#CDB5EA' },
  catChipRankPrimary: { backgroundColor: C.orange, borderColor: C.orange },
  catChipRankText: { color: C.purpleDark, fontSize: 10, fontWeight: '800' },
  catChipRankTextPrimary: { color: '#FFFFFF' },

  optionCard: { backgroundColor: C.card, borderRadius: 20, marginHorizontal: 16, overflow: 'hidden', borderWidth: 1, borderColor: C.separator, shadowColor: '#4B0F72', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.06, shadowRadius: 12, elevation: 2 },
  optionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, gap: 10 },
  optionLeft: { flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1 },
  optionIconWrap: { width: 40, height: 40, borderRadius: 13, backgroundColor: C.purpleLight, alignItems: 'center', justifyContent: 'center' },
  optionCopy: { flex: 1 },
  optionIcon: { fontSize: 24 },
  optionLabel: { fontSize: 14, fontWeight: '700', color: C.textPrimary },
  optionSub: { fontSize: 12, lineHeight: 16, color: C.textSecondary, marginTop: 2 },

  validationHint: { fontSize: 12, color: C.danger, textAlign: 'center', marginTop: 10 },

  createBtn: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: C.orange, marginHorizontal: 16, marginTop: 22, paddingVertical: 15, borderRadius: 18, shadowColor: C.orange, shadowOffset: { width: 0, height: 7 }, shadowOpacity: 0.32, shadowRadius: 12, elevation: 5 },
  createBtnDisabled: { opacity: 0.42, shadowOpacity: 0 },
  createBtnIcon: { fontSize: 20 },
  createBtnText: { fontSize: 16, fontWeight: '800', color: C.white, letterSpacing: 0.2 },

  geoBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44, paddingVertical: 11, paddingHorizontal: 14, borderRadius: 12, backgroundColor: C.purpleLight },
  geoBtnDisabled: { opacity: 0.65 },
  geoBtnIcon: { fontSize: 16 },
  geoBtnText: { fontSize: 13, fontWeight: '700', color: C.purpleDark },

  coordsDisplay: { padding: 12, backgroundColor: C.purpleLight, borderRadius: 12, marginHorizontal: 0 },
  coordLabel: { fontSize: 12, color: C.textSecondary, marginBottom: 4 },
  coordValue: { fontWeight: '700', color: C.purpleDark },
  coordMeta: { fontSize: 11, color: C.textSecondary, marginTop: 2 },

  backgroundSection: { alignItems: 'center', marginHorizontal: 16, marginBottom: 16 },
  backgroundPicker: { width: '100%', minHeight: 164, borderRadius: 20, overflow: 'hidden' },
  backgroundPreviewContainer: { width: '100%', minHeight: 164, borderRadius: 20, position: 'relative' },
  backgroundPreview: { width: '100%', minHeight: 164, borderRadius: 20, resizeMode: 'cover' },
  removeBgBtn: { position: 'absolute', top: 9, right: 9, backgroundColor: 'rgba(26,15,38,0.74)', borderRadius: 17, width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)' },
  removeBgText: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  backgroundPlaceholder: { width: '100%', minHeight: 164, borderRadius: 20, backgroundColor: '#F3E9FD', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.purple, borderStyle: 'dashed', paddingHorizontal: 18 },
  bgIconWrap: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', marginBottom: 9, shadowColor: C.purple, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.16, shadowRadius: 6, elevation: 2 },
  bgPlaceholderIcon: { fontSize: 40, marginBottom: 8 },
  bgPlaceholderText: { fontSize: 14, color: C.purpleDark, fontWeight: '800' },
  bgPlaceholderSub: { fontSize: 11, color: C.textSecondary, marginTop: 4, textAlign: 'center' },
});