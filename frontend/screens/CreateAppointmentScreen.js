import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Linking,
  StatusBar,
  SafeAreaView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import GoonSwitch from '../components/GoonSwitch';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import {
  AlertCircle,
  Bell,
  Building2,
  Calendar,
  CalendarDays,
  Check,
  ChevronLeft,
  Clock,
  Clock3,
  FileText,
  Lock,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Video,
  ChevronRight,
  Wallet,
} from 'lucide-react-native';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { useHomeScreen } from '../hooks/useHomeScreen';
import {
  createAppointment,
  getCompanyById,
  getCompanyBookingAvailability,
  getPublicAppointmentPaymentOptions,
  holdAppointmentSlot,
  releaseAppointmentHold,
  joinAppointmentWaitlist,
} from '../services/api';
import { getVehicleRentalBillingUnits, getVehicleRentalPriceUnit, getVehicleRentalPriceUnitLabel } from '../utils/vehicleRentalPresentation';
import { useLanguage } from '../context/LanguageContext';

// ─── Palette (charte GoOn) ──────────────────────────────────────────────────
const T = GOON_DESIGN_TOKENS;
const C = {
  bg: T.color.light.background,
  card: T.color.light.surface,
  surfaceRaised: T.color.light.surfaceRaised,
  separator: '#ECE8F1',
  border: T.color.light.border,
  label: T.color.light.textMuted,
  primary: T.color.brand,
  primaryDark: T.color.brandPressed,
  primaryLight: '#F4EBFC',
  primaryMid: '#E7D3F6',
  danger: T.color.danger,
  success: T.color.success,
  warning: T.color.warning,
  textPrimary: T.color.light.text,
  textSecondary: T.color.inkSoft,
  textTertiary: '#8F8898',
  placeholder: '#8F8898',
};

const APPOINTMENT_TYPES = [
  { id: 'video', icon: '📹' },
  { id: 'audio', icon: '🎧' },
  { id: 'in_person', icon: '🏢' },
  { id: 'phone', icon: '📞' },
  { id: 'message', icon: '💬' },
];

const TYPE_ICONS = {
  video: Video,
  audio: Phone,
  in_person: Building2,
  phone: Phone,
  message: MessageCircle,
};

const DURATIONS = ['15 min', '30 min', '45 min', '1h', '1h30', '2h'];

const PRIORITIES = [
  { id: 'low', color: '#157347', bg: '#EAF6EF' },
  { id: 'normal', color: '#9A5B00', bg: '#FCF2E3' },
  { id: 'high', color: '#B42318', bg: '#FCEDEC' },
];

const REPEAT_OPTIONS = [
  { id: 'never' },
  { id: 'daily' },
  { id: 'weekly' },
  { id: 'monthly' },
];

const PRIVACY_OPTIONS = [
  { id: 'shared' },
  { id: 'private' },
];

const LOCALE_BY_LANGUAGE = {
  fr: 'fr-FR',
  en: 'en-US',
  es: 'es-ES',
  pt: 'pt-PT',
  zh: 'zh-CN',
  hi: 'hi-IN',
  ar: 'ar-SA',
  bn: 'bn-BD',
  ru: 'ru-RU',
  ja: 'ja-JP',
  de: 'de-DE',
  id: 'id-ID',
  ur: 'ur-PK',
};

const APPOINTMENT_COPY = {
  fr: {
    defaultUser: 'Utilisateur',
    autoRecipient: 'Destinataire automatique',
    reservationPrefix: 'Reservation',
    servicePrefix: 'Service',
    pricePrefix: 'Prix',
    repeatTitle: 'Repetition',
    repeatSubtitle: 'Choisir une frequence',
    privacyTitle: 'Confidentialite',
    privacySubtitle: 'Choisir la visibilite',
    impossibleTitle: 'Rendez-vous impossible',
    impossibleBody: 'Tu ne peux pas creer un rendez-vous avec ta propre entreprise. Connecte-toi avec un autre compte client pour tester ce flux.',
    videoLinkPrefix: 'Lien visio',
    audioLinkPrefix: 'Lien audio',
    messageAt: 'a',
    back: 'Retour',
    navTitle: 'Nouveau rendez-vous',
    sending: 'Envoi...',
    send: 'Envoyer',
    planning: 'Planification',
    heroSub: 'Compose un rendez-vous clair, pro et elegant.',
    chooseDate: 'Date a choisir',
    recipient: 'Destinataire',
    noOwner: 'Aucun proprietaire trouve pour cette entreprise.',
    selfHint: 'Tu es connecte avec le compte proprietaire de cette entreprise. Les rendez-vous doivent etre crees depuis un autre compte.',
    typeSection: 'Type de rendez-vous',
    dateTimeSection: 'Date et heure',
    datePlaceholder: 'Choisir la date (jour/mois/annee)',
    timePlaceholder: 'Choisir l\'heure',
    duration: 'Duree',
    details: 'Details',
    titlePlaceholder: 'Titre du rendez-vous',
    locationPlaceholder: 'Lieu ou lien de reunion',
    priority: 'Priorite',
    notes: 'Notes',
    notePlaceholder: 'Ordre du jour, documents a preparer...',
    options: 'Options',
    reminder: 'Rappel',
    reminderSub: '15 min avant',
    repetition: 'Repetition',
    privacy: 'Confidentialite',
    missingPrefix: 'Manquant : ',
    missingDifferentAccount: 'un compte client different',
    missingRecipient: 'destinataire',
    missingTitle: 'titre',
    missingDateTime: 'date et heure',
    creating: 'Creation en cours...',
    confirm: 'Confirmer le rendez-vous',
    typeVideoLabel: 'Visio',
    typeVideoSub: 'Lien auto-genere',
    typeAudioLabel: 'Appel audio',
    typeAudioSub: 'Lien audio auto-genere',
    typeInPersonLabel: 'Presentiel',
    typeInPersonSub: 'Lieu a preciser',
    typePhoneLabel: 'Telephone',
    typePhoneSub: 'Audio uniquement',
    typeMessageLabel: 'Message',
    typeMessageSub: 'Notification push',
    priorityLow: 'Faible',
    priorityNormal: 'Normale',
    priorityHigh: 'Urgente',
    repeatNever: 'Jamais',
    repeatDaily: 'Tous les jours',
    repeatWeekly: 'Chaque semaine',
    repeatMonthly: 'Chaque mois',
    privacyShared: 'Partage avec le destinataire',
    privacyPrivate: 'Prive (visible pour moi)',
    cancel: 'Annuler',
    datePickerConfirm: 'Confirmer',
    datePickerCancel: 'Annuler',
  },
  en: {
    defaultUser: 'User', autoRecipient: 'Automatic recipient', reservationPrefix: 'Booking', servicePrefix: 'Service', pricePrefix: 'Price',
    repeatTitle: 'Repeat', repeatSubtitle: 'Choose a frequency', privacyTitle: 'Privacy', privacySubtitle: 'Choose visibility',
    impossibleTitle: 'Appointment not allowed', impossibleBody: 'You cannot create an appointment with your own company. Sign in with another client account to test this flow.',
    videoLinkPrefix: 'Video link', audioLinkPrefix: 'Audio link', messageAt: 'at', back: 'Back', navTitle: 'New appointment', sending: 'Sending...', send: 'Send',
    planning: 'Planning', heroSub: 'Create a clear and professional appointment.', chooseDate: 'Choose date', recipient: 'Recipient',
    noOwner: 'No owner found for this company.', selfHint: 'You are signed in with the owner account of this company. Appointments must be created from another account.',
    typeSection: 'Appointment type', dateTimeSection: 'Date and time', datePlaceholder: 'Choose date (day/month/year)', timePlaceholder: 'Choose time',
    duration: 'Duration', details: 'Details', titlePlaceholder: 'Appointment title', locationPlaceholder: 'Location or meeting link',
    priority: 'Priority', notes: 'Notes', notePlaceholder: 'Agenda, documents to prepare...', options: 'Options', reminder: 'Reminder',
    reminderSub: '15 min before', repetition: 'Repeat', privacy: 'Privacy', missingPrefix: 'Missing: ', missingDifferentAccount: 'a different client account',
    missingRecipient: 'recipient', missingTitle: 'title', missingDateTime: 'date and time', creating: 'Creating...', confirm: 'Confirm appointment',
    typeVideoLabel: 'Video', typeVideoSub: 'Auto-generated link', typeAudioLabel: 'Audio call', typeAudioSub: 'Auto-generated audio link', typeInPersonLabel: 'In person', typeInPersonSub: 'Location required',
    typePhoneLabel: 'Phone', typePhoneSub: 'Audio only', typeMessageLabel: 'Message', typeMessageSub: 'Push notification',
    priorityLow: 'Low', priorityNormal: 'Normal', priorityHigh: 'Urgent', repeatNever: 'Never', repeatDaily: 'Every day',
    repeatWeekly: 'Every week', repeatMonthly: 'Every month', privacyShared: 'Shared with recipient', privacyPrivate: 'Private (visible to me)', cancel: 'Cancel', datePickerConfirm: 'Confirm', datePickerCancel: 'Cancel',
  },
  es: {
    defaultUser: 'Usuario', autoRecipient: 'Destinatario automatico', reservationPrefix: 'Reserva', servicePrefix: 'Servicio', pricePrefix: 'Precio',
    repeatTitle: 'Repeticion', repeatSubtitle: 'Elige una frecuencia', privacyTitle: 'Privacidad', privacySubtitle: 'Elige la visibilidad',
    impossibleTitle: 'Cita no permitida', impossibleBody: 'No puedes crear una cita con tu propia empresa. Inicia sesion con otra cuenta cliente para probar este flujo.',
    videoLinkPrefix: 'Enlace de video', audioLinkPrefix: 'Enlace de audio', messageAt: 'a las', back: 'Atras', navTitle: 'Nueva cita', sending: 'Enviando...', send: 'Enviar',
    planning: 'Planificacion', heroSub: 'Crea una cita clara y profesional.', chooseDate: 'Elegir fecha', recipient: 'Destinatario',
    noOwner: 'No se encontro propietario para esta empresa.', selfHint: 'Estas conectado con la cuenta propietaria de esta empresa. Las citas deben crearse desde otra cuenta.',
    typeSection: 'Tipo de cita', dateTimeSection: 'Fecha y hora', datePlaceholder: 'Elegir fecha (dia/mes/ano)', timePlaceholder: 'Elegir hora',
    duration: 'Duracion', details: 'Detalles', titlePlaceholder: 'Titulo de la cita', locationPlaceholder: 'Lugar o enlace de reunion',
    priority: 'Prioridad', notes: 'Notas', notePlaceholder: 'Agenda, documentos para preparar...', options: 'Opciones', reminder: 'Recordatorio',
    reminderSub: '15 min antes', repetition: 'Repeticion', privacy: 'Privacidad', missingPrefix: 'Falta: ', missingDifferentAccount: 'una cuenta cliente diferente',
    missingRecipient: 'destinatario', missingTitle: 'titulo', missingDateTime: 'fecha y hora', creating: 'Creando...', confirm: 'Confirmar cita',
    typeVideoLabel: 'Video', typeVideoSub: 'Enlace autogenerado', typeAudioLabel: 'Llamada de audio', typeAudioSub: 'Enlace de audio autogenerado', typeInPersonLabel: 'Presencial', typeInPersonSub: 'Lugar por definir',
    typePhoneLabel: 'Telefono', typePhoneSub: 'Solo audio', typeMessageLabel: 'Mensaje', typeMessageSub: 'Notificacion push',
    priorityLow: 'Baja', priorityNormal: 'Normal', priorityHigh: 'Urgente', repeatNever: 'Nunca', repeatDaily: 'Todos los dias',
    repeatWeekly: 'Cada semana', repeatMonthly: 'Cada mes', privacyShared: 'Compartido con el destinatario', privacyPrivate: 'Privado (visible para mi)', cancel: 'Cancelar', datePickerConfirm: 'Confirmar', datePickerCancel: 'Cancelar',
  },
  pt: {
    defaultUser: 'Usuario', autoRecipient: 'Destinatario automatico', reservationPrefix: 'Reserva', servicePrefix: 'Servico', pricePrefix: 'Preco',
    repeatTitle: 'Repeticao', repeatSubtitle: 'Escolha uma frequencia', privacyTitle: 'Privacidade', privacySubtitle: 'Escolha a visibilidade',
    impossibleTitle: 'Agendamento nao permitido', impossibleBody: 'Voce nao pode criar um agendamento para a propria empresa. Entre com outra conta de cliente para testar este fluxo.',
    videoLinkPrefix: 'Link de video', audioLinkPrefix: 'Link de audio', messageAt: 'as', back: 'Voltar', navTitle: 'Novo agendamento', sending: 'Enviando...', send: 'Enviar',
    planning: 'Planejamento', heroSub: 'Monte um agendamento claro e profissional.', chooseDate: 'Escolher data', recipient: 'Destinatario',
    noOwner: 'Nenhum proprietario encontrado para esta empresa.', selfHint: 'Voce esta conectado com a conta proprietaria desta empresa. Os agendamentos devem ser criados por outra conta.',
    typeSection: 'Tipo de agendamento', dateTimeSection: 'Data e hora', datePlaceholder: 'Escolher data (dia/mes/ano)', timePlaceholder: 'Escolher horario',
    duration: 'Duracao', details: 'Detalhes', titlePlaceholder: 'Titulo do agendamento', locationPlaceholder: 'Local ou link da reuniao',
    priority: 'Prioridade', notes: 'Notas', notePlaceholder: 'Agenda, documentos para preparar...', options: 'Opcoes', reminder: 'Lembrete',
    reminderSub: '15 min antes', repetition: 'Repeticao', privacy: 'Privacidade', missingPrefix: 'Faltando: ', missingDifferentAccount: 'uma conta de cliente diferente',
    missingRecipient: 'destinatario', missingTitle: 'titulo', missingDateTime: 'data e hora', creating: 'Criando...', confirm: 'Confirmar agendamento',
    typeVideoLabel: 'Video', typeVideoSub: 'Link gerado automaticamente', typeAudioLabel: 'Chamada de audio', typeAudioSub: 'Link de audio gerado automaticamente', typeInPersonLabel: 'Presencial', typeInPersonSub: 'Local a definir',
    typePhoneLabel: 'Telefone', typePhoneSub: 'Somente audio', typeMessageLabel: 'Mensagem', typeMessageSub: 'Notificacao push',
    priorityLow: 'Baixa', priorityNormal: 'Normal', priorityHigh: 'Urgente', repeatNever: 'Nunca', repeatDaily: 'Todos os dias',
    repeatWeekly: 'Toda semana', repeatMonthly: 'Todo mes', privacyShared: 'Compartilhado com o destinatario', privacyPrivate: 'Privado (visivel para mim)', cancel: 'Cancelar', datePickerConfirm: 'Confirmar', datePickerCancel: 'Cancelar',
  },
};

const APPOINTMENT_COPY_BY_LANGUAGE = {
  ...APPOINTMENT_COPY,
  zh: {
    ...APPOINTMENT_COPY.en,
    details: '详情',
    defaultUser: '用户',
    autoRecipient: '自动接收人',
    reservationPrefix: '预约',
    servicePrefix: '服务',
    pricePrefix: '价格',
    repeatTitle: '重复',
    repeatSubtitle: '选择频率',
    privacyTitle: '隐私',
    privacySubtitle: '选择可见性',
    impossibleTitle: '无法预约',
    impossibleBody: '你不能和自己的公司创建预约。请使用其他客户账号登录进行测试。',
    videoLinkPrefix: '视频链接',
    messageAt: '于',
    sending: '发送中...',
    heroSub: '创建清晰且专业的预约。',
    chooseDate: '选择日期',
    noOwner: '未找到该公司的所有者。',
    selfHint: '你正在使用所有者账号登录。请使用其他客户账号创建预约。',
    datePlaceholder: '选择日期（日/月/年）',
    timePlaceholder: '选择时间',
    notePlaceholder: '议程、需准备的资料...',
    privacy: '隐私',
    reminderSub: '15 分钟前',
    repetition: '重复',
    missingDifferentAccount: '另一个客户账号',
    creating: '创建中...',
    typeVideoSub: '自动生成链接',
    typeInPersonSub: '需要填写地点',
    typePhoneSub: '仅语音',
    typeMessageSub: '推送通知',
    repeatNever: '从不',
    repeatDaily: '每天',
    repeatWeekly: '每周',
    repeatMonthly: '每月',
    privacyShared: '与接收人共享',
    privacyPrivate: '私密（仅自己可见）',
  },
  hi: {
    ...APPOINTMENT_COPY.en,
    details: 'विवरण',
    defaultUser: 'उपयोगकर्ता',
    autoRecipient: 'स्वचालित प्राप्तकर्ता',
    reservationPrefix: 'अपॉइंटमेंट',
    servicePrefix: 'सेवा',
    pricePrefix: 'कीमत',
    repeatTitle: 'दोहराव',
    repeatSubtitle: 'आवृत्ति चुनें',
    privacyTitle: 'गोपनीयता',
    privacySubtitle: 'दृश्यता चुनें',
    impossibleTitle: 'अपॉइंटमेंट संभव नहीं',
    impossibleBody: 'आप अपनी कंपनी के साथ अपॉइंटमेंट नहीं बना सकते। कृपया किसी अन्य क्लाइंट खाते से साइन इन करें।',
    videoLinkPrefix: 'वीडियो लिंक',
    messageAt: 'पर',
    sending: 'भेजा जा रहा है...',
    heroSub: 'स्पष्ट और पेशेवर अपॉइंटमेंट बनाएं।',
    chooseDate: 'तारीख चुनें',
    noOwner: 'इस कंपनी के लिए कोई मालिक नहीं मिला।',
    selfHint: 'आप मालिक खाते से साइन इन हैं। अपॉइंटमेंट बनाने के लिए अलग क्लाइंट खाता उपयोग करें।',
    datePlaceholder: 'तारीख चुनें (दिन/महीना/साल)',
    timePlaceholder: 'समय चुनें',
    notePlaceholder: 'एजेंडा, तैयारी के दस्तावेज...',
    reminderSub: '15 मिनट पहले',
    privacy: 'गोपनीयता',
    repetition: 'दोहराव',
    missingDifferentAccount: 'अलग क्लाइंट खाता',
    creating: 'बनाया जा रहा है...',
    typeVideoSub: 'स्वचालित रूप से बना लिंक',
    typeInPersonSub: 'स्थान आवश्यक',
    typePhoneSub: 'केवल ऑडियो',
    typeMessageSub: 'पुश नोटिफिकेशन',
    repeatNever: 'कभी नहीं',
    repeatDaily: 'हर दिन',
    repeatWeekly: 'हर सप्ताह',
    repeatMonthly: 'हर महीने',
    privacyShared: 'प्राप्तकर्ता के साथ साझा',
    privacyPrivate: 'निजी (केवल मुझे दिखे)',
  },
  ar: {
    ...APPOINTMENT_COPY.en,
    details: 'التفاصيل',
    defaultUser: 'مستخدم',
    autoRecipient: 'مستلم تلقائي',
    reservationPrefix: 'حجز',
    servicePrefix: 'خدمة',
    pricePrefix: 'السعر',
    repeatTitle: 'التكرار',
    repeatSubtitle: 'اختر التكرار',
    privacyTitle: 'الخصوصية',
    privacySubtitle: 'اختر مستوى الرؤية',
    impossibleTitle: 'الموعد غير ممكن',
    impossibleBody: 'لا يمكنك إنشاء موعد مع شركتك الخاصة. سجّل الدخول بحساب عميل آخر.',
    videoLinkPrefix: 'رابط فيديو',
    messageAt: 'في',
    sending: 'جارٍ الإرسال...',
    heroSub: 'أنشئ موعدا واضحا واحترافيا.',
    chooseDate: 'اختر التاريخ',
    noOwner: 'لم يتم العثور على مالك لهذه الشركة.',
    selfHint: 'أنت مسجل بحساب المالك. استخدم حساب عميل آخر لإنشاء الموعد.',
    datePlaceholder: 'اختر التاريخ (يوم/شهر/سنة)',
    timePlaceholder: 'اختر الوقت',
    notePlaceholder: 'جدول الأعمال، مستندات التحضير...',
    reminderSub: 'قبل 15 دقيقة',
    privacy: 'الخصوصية',
    repetition: 'التكرار',
    missingDifferentAccount: 'حساب عميل آخر',
    creating: 'جارٍ الإنشاء...',
    typeVideoSub: 'رابط يتم إنشاؤه تلقائيا',
    typeInPersonSub: 'الموقع مطلوب',
    typePhoneSub: 'صوت فقط',
    typeMessageSub: 'إشعار فوري',
    repeatNever: 'أبدا',
    repeatDaily: 'يوميا',
    repeatWeekly: 'أسبوعيا',
    repeatMonthly: 'شهريا',
    privacyShared: 'مشترك مع المستلم',
    privacyPrivate: 'خاص (مرئي لي فقط)',
  },
  bn: {
    ...APPOINTMENT_COPY.en,
    details: 'বিস্তারিত',
    defaultUser: 'ব্যবহারকারী',
    autoRecipient: 'স্বয়ংক্রিয় প্রাপক',
    reservationPrefix: 'অ্যাপয়েন্টমেন্ট',
    servicePrefix: 'সেবা',
    pricePrefix: 'মূল্য',
    repeatTitle: 'পুনরাবৃত্তি',
    repeatSubtitle: 'পুনরাবৃত্তির হার নির্বাচন করুন',
    privacyTitle: 'গোপনীয়তা',
    privacySubtitle: 'দৃশ্যমানতা নির্বাচন করুন',
    impossibleTitle: 'অ্যাপয়েন্টমেন্ট করা যাবে না',
    impossibleBody: 'আপনি নিজের কোম্পানির সাথে অ্যাপয়েন্টমেন্ট তৈরি করতে পারবেন না। পরীক্ষা করতে অন্য ক্লায়েন্ট অ্যাকাউন্ট দিয়ে সাইন ইন করুন।',
    videoLinkPrefix: 'ভিডিও লিংক',
    messageAt: 'এ',
    sending: 'পাঠানো হচ্ছে...',
    heroSub: 'পরিষ্কার ও পেশাদার অ্যাপয়েন্টমেন্ট তৈরি করুন।',
    chooseDate: 'তারিখ নির্বাচন করুন',
    noOwner: 'এই কোম্পানির মালিক খুঁজে পাওয়া যায়নি।',
    selfHint: 'আপনি মালিক অ্যাকাউন্ট দিয়ে সাইন ইন আছেন। অ্যাপয়েন্টমেন্টের জন্য অন্য ক্লায়েন্ট অ্যাকাউন্ট ব্যবহার করুন।',
    datePlaceholder: 'তারিখ নির্বাচন করুন (দিন/মাস/বছর)',
    timePlaceholder: 'সময় নির্বাচন করুন',
    notePlaceholder: 'এজেন্ডা, প্রস্তুতির ডকুমেন্ট...',
    reminderSub: '১৫ মিনিট আগে',
    privacy: 'গোপনীয়তা',
    repetition: 'পুনরাবৃত্তি',
    missingDifferentAccount: 'ভিন্ন ক্লায়েন্ট অ্যাকাউন্ট',
    creating: 'তৈরি হচ্ছে...',
    typeVideoSub: 'স্বয়ংক্রিয়ভাবে তৈরি লিংক',
    typeInPersonSub: 'অবস্থান প্রয়োজন',
    typePhoneSub: 'শুধু অডিও',
    typeMessageSub: 'পুশ নোটিফিকেশন',
    repeatNever: 'কখনও নয়',
    repeatDaily: 'প্রতিদিন',
    repeatWeekly: 'প্রতি সপ্তাহে',
    repeatMonthly: 'প্রতি মাসে',
    privacyShared: 'প্রাপকের সাথে শেয়ার করা',
    privacyPrivate: 'ব্যক্তিগত (শুধু আমি দেখতে পাব)',
  },
  ru: {
    ...APPOINTMENT_COPY.en,
    details: 'Детали',
    defaultUser: 'Пользователь',
    autoRecipient: 'Автоматический получатель',
    reservationPrefix: 'Встреча',
    servicePrefix: 'Услуга',
    pricePrefix: 'Цена',
    repeatTitle: 'Повтор',
    repeatSubtitle: 'Выберите частоту',
    privacyTitle: 'Конфиденциальность',
    privacySubtitle: 'Выберите видимость',
    impossibleTitle: 'Встреча недоступна',
    impossibleBody: 'Нельзя создать встречу со своей компанией. Войдите с другого клиентского аккаунта.',
    videoLinkPrefix: 'Видеоссылка',
    messageAt: 'в',
    sending: 'Отправка...',
    heroSub: 'Создайте понятную и профессиональную встречу.',
    chooseDate: 'Выберите дату',
    noOwner: 'Владелец компании не найден.',
    selfHint: 'Вы вошли как владелец. Создавайте встречу из другого клиентского аккаунта.',
    datePlaceholder: 'Выберите дату (день/месяц/год)',
    timePlaceholder: 'Выберите время',
    notePlaceholder: 'Повестка, документы для подготовки...',
    reminderSub: 'За 15 мин',
    privacy: 'Конфиденциальность',
    repetition: 'Повтор',
    missingDifferentAccount: 'другой клиентский аккаунт',
    creating: 'Создание...',
    typeVideoSub: 'Ссылка создается автоматически',
    typeInPersonSub: 'Нужно указать место',
    typePhoneSub: 'Только аудио',
    typeMessageSub: 'Push-уведомление',
    repeatNever: 'Никогда',
    repeatDaily: 'Каждый день',
    repeatWeekly: 'Каждую неделю',
    repeatMonthly: 'Каждый месяц',
    privacyShared: 'Общий доступ с получателем',
    privacyPrivate: 'Личное (видно только мне)',
  },
  ja: {
    ...APPOINTMENT_COPY.en,
    details: '詳細',
    defaultUser: 'ユーザー',
    autoRecipient: '自動受信者',
    reservationPrefix: '予約',
    servicePrefix: 'サービス',
    pricePrefix: '価格',
    repeatTitle: '繰り返し',
    repeatSubtitle: '頻度を選択',
    privacyTitle: 'プライバシー',
    privacySubtitle: '公開範囲を選択',
    impossibleTitle: '予約できません',
    impossibleBody: '自分の会社には予約できません。別のクライアントアカウントでサインインしてください。',
    videoLinkPrefix: 'ビデオリンク',
    messageAt: 'に',
    sending: '送信中...',
    heroSub: '明確でプロフェッショナルな予約を作成します。',
    chooseDate: '日付を選択',
    noOwner: 'この会社のオーナーが見つかりません。',
    selfHint: 'オーナーアカウントでログイン中です。別のクライアントアカウントで予約を作成してください。',
    datePlaceholder: '日付を選択（日/月/年）',
    timePlaceholder: '時間を選択',
    notePlaceholder: '議題、準備する書類...',
    reminderSub: '15分前',
    privacy: 'プライバシー',
    repetition: '繰り返し',
    missingDifferentAccount: '別のクライアントアカウント',
    creating: '作成中...',
    typeVideoSub: '自動生成リンク',
    typeInPersonSub: '場所の入力が必要',
    typePhoneSub: '音声のみ',
    typeMessageSub: 'プッシュ通知',
    repeatNever: 'なし',
    repeatDaily: '毎日',
    repeatWeekly: '毎週',
    repeatMonthly: '毎月',
    privacyShared: '受信者と共有',
    privacyPrivate: '非公開（自分のみ表示）',
  },
  de: {
    ...APPOINTMENT_COPY.en,
    details: 'Details',
    defaultUser: 'Benutzer',
    autoRecipient: 'Automatischer Empfaenger',
    reservationPrefix: 'Buchung',
    servicePrefix: 'Service',
    pricePrefix: 'Preis',
    repeatTitle: 'Wiederholung',
    repeatSubtitle: 'Haeufigkeit waehlen',
    privacyTitle: 'Datenschutz',
    privacySubtitle: 'Sichtbarkeit waehlen',
    impossibleTitle: 'Termin nicht erlaubt',
    impossibleBody: 'Du kannst keinen Termin mit deiner eigenen Firma erstellen. Melde dich mit einem anderen Kundenkonto an.',
    videoLinkPrefix: 'Video-Link',
    messageAt: 'um',
    sending: 'Wird gesendet...',
    heroSub: 'Erstelle einen klaren und professionellen Termin.',
    chooseDate: 'Datum waehlen',
    noOwner: 'Kein Besitzer fuer diese Firma gefunden.',
    selfHint: 'Du bist mit dem Besitzerkonto angemeldet. Termine muessen mit einem anderen Kundenkonto erstellt werden.',
    datePlaceholder: 'Datum waehlen (Tag/Monat/Jahr)',
    timePlaceholder: 'Uhrzeit waehlen',
    notePlaceholder: 'Agenda, vorzubereitende Dokumente...',
    privacy: 'Datenschutz',
    reminderSub: '15 Min vorher',
    repetition: 'Wiederholung',
    missingDifferentAccount: 'ein anderes Kundenkonto',
    creating: 'Wird erstellt...',
    typeVideoSub: 'Automatisch erzeugter Link',
    typeInPersonSub: 'Ort erforderlich',
    typePhoneSub: 'Nur Audio',
    typeMessageSub: 'Push-Benachrichtigung',
    repeatNever: 'Nie',
    repeatDaily: 'Taeglich',
    repeatWeekly: 'Woechentlich',
    repeatMonthly: 'Monatlich',
    privacyShared: 'Mit Empfaenger teilen',
    privacyPrivate: 'Privat (nur fuer mich sichtbar)',
  },
  id: {
    ...APPOINTMENT_COPY.en,
    details: 'Rincian',
    defaultUser: 'Pengguna',
    autoRecipient: 'Penerima otomatis',
    reservationPrefix: 'Pemesanan',
    servicePrefix: 'Layanan',
    pricePrefix: 'Harga',
    repeatTitle: 'Ulangi',
    repeatSubtitle: 'Pilih frekuensi',
    privacyTitle: 'Privasi',
    privacySubtitle: 'Pilih visibilitas',
    impossibleTitle: 'Janji tidak diizinkan',
    impossibleBody: 'Anda tidak bisa membuat janji dengan perusahaan sendiri. Masuk dengan akun klien lain.',
    videoLinkPrefix: 'Tautan video',
    messageAt: 'pukul',
    sending: 'Mengirim...',
    heroSub: 'Buat janji yang jelas dan profesional.',
    chooseDate: 'Pilih tanggal',
    noOwner: 'Pemilik perusahaan tidak ditemukan.',
    selfHint: 'Anda masuk dengan akun pemilik. Janji harus dibuat dari akun klien lain.',
    datePlaceholder: 'Pilih tanggal (hari/bulan/tahun)',
    timePlaceholder: 'Pilih waktu',
    notePlaceholder: 'Agenda, dokumen yang perlu disiapkan...',
    privacy: 'Privasi',
    reminderSub: '15 menit sebelumnya',
    repetition: 'Ulangi',
    missingDifferentAccount: 'akun klien yang berbeda',
    creating: 'Membuat...',
    typeVideoSub: 'Tautan dibuat otomatis',
    typeInPersonSub: 'Lokasi wajib diisi',
    typePhoneSub: 'Hanya audio',
    typeMessageSub: 'Notifikasi push',
    repeatNever: 'Tidak pernah',
    repeatDaily: 'Setiap hari',
    repeatWeekly: 'Setiap minggu',
    repeatMonthly: 'Setiap bulan',
    privacyShared: 'Dibagikan dengan penerima',
    privacyPrivate: 'Pribadi (hanya saya yang lihat)',
  },
  ur: {
    ...APPOINTMENT_COPY.en,
    details: 'تفصیل',
    defaultUser: 'صارف',
    autoRecipient: 'خودکار وصول کنندہ',
    reservationPrefix: 'ملاقات',
    servicePrefix: 'سروس',
    pricePrefix: 'قیمت',
    repeatTitle: 'دہرائیں',
    repeatSubtitle: 'تعدد منتخب کریں',
    privacyTitle: 'رازداری',
    privacySubtitle: 'مرئیت منتخب کریں',
    impossibleTitle: 'ملاقات ممکن نہیں',
    impossibleBody: 'آپ اپنی کمپنی کے ساتھ ملاقات نہیں بنا سکتے۔ براہ کرم کسی دوسرے کلائنٹ اکاؤنٹ سے سائن اِن کریں۔',
    videoLinkPrefix: 'ویڈیو لنک',
    messageAt: 'پر',
    sending: 'بھیجا جا رہا ہے...',
    heroSub: 'واضح اور پیشہ ورانہ ملاقات بنائیں۔',
    chooseDate: 'تاریخ منتخب کریں',
    noOwner: 'اس کمپنی کا مالک نہیں ملا۔',
    selfHint: 'آپ مالک اکاؤنٹ سے لاگ اِن ہیں۔ ملاقات کے لیے دوسرا کلائنٹ اکاؤنٹ استعمال کریں۔',
    datePlaceholder: 'تاریخ منتخب کریں (دن/مہینہ/سال)',
    timePlaceholder: 'وقت منتخب کریں',
    notePlaceholder: 'ایجنڈا، تیاری کے دستاویزات...',
    reminderSub: '15 منٹ پہلے',
    privacy: 'رازدारी',
    repetition: 'دہرائیں',
    missingDifferentAccount: 'دوسرا کلائنٹ اکاؤنٹ',
    creating: 'بنایا جا رہا ہے...',
    typeVideoSub: 'خودکار طور پر تیار کردہ لنک',
    typeInPersonSub: 'مقام ضروری ہے',
    typePhoneSub: 'صرف آڈیو',
    typeMessageSub: 'پش نوٹیفکیشن',
    repeatNever: 'کبھی نہیں',
    repeatDaily: 'ہر دن',
    repeatWeekly: 'ہر ہفتہ',
    repeatMonthly: 'ہر مہینہ',
    privacyShared: 'وصول کنندہ کے ساتھ شیئر',
    privacyPrivate: 'نجی (صرف مجھے نظر آئے)',
  },
};

const formatDateLabel = (value, language = 'fr') => {
  if (!value) return '';
  return value.toLocaleDateString(LOCALE_BY_LANGUAGE[language] || 'en-US', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

const formatTimeLabel = (value, language = 'fr') => {
  if (!value) return '';
  return value.toLocaleTimeString(LOCALE_BY_LANGUAGE[language] || 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

function buildVideoMeetingUrl({ companyId, senderId, receiverId, date }) {
  const daySeed = date
    ? new Date(date).toISOString().slice(0, 10).replace(/-/g, '')
    : Date.now().toString();

  const base = [companyId, senderId, receiverId, daySeed]
    .map((part) => String(part || '').replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean)
    .join('-')
    .slice(0, 64);

  return `https://meet.systemli.org/goone6-${base || 'room'}`;
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function SectionLabel({ text }) {
  return (
    <View style={styles.sectionLabelRow}>
      <View style={styles.sectionLabelBar} />
      <Text style={styles.sectionLabel}>{text.toUpperCase()}</Text>
    </View>
  );
}

function FieldIcon({ children }) {
  return <View style={styles.fieldIconWrap}>{children}</View>;
}

function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

function RowSeparator() {
  return <View style={styles.rowSeparator} />;
}

function UserRow({ user, selected, onPress }) {
  const initials = user.name
    .split(' ')
    .map(w => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={0.6}
    >
      <View style={[styles.avatar, selected && styles.avatarSelected]}>
        <Text style={[styles.avatarText, selected && styles.avatarTextSelected]}>
          {initials}
        </Text>
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowLabel}>{user.name}</Text>
        {user.subtitle ? (
          <Text style={styles.rowSublabel}>{user.subtitle}</Text>
        ) : null}
      </View>
      {selected ? (
        <View style={styles.checkBadge}>
          <Check size={13} color="#FFFFFF" strokeWidth={3} />
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

function TypeCard({ item, selected, onPress }) {
  const Icon = TYPE_ICONS[item.id] || CalendarDays;
  return (
    <TouchableOpacity
      style={[styles.typeCard, selected && styles.typeCardSelected]}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <View style={styles.typeTopRow}>
        <View style={[styles.typeIconWrap, selected && styles.typeIconWrapSelected]}>
          <Icon size={18} color={selected ? '#FFFFFF' : C.primary} strokeWidth={2.2} />
        </View>
        {selected ? (
          <View style={styles.typeCheck}>
            <Check size={11} color={C.primary} strokeWidth={3} />
          </View>
        ) : null}
      </View>
      <Text style={[styles.typeLabel, selected && styles.typeLabelSelected]} numberOfLines={1}>
        {item.label}
      </Text>
      <Text style={styles.typeSublabel} numberOfLines={1}>{item.sublabel}</Text>
    </TouchableOpacity>
  );
}

function DurationChip({ label, selected, onPress }) {
  return (
    <TouchableOpacity
      style={[styles.chip, selected && styles.chipSelected]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function PriorityChip({ item, selected, onPress }) {
  return (
    <TouchableOpacity
      style={[
        styles.priorityChip,
        { backgroundColor: item.bg, borderColor: selected ? item.color : 'transparent', borderWidth: selected ? 1.5 : 0 },
      ]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Text style={[styles.priorityText, { color: item.color }]}>{item.label}</Text>
    </TouchableOpacity>
  );
}

function FieldRow({ icon, iconNode, caption, placeholder, value, onChangeText, multiline, keyboardType, maxLength, invalid }) {
  return (
    <View style={[styles.fieldRow, multiline && styles.fieldRowMultiline]}>
      <FieldIcon>{iconNode || <Text style={styles.fieldIconGlyph}>{icon}</Text>}</FieldIcon>
      <View style={styles.fieldBody}>
        {caption ? <Text style={styles.fieldCaption}>{caption}</Text> : null}
        <TextInput
          style={[styles.fieldInput, multiline && styles.fieldInputMultiline, invalid && styles.fieldInputInvalid]}
          placeholder={placeholder}
          placeholderTextColor={C.placeholder}
        value={value}
        onChangeText={onChangeText}
          multiline={multiline}
          keyboardType={keyboardType || 'default'}
          maxLength={maxLength}
          returnKeyType="done"
        />
      </View>
    </View>
  );
}

// ─── Main Screen ─────────────────────────────────────────────────────────────

export default function CreateAppointmentScreen({ navigation, route }) {
  const { language, activeLanguage, languagePreference, t } = useLanguage();
  const resolvedCopyLanguage = useMemo(() => {
    if (activeLanguage) return activeLanguage;
    if (languagePreference && languagePreference !== 'system') {
      return languagePreference;
    }
    return language;
  }, [activeLanguage, language, languagePreference]);
  const copy = useMemo(() => {
    const base = APPOINTMENT_COPY_BY_LANGUAGE[resolvedCopyLanguage] || APPOINTMENT_COPY_BY_LANGUAGE.en;

    return {
      ...base,
      back: t('back', base.back),
      navTitle: t('appointmentsTitle', base.navTitle),
      planning: t('appointmentsTitle', base.planning),
      chooseDate: t('date', base.chooseDate),
      recipient: t('recipientLabel', base.recipient),
      typeSection: t('infoType', base.typeSection),
      dateTimeSection: `${t('infoDate', t('date', 'Date'))} / ${t('infoTime', 'Time')}`,
      duration: t('infoDuration', base.duration),
      details: base.details,
      notes: t('additionalInfo', base.notes),
      titlePlaceholder: t('infoSubject', base.titlePlaceholder),
      locationPlaceholder: t('infoLocation', base.locationPlaceholder),
      notePlaceholder: t('additionalInfo', base.notePlaceholder),
      priority: t('infoPriority', base.priority),
      options: t('quickAccessSection', base.options),
      reminder: t('notificationCenter', base.reminder),
      privacy: base.privacy,
      cancel: t('cancel', base.cancel),
      typeVideoLabel: t('typeVideo', base.typeVideoLabel),
      typeAudioLabel: t('typeAudio', base.typeAudioLabel || 'Appel audio'),
      typeInPersonLabel: t('typeInPerson', base.typeInPersonLabel),
      typePhoneLabel: t('typePhone', base.typePhoneLabel),
      typeMessageLabel: t('typeMessage', base.typeMessageLabel),
      priorityLow: t('priorityLow', base.priorityLow),
      priorityNormal: t('priorityNormal', base.priorityNormal),
      priorityHigh: t('priorityHigh', base.priorityHigh),
      missingPrefix: `${t('requiredFieldTitle', base.missingPrefix)}: `,
      missingRecipient: t('recipientLabel', base.missingRecipient),
      missingTitle: t('infoSubject', base.missingTitle),
      missingDateTime: `${t('infoDate', t('date', 'Date'))} / ${t('infoTime', 'Time')}`,
      creating: t('loading', base.creating),
      confirm: t('validateBtn', base.confirm),
      send: t('sendNotificationButton', base.send),
      datePickerConfirm: t('validateBtn', base.datePickerConfirm),
      datePickerCancel: t('cancel', base.datePickerCancel),
    };
  }, [resolvedCopyLanguage, t]);
  const {
    users = MOCK_USERS,
    user,
    ensurePushReadyOrAlert,
  } = useHomeScreen?.(navigation) || {
    users: MOCK_USERS,
    user: { _id: '1' },
    ensurePushReadyOrAlert: async () => true,
  };
  const companyId = route?.params?.companyId || route?.params?.service?.companyId;
  const isPropertyViewing = Boolean(route?.params?.marketplaceListingId);
  const viewingCopy = resolvedCopyLanguage === 'fr'
    ? { title: 'Demande de visite', send: 'Envoyer la demande', success: 'Demande envoyée', pending: 'Votre demande de visite attend la confirmation de l’annonceur.', notice: 'La visite sera confirmée par l’annonceur. Cette demande ne réserve pas le bien.', done: 'Terminer', error: 'Impossible d’envoyer la demande.', future: 'Choisissez une date et une heure futures.' }
    : { title: 'Viewing request', send: 'Send request', success: 'Request sent', pending: 'Your viewing request is awaiting confirmation from the advertiser.', notice: 'The advertiser must confirm the viewing. This request does not reserve the property.', done: 'Done', error: 'Unable to send the request.', future: 'Choose a future date and time.' };
  const selectedServices = Array.isArray(route?.params?.services) && route.params.services.length
    ? route.params.services
    : route?.params?.service ? [route.params.service] : [];
  const service = route?.params?.service || selectedServices[0];
  const vehicleRentalBooking = route?.params?.vehicleRentalBooking === true;
  const appointmentPaymentOptions = route?.params?.paymentOptions || {};
  const appointmentPriceBase = selectedServices.length && selectedServices.every((item) => Number(item?.price) > 0)
    ? selectedServices.reduce((total, item) => total + Number(item.price) * Math.max(1, Number(item.quantity) || 1), 0)
    : null;
  const [paymentOptions, setPaymentOptions] = useState(appointmentPaymentOptions);
  useEffect(() => {
    if (!companyId) return undefined;
    let active = true;
    // Always refresh payment options: callers may not pass them, or they may be stale.
    getPublicAppointmentPaymentOptions(companyId)
      .then((options) => {
        if (active && options) setPaymentOptions((previous) => ({ ...previous, ...options }));
      })
      .catch(() => null);
    return () => { active = false; };
  }, [companyId]);
  const availablePaymentMethods = [
    ...(paymentOptions.stripe ? [['stripe', 'Visa · Stripe']] : []),
    ...(paymentOptions.paypal ? [['paypal', 'PayPal']] : []),
  ];
  const [paymentMethod, setPaymentMethod] = useState(() => availablePaymentMethods[0]?.[0] || '');
  useEffect(() => {
    if (availablePaymentMethods.length && !availablePaymentMethods.some(([method]) => method === paymentMethod)) {
      setPaymentMethod(availablePaymentMethods[0][0]);
    } else if (!availablePaymentMethods.length && paymentMethod) {
      setPaymentMethod('');
    }
  }, [paymentOptions, paymentMethod]);
  const paymentCopy = resolvedCopyLanguage === 'fr'
    ? { title: 'Réservation & paiement', hint: 'Le paiement est autorisé à la demande et prélevé seulement si l’entreprise confirme la location.', total: 'Total estimé', unavailable: 'Le paiement en ligne n’est pas activé. Tu peux envoyer une demande sans payer.', authorize: 'Autoriser le paiement', requestRental: 'Envoyer la demande de location', pickup: 'Prise en charge', return: 'Retour du véhicule', pickupLocation: 'Lieu de prise en charge', days: 'jour(s)', chooseReturn: 'Choisir la date de retour', perDay: 'par jour', perWeek: 'par semaine', perMonth: 'par mois', notePlaceholder: 'Demandes particulières (siège enfant, conducteur en plus...)', pickupDate: 'Date de prise en charge', pickupTime: 'Heure de prise en charge', returnDate: 'Date de retour', returnTime: 'Heure de retour', requestStep: 'Demande', depositHint: 'Un acompte est demandé pour confirmer le rendez-vous. Le reste se paie sur place.', depositPayNow: 'Acompte à payer maintenant', depositRemaining: 'Reste à payer sur place', depositPolicy: 'Annulation gratuite jusqu’à {hours} h avant le rendez-vous.', depositRule: 'Acompte demandé avant confirmation : {rule}.', depositRulePrice: 'Acompte demandé avant confirmation : {rule} du prix du service. Le montant sera confirmé par l’entreprise.', depositRuleAmountPercent: 'Acompte demandé : {percent} ({amount}) sur un prix de {price}.', depositRuleAmountFixed: 'Acompte demandé : {amount} sur un prix de {price}.', depositRuleRentalPercent: 'Acompte : {percent} ({amount}) par {unit} sur un prix de {price}. Choisis les dates pour le total.', depositRuleRentalFixed: 'Acompte : {amount} sur une base de {price}. Choisis les dates pour le total.', depositOffline: 'Le paiement en ligne n’est pas configuré : l’entreprise encaissera l’acompte.', depositFooterPay: 'Acompte à payer maintenant : {amount}', depositFooterRest: 'Reste sur place : {rest}', depositFooterPayPercent: 'Prix : {price} · Acompte {percent} ({amount}) · Reste sur place : {rest}', depositFooterPayFixed: 'Prix : {price} · Acompte : {amount} · Reste sur place : {rest}', priceLabel: 'Prix du service', depositPayAndConfirm: 'Payer {amount} et confirmer', hoursTitle: 'Horaires de l’entreprise', hoursNote: 'La prise en charge et le retour se font pendant ces horaires.', hoursNoteAppointment: 'Les rendez-vous ont lieu pendant ces horaires.', closedDay: 'Fermé', todayLabel: 'Aujourd’hui', breakLabel: 'Pause', openNow: 'Ouvert maintenant', closedNow: 'Fermé maintenant', hoursWarning: 'L’heure choisie est en dehors des horaires d’ouverture. Choisis une heure pendant les horaires.', hoursWarningPickupClosed: 'Prise en charge le {day} : l’entreprise est fermée ce jour-là. Choisis une autre date.', hoursWarningReturnClosed: 'Retour le {day} : l’entreprise est fermée ce jour-là. Choisis une autre date.', hoursWarningPickupTime: 'Prise en charge hors horaires ({open}–{close}). Choisis une autre heure.', hoursWarningReturnTime: 'Retour hors horaires ({open}–{close}). Choisis une autre heure.' }
    : { title: 'Booking & payment', hint: 'Payment is authorized when requested and captured only if the company confirms the rental.', total: 'Estimated total', unavailable: 'Online payment is not enabled. You can send a request without paying.', authorize: 'Authorize payment', requestRental: 'Send rental request', pickup: 'Pick-up', return: 'Vehicle return', pickupLocation: 'Pick-up location', days: 'day(s)', chooseReturn: 'Choose return date', perDay: 'per day', perWeek: 'per week', perMonth: 'per month', notePlaceholder: 'Special requests (child seat, extra driver...)', pickupDate: 'Pick-up date', pickupTime: 'Pick-up time', returnDate: 'Return date', returnTime: 'Return time', requestStep: 'Request', depositHint: 'A deposit is required to confirm the appointment. The rest is paid on site.', depositPayNow: 'Deposit to pay now', depositRemaining: 'Remaining on site', depositPolicy: 'Free cancellation up to {hours} h before the appointment.', depositRule: 'Deposit required before confirmation: {rule}.', depositRulePrice: 'Deposit required before confirmation: {rule} of the service price. The amount will be confirmed by the business.', depositRuleAmountPercent: 'Deposit required: {percent} ({amount}) on a price of {price}.', depositRuleAmountFixed: 'Deposit required: {amount} on a price of {price}.', depositRuleRentalPercent: 'Deposit: {percent} ({amount}) per {unit} on a price of {price}. Choose dates for the total.', depositRuleRentalFixed: 'Deposit: {amount} on a base price of {price}. Choose dates for the total.', depositOffline: 'Online payment is not configured: the business will collect the deposit.', depositFooterPay: 'Deposit to pay now: {amount}', depositFooterRest: 'Remaining on site: {rest}', depositFooterPayPercent: 'Price: {price} · Deposit {percent} ({amount}) · Remaining on site: {rest}', depositFooterPayFixed: 'Price: {price} · Deposit: {amount} · Remaining on site: {rest}', priceLabel: 'Service price', depositPayAndConfirm: 'Pay {amount} & confirm', hoursTitle: 'Business hours', hoursNote: 'Pick-up and return happen during these hours.', hoursNoteAppointment: 'Appointments take place during these hours.', closedDay: 'Closed', todayLabel: 'Today', breakLabel: 'Break', openNow: 'Open now', closedNow: 'Closed now', hoursWarning: 'The selected time is outside business hours. Choose a time during business hours.', hoursWarningPickupClosed: 'Pick-up on {day}: the business is closed that day. Choose another date.', hoursWarningReturnClosed: 'Return on {day}: the business is closed that day. Choose another date.', hoursWarningPickupTime: 'Pick-up outside business hours ({open}–{close}). Choose another time.', hoursWarningReturnTime: 'Return outside business hours ({open}–{close}). Choose another time.' };
  const slotCopy = resolvedCopyLanguage === 'fr'
    ? { loading: 'Chargement des créneaux…', error: 'Impossible de charger les disponibilités.', retry: 'Réessayer', pickDay: 'Choisissez un jour', pickTime: 'Choisissez une heure', closed: 'Fermé', noSlots: 'Aucun créneau disponible ce jour.', waitlist: 'Me prévenir si un créneau se libère', waitlistDone: 'Vous serez averti dès qu’un créneau se libère.', waitlistError: 'Inscription impossible pour le moment.', chosen: 'Créneau choisi', hold: 'Créneau bloqué pour vous pendant', holdLeft: 'Créneau bloqué pour vous : {time}', holdExpired: 'Le créneau a expiré. Choisissez-en un autre.', minutes: 'min', holding: 'Blocage du créneau…', hint: 'Durée d’un créneau', holdError: 'Impossible de bloquer ce créneau.' }
    : { loading: 'Loading time slots…', error: 'Unable to load availability.', retry: 'Retry', pickDay: 'Choose a day', pickTime: 'Choose a time', closed: 'Closed', noSlots: 'No time slot available on this day.', waitlist: 'Notify me when a slot opens', waitlistDone: 'You will be notified as soon as a slot opens.', waitlistError: 'Unable to join the waitlist right now.', chosen: 'Selected slot', hold: 'Slot held for you for', holdLeft: 'Slot held for you: {time}', holdExpired: 'The slot expired. Choose another one.', minutes: 'min', holding: 'Holding the slot…', hint: 'Slot length', holdError: 'Unable to hold this slot.' };
  const rentalDaysLabel = (count) => `${count} ${resolvedCopyLanguage === 'fr' ? (count > 1 ? 'jours' : 'jour') : (count > 1 ? 'days' : 'day')}`;
  const isBeautyFashionBooking = route?.params?.beautyFashionBooking === true;
  const beautyCopy = resolvedCopyLanguage === 'fr'
    ? {
        provider: 'Votre professionnel', dateTime: 'Choisir une date et une heure', service: 'Prestation',
        inPerson: 'Rendez-vous en personne', confirm: 'Envoyer la demande de rendez-vous',
        serviceStep: 'Prestation', dateStep: 'Date / heure', requestStep: 'Demande',
        requestDetails: 'Précisez votre demande', location: 'Adresse du rendez-vous',
      }
    : {
        provider: 'Your professional', dateTime: 'Choose a date and time', service: 'Service',
        inPerson: 'In-person appointment', confirm: 'Send appointment request',
        serviceStep: 'Service', dateStep: 'Date / time', requestStep: 'Request',
        requestDetails: 'Add a request note', location: 'Appointment address',
      };
  const [companyOwnerId, setCompanyOwnerId] = useState('');
  const [companyOwnerFallback, setCompanyOwnerFallback] = useState(null);

  useEffect(() => {
    let mounted = true;

    const loadCompanyOwner = async () => {
      if (!companyId) {
        if (mounted) setCompanyOwnerId('');
        if (mounted) setCompanyOwnerFallback(null);
        return;
      }

      try {
        const company = await getCompanyById(companyId);
        if (!mounted) return;

        const ownerId = String(company?.ownerId?._id || company?.ownerId || '').trim();
        setCompanyOwnerId(ownerId);

        let ownerName =
          String(company?.ownerId?.name || '').trim() ||
          String(company?.ownerName || '').trim();

        if (!ownerName && ownerId) {
          const ownerFromLoadedUsers = (users || []).find(
            (candidate) => String(candidate?._id || '').trim() === ownerId
          );
          ownerName = String(ownerFromLoadedUsers?.name || '').trim();
        }

        if (!ownerName) {
          ownerName = copy.defaultUser;
        }

        setCompanyOwnerFallback({
          _id: ownerId,
          name: ownerName,
          subtitle: copy.autoRecipient,
        });
      } catch (_) {
        if (mounted) setCompanyOwnerId('');
        if (mounted) setCompanyOwnerFallback(null);
      }
    };

    loadCompanyOwner();

    return () => {
      mounted = false;
    };
  }, [companyId, users, copy.defaultUser, copy.autoRecipient]);

  const recipientUsers = useMemo(() => {
    const currentFirebaseUid = String(user?.firebaseUid || '').trim();
    const currentMongoId = String(user?._id || '').trim();

    let filtered = (users || []).filter((candidate) => {
      if (String(candidate?._id || '').trim() === currentMongoId) return false;

      const sameFirebaseUid =
        !!currentFirebaseUid &&
        String(candidate?.firebaseUid || '').trim() === currentFirebaseUid;

      return !sameFirebaseUid;
    });

    // Nouveau rendez-vous: ne proposer que l'utilisateur lié à l'entreprise sélectionnée (propriétaire).
    if (companyId) {
      if (!companyOwnerId) return [];

      const ownerFromUsers = filtered.find(
        (candidate) => String(candidate?._id || '').trim() === companyOwnerId
      );

      if (ownerFromUsers) {
        return [ownerFromUsers];
      }

      if (companyOwnerFallback?._id) {
        return [companyOwnerFallback];
      }

      return [
        {
          _id: companyOwnerId,
          name: companyOwnerFallback?.name || copy.defaultUser,
          subtitle: copy.autoRecipient,
        },
      ];
    }

    return filtered;
  }, [users, user?.firebaseUid, user?._id, companyId, companyOwnerId, companyOwnerFallback, copy]);

  const titlePrefix = route?.params?.appointmentTitlePrefix || copy.reservationPrefix;
  const serviceNames = useMemo(
    () => selectedServices.map((item) => {
      const name = String(item?.name || '').trim();
      const quantity = Math.max(1, Number(item?.quantity) || 1);
      return name ? `${name}${quantity > 1 ? ` ×${quantity}` : ''}` : '';
    }).filter(Boolean),
    [selectedServices],
  );
  const prefTitle = route?.params?.appointmentTitle || (serviceNames.length ? `${titlePrefix} - ${serviceNames.join(', ')}` : '');
  const prefLocation = route?.params?.appointmentLocation || service?.location || '';
  const prefNote = selectedServices.length
    ? selectedServices.map((item) => [
      item?.name ? `${copy.servicePrefix}: ${item.name}` : null,
      item?.category ? item.category : null,
      item?.price ? `${copy.pricePrefix}: $${Number(item.price || 0).toFixed(2)}` : null,
    ].filter(Boolean).join('\n')).join('\n\n')
    : '';

  const [appointmentType, setAppointmentType] = useState(route?.params?.defaultAppointmentType || 'video');
  const [title, setTitle] = useState(prefTitle);
  const [appointmentDateTime, setAppointmentDateTime] = useState(() => {
    // A slot suggested by the AI booking assistant opens this screen pre-filled.
    const requestedStart = route?.params?.appointmentStartAt;
    if (requestedStart) {
      const parsedStart = new Date(requestedStart);
      if (!Number.isNaN(parsedStart.getTime()) && parsedStart.getTime() > Date.now()) return parsedStart;
    }
    const requestedDate = route?.params?.appointmentDate;
    if (requestedDate) {
      const parsedDate = new Date(`${String(requestedDate).slice(0, 10)}T09:00:00`);
      if (!Number.isNaN(parsedDate.getTime())) return parsedDate;
    }
    return null;
  });
  const [rentalReturnDateTime, setRentalReturnDateTime] = useState(null);
  const [isDatePickerVisible, setDatePickerVisible] = useState(false);
  const [isTimePickerVisible, setTimePickerVisible] = useState(false);
  const [isReturnDatePickerVisible, setReturnDatePickerVisible] = useState(false);
  const [isReturnTimePickerVisible, setReturnTimePickerVisible] = useState(false);
  const [duration, setDuration] = useState('30 min');
  const [location, setLocation] = useState(prefLocation);
  const [note, setNote] = useState(prefNote);
  const [priority, setPriority] = useState('normal');
  const [reminder, setReminder] = useState(true);
  const [repeat, setRepeat] = useState('never');
  const [privacy, setPrivacy] = useState('shared');
  const [loading, setLoading] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const [viewingSubmitted, setViewingSubmitted] = useState(false);
  const [titleEdited, setTitleEdited] = useState(false);
  const [noteEdited, setNoteEdited] = useState(false);
  const [bookingAvailability, setBookingAvailability] = useState(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');
  const [selectedDayKey, setSelectedDayKey] = useState('');
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [slotHold, setSlotHold] = useState(null);
  const [slotHolding, setSlotHolding] = useState(false);
  const [slotNotice, setSlotNotice] = useState('');
  const [waitlistBusy, setWaitlistBusy] = useState(false);
  const [waitlistDone, setWaitlistDone] = useState(false);
  const [holdNow, setHoldNow] = useState(0);
  const holdIdRef = useRef('');
  const holdTimeoutRef = useRef(null);
  const availabilityLocale = resolvedCopyLanguage === 'fr' ? 'fr-FR' : 'en-US';

  const loadBookingAvailability = async () => {
    if (!companyId) return;
    setAvailabilityLoading(true);
    setAvailabilityError('');
    try {
      const data = await getCompanyBookingAvailability(companyId, { days: 14 });
      setBookingAvailability(data);
      if (data?.enabled && Array.isArray(data.days) && data.days.length) {
        setSelectedDayKey((previous) => {
          if (previous && data.days.some((day) => day.date === previous)) return previous;
          const firstOpen = data.days.find((day) => !day.closed && day.slots?.some((slot) => slot.available))
            || data.days.find((day) => !day.closed)
            || data.days[0];
          return firstOpen?.date || '';
        });
      }
    } catch (error) {
      setAvailabilityError(error?.response?.data?.error || '');
    } finally {
      setAvailabilityLoading(false);
    }
  };

  useEffect(() => {
    loadBookingAvailability();
  }, [companyId, vehicleRentalBooking, isPropertyViewing]);

  useEffect(() => () => {
    if (holdIdRef.current) {
      releaseAppointmentHold(holdIdRef.current);
      holdIdRef.current = '';
    }
  }, []);

  useEffect(() => {
    if (!slotHold?.expiresAt) return undefined;
    setHoldNow(Date.now());
    const timer = setInterval(() => setHoldNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [slotHold?.expiresAt]);

  useEffect(() => {
    if (!slotHold?.expiresAt) return;
    const expiresMs = new Date(slotHold.expiresAt).getTime();
    if (!Number.isFinite(expiresMs) || expiresMs > Date.now()) return;
    if (holdTimeoutRef.current === slotHold.expiresAt) return;
    holdTimeoutRef.current = slotHold.expiresAt;
    holdIdRef.current = '';
    setSlotHold(null);
    setSelectedSlot(null);
    setAppointmentDateTime(null);
    setSlotNotice(slotCopy.holdExpired);
    loadBookingAvailability();
  }, [holdNow, slotHold?.expiresAt]);

  const slotFlow = Boolean(companyId) && !isPropertyViewing;
  const useSlotBooking = Boolean(bookingAvailability?.enabled) && slotFlow;
  // While availability is unknown (loading or network error), never fall back silently to free picking.
  const showSlotArea = slotFlow && (useSlotBooking || !bookingAvailability);
  const selectedDay = bookingAvailability?.days?.find((day) => day.date === selectedDayKey) || null;
  const remainingHoldMs = slotHold?.expiresAt
    ? Math.max(0, new Date(slotHold.expiresAt).getTime() - (holdNow || Date.now()))
    : 0;
  const formatHoldLeft = (ms) => {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
  };

  const formatSlotDay = (dateKey) => {
    const date = new Date(`${dateKey}T12:00:00`);
    if (Number.isNaN(date.getTime())) return { weekday: '', day: '', month: '' };
    return {
      weekday: date.toLocaleDateString(availabilityLocale, { weekday: 'short' }).replace('.', ''),
      day: date.toLocaleDateString(availabilityLocale, { day: '2-digit' }),
      month: date.toLocaleDateString(availabilityLocale, { month: 'short' }).replace('.', ''),
    };
  };

  const handleSelectSlot = async (slot) => {
    if (!slot?.available || slotHolding || !bookingAvailability?.enabled || !companyId) return;
    setSlotNotice('');
    setWaitlistDone(false);
    if (vehicleRentalBooking) {
      const start = new Date(slot.start);
      setSelectedSlot({ start: slot.start, label: slot.label });
      setAppointmentDateTime(start);
      if (!rentalReturnDateTime || rentalReturnDateTime <= start) {
        setRentalReturnDateTime(alignRentalDateTimeToBusinessHours(new Date(start.getTime() + 86400000)));
      }
      return;
    }
    setSlotHolding(true);
    const previousHoldId = holdIdRef.current;
    try {
      const hold = await holdAppointmentSlot(companyId, slot.start);
      if (previousHoldId && previousHoldId !== hold?.id) releaseAppointmentHold(previousHoldId);
      holdIdRef.current = hold?.id || '';
      holdTimeoutRef.current = null;
      setHoldNow(Date.now());
      setSlotHold(hold || null);
      setSelectedSlot({ start: slot.start, label: slot.label });
      setAppointmentDateTime(new Date(slot.start));
      const slotMinutes = bookingAvailability?.slotDurationMinutes || 60;
      setDuration(slotMinutes >= 60 ? `${Math.floor(slotMinutes / 60)}h${slotMinutes % 60 ? String(slotMinutes % 60).padStart(2, '0') : ''}` : `${slotMinutes} min`);
      if (vehicleRentalBooking && (!rentalReturnDateTime || rentalReturnDateTime <= new Date(slot.start))) {
        setRentalReturnDateTime(new Date(new Date(slot.start).getTime() + 86400000));
      }
    } catch (error) {
      const message = error?.response?.data?.error || slotCopy.holdError;
      setSlotNotice(message);
      setSelectedSlot(null);
      setSlotHold(null);
      holdIdRef.current = '';
      setAppointmentDateTime(null);
      if (error?.response?.status === 409) loadBookingAvailability();
    } finally {
      setSlotHolding(false);
    }
  };

  const handleJoinWaitlist = async () => {
    if (!companyId || waitlistBusy) return;
    setWaitlistBusy(true);
    setSlotNotice('');
    try {
      await joinAppointmentWaitlist(companyId, selectedDayKey || '');
      setWaitlistDone(true);
    } catch (error) {
      setSlotNotice(error?.response?.data?.error || slotCopy.waitlistError);
    } finally {
      setWaitlistBusy(false);
    }
  };

  useEffect(() => {
    if (!serviceNames.length || titleEdited) return;
    setTitle(`${titlePrefix} - ${serviceNames.join(', ')}`);
  }, [serviceNames, titlePrefix, titleEdited]);

  useEffect(() => {
    if (!selectedServices.length || noteEdited) return;
    // A rental keeps this field for special requests, not for the raw service text.
    if (route?.params?.vehicleRentalBooking) return;

    const localizedNote = selectedServices.map((item) => [
      item?.name ? `${copy.servicePrefix}: ${item.name}${Number(item?.quantity) > 1 ? ` ×${item.quantity}` : ''}` : null,
      item?.category ? item.category : null,
      item?.price ? `${copy.pricePrefix}: $${Number(item.price || 0).toFixed(2)}` : null,
    ].filter(Boolean).join('\n')).join('\n\n');

    setNote(localizedNote);
  }, [selectedServices, copy.servicePrefix, copy.pricePrefix, noteEdited]);

  const selectedUser = useMemo(() => recipientUsers[0] || null, [recipientUsers]);

  const isSelfAppointment = useMemo(() => {
    if (!selectedUser || !user) return false;

    const currentMongoId = String(user?._id || '').trim();
    const currentFirebaseUid = String(user?.firebaseUid || '').trim();
    const selectedMongoId = String(selectedUser?._id || '').trim();
    const selectedFirebaseUid = String(selectedUser?.firebaseUid || '').trim();

    if (currentMongoId && selectedMongoId && currentMongoId === selectedMongoId) {
      return true;
    }

    if (currentFirebaseUid && selectedFirebaseUid && currentFirebaseUid === selectedFirebaseUid) {
      return true;
    }

    return false;
  }, [selectedUser, user]);

  const rentalDurationDays = vehicleRentalBooking && appointmentDateTime && rentalReturnDateTime && rentalReturnDateTime > appointmentDateTime
    ? Math.max(1, Math.ceil((rentalReturnDateTime.getTime() - appointmentDateTime.getTime()) / 86400000))
    : null;
  const rentalPriceUnit = getVehicleRentalPriceUnit(service);
  const rentalBillingUnits = vehicleRentalBooking && rentalDurationDays
    ? getVehicleRentalBillingUnits(service, rentalDurationDays)
    : null;
  const appointmentPriceTotal = appointmentPriceBase === null || (vehicleRentalBooking && rentalDurationDays === null)
    ? null
    : appointmentPriceBase * (vehicleRentalBooking ? rentalBillingUnits || 1 : 1);
  const formatMoney = (value) => `$${Number(value || 0).toLocaleString(resolvedCopyLanguage === 'fr' ? 'fr-FR' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const depositSettings = bookingAvailability?.enabled ? bookingAvailability.deposit : null;
  const depositConfigured = Boolean(depositSettings?.enabled);
  const depositRuleLabel = depositConfigured
    ? (depositSettings.type === 'fixed'
        ? formatMoney(depositSettings.value)
        : `${Number(depositSettings.value || 0)}%${Number(depositSettings.minAmount || 0) > 0 ? ` (min ${formatMoney(depositSettings.minAmount)})` : ''}`)
    : '';
  const depositAmountForBase = (base) => {
    if (!depositConfigured || !Number.isFinite(base) || base <= 0) return 0;
    let amount = depositSettings.type === 'fixed'
      ? Number(depositSettings.value || 0)
      : (base * Number(depositSettings.value || 0)) / 100;
    const minimum = Number(depositSettings.minAmount || 0);
    if (minimum > 0) amount = Math.max(amount, minimum);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    return Math.min(amount, base);
  };
  const depositActive = depositConfigured && appointmentPriceTotal !== null && appointmentPriceTotal > 0;
  const depositAmount = depositActive ? depositAmountForBase(appointmentPriceTotal) : 0;
  const rentalDepositPreviewAmount = vehicleRentalBooking && appointmentPriceTotal === null && appointmentPriceBase !== null
    ? depositAmountForBase(appointmentPriceBase)
    : 0;
  const rentalHoursRows = useMemo(() => {
    const weekly = Array.isArray(bookingAvailability?.weekly) ? bookingAvailability.weekly : [];
    if (!weekly.length) return [];
    const dayLabels = resolvedCopyLanguage === 'fr'
      ? ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi']
      : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    let todayDay = new Date().getDay();
    try {
      const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: bookingAvailability?.timezone || 'UTC' }).format(new Date());
      const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      if (dayMap[weekday] !== undefined) todayDay = dayMap[weekday];
    } catch (_) {}
    return [1, 2, 3, 4, 5, 6, 0].map((day) => {
      const item = weekly.find((entry) => Number(entry.day) === day);
      const closed = !item || item.closed;
      const schedule = closed ? paymentCopy.closedDay : `${item.open}–${item.close}`;
      const breakLabel = !closed && item.breakStart && item.breakEnd ? `${item.breakStart}–${item.breakEnd}` : '';
      return { day, label: dayLabels[day], schedule, closed, breakLabel, isToday: day === todayDay };
    });
  }, [bookingAvailability?.weekly, bookingAvailability?.timezone, resolvedCopyLanguage, paymentCopy]);
  const getCompanyZonedParts = (date) => {
    let day = date.getDay();
    let minutes = date.getHours() * 60 + date.getMinutes();
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: bookingAvailability?.timezone || 'UTC',
        weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(date);
      const weekday = parts.find((part) => part.type === 'weekday')?.value;
      const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      if (dayMap[weekday] !== undefined) day = dayMap[weekday];
      const hour = Number(parts.find((part) => part.type === 'hour')?.value);
      const minute = Number(parts.find((part) => part.type === 'minute')?.value);
      if (Number.isFinite(hour) && Number.isFinite(minute)) minutes = hour * 60 + minute;
    } catch (_) {}
    return { day, minutes };
  };
  const toClockMinutes = (value) => {
    const [hours, minutes] = String(value || '0:0').split(':').map(Number);
    return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
  };
  const getBusinessHoursIssue = (date) => {
    if (!date || !Array.isArray(bookingAvailability?.weekly) || !bookingAvailability.weekly.length) return null;
    const { day, minutes } = getCompanyZonedParts(date);
    const rule = bookingAvailability.weekly.find((entry) => Number(entry.day) === day);
    if (!rule || rule.closed) return { type: 'closed', day };
    if (minutes < toClockMinutes(rule.open) || minutes > toClockMinutes(rule.close)) {
      return { type: 'hours', day, minutes, open: rule.open, close: rule.close };
    }
    return null;
  };
  const isOpenNow = useMemo(() => {
    if (!Array.isArray(bookingAvailability?.weekly) || !bookingAvailability.weekly.length) return null;
    const now = new Date();
    let day = now.getDay();
    let minutes = now.getHours() * 60 + now.getMinutes();
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: bookingAvailability?.timezone || 'UTC', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      });
      const parts = formatter.formatToParts(now);
      const weekday = parts.find((part) => part.type === 'weekday')?.value;
      const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      if (dayMap[weekday] !== undefined) day = dayMap[weekday];
      const hour = Number(parts.find((part) => part.type === 'hour')?.value);
      const minute = Number(parts.find((part) => part.type === 'minute')?.value);
      if (Number.isFinite(hour) && Number.isFinite(minute)) minutes = hour * 60 + minute;
    } catch (_) {}
    const rule = bookingAvailability.weekly.find((entry) => Number(entry.day) === day);
    if (!rule || rule.closed) return false;
    const open = toClockMinutes(rule.open);
    const close = toClockMinutes(rule.close);
    return minutes >= open && minutes < close;
  }, [bookingAvailability?.weekly, bookingAvailability?.timezone]);
  const rentalPickupIssue = vehicleRentalBooking && appointmentDateTime ? getBusinessHoursIssue(appointmentDateTime) : null;
  const rentalReturnIssue = vehicleRentalBooking && rentalReturnDateTime ? getBusinessHoursIssue(rentalReturnDateTime) : null;
  const rentalPickupOutsideHours = Boolean(rentalPickupIssue);
  const rentalReturnOutsideHours = Boolean(rentalReturnIssue);
  const describeBusinessHoursIssue = (issue, kind) => {
    if (!issue) return '';
    if (issue.type === 'closed') {
      const dayLabel = rentalHoursRows.find((row) => row.day === issue.day)?.label || '';
      const template = kind === 'pickup' ? paymentCopy.hoursWarningPickupClosed : paymentCopy.hoursWarningReturnClosed;
      return template.replace('{day}', dayLabel);
    }
    const template = kind === 'pickup' ? paymentCopy.hoursWarningPickupTime : paymentCopy.hoursWarningReturnTime;
    return template.replace('{open}', issue.open).replace('{close}', issue.close);
  };
  const rentalHoursWarningMessages = [
    describeBusinessHoursIssue(rentalPickupIssue, 'pickup'),
    describeBusinessHoursIssue(rentalReturnIssue, 'return'),
  ].filter(Boolean);
  const alignRentalDateTimeToBusinessHours = (date) => {
    if (!date || !Array.isArray(bookingAvailability?.weekly) || !bookingAvailability.weekly.length) return date;
    let candidate = new Date(date.getTime());
    for (let step = 0; step < 30; step += 1) {
      const issue = getBusinessHoursIssue(candidate);
      if (!issue) return candidate;
      if (issue.type === 'closed') {
        candidate = new Date(candidate.getTime() + 86400000);
        continue;
      }
      const open = toClockMinutes(issue.open);
      const deltaMinutes = issue.minutes < open ? open - issue.minutes : 1440 - issue.minutes + open;
      candidate = new Date(candidate.getTime() + deltaMinutes * 60000);
    }
    return candidate;
  };
  const rentalUnitWord = rentalPriceUnit === 'week'
    ? (resolvedCopyLanguage === 'fr' ? 'semaine' : 'week')
    : rentalPriceUnit === 'month'
      ? (resolvedCopyLanguage === 'fr' ? 'mois' : 'month')
      : (resolvedCopyLanguage === 'fr' ? 'jour' : 'day');
  const depositRemaining = depositActive && depositAmount > 0 ? Math.max(0, appointmentPriceTotal - depositAmount) : 0;
  const amountDueNow = depositActive && depositAmount > 0 ? depositAmount : appointmentPriceTotal;
  const applyRentalReturnAfterDays = (days) => {
    if (!appointmentDateTime) return;
    setRentalReturnDateTime(alignRentalDateTimeToBusinessHours(new Date(appointmentDateTime.getTime() + days * 86400000)));
  };
  const rentalUnitCountLabel = (count) => {
    if (rentalPriceUnit === 'week') {
      return `${count} ${resolvedCopyLanguage === 'fr' ? (count > 1 ? 'semaines' : 'semaine') : (count > 1 ? 'weeks' : 'week')}`;
    }
    if (rentalPriceUnit === 'month') {
      return `${count} ${resolvedCopyLanguage === 'fr' ? 'mois' : (count > 1 ? 'months' : 'month')}`;
    }
    return rentalDaysLabel(count);
  };
  const canPayAppointment = appointmentPriceTotal !== null
    && (!vehicleRentalBooking || rentalDurationDays !== null)
    && availablePaymentMethods.some(([method]) => method === paymentMethod);
  const depositPayableOnline = depositActive && depositAmount > 0 && canPayAppointment;
  const depositPercentLabel = depositConfigured && depositSettings?.type !== 'fixed'
    ? `${Number(depositSettings?.value || 0)} %`
    : '';
  const depositRuleWithAmount = depositActive && depositAmount > 0
    ? (depositPercentLabel
        ? paymentCopy.depositRuleAmountPercent
            .replace('{percent}', depositPercentLabel)
            .replace('{amount}', formatMoney(depositAmount))
            .replace('{price}', formatMoney(appointmentPriceTotal))
        : paymentCopy.depositRuleAmountFixed
            .replace('{amount}', formatMoney(depositAmount))
            .replace('{price}', formatMoney(appointmentPriceTotal)))
    : rentalDepositPreviewAmount > 0
      ? (depositPercentLabel
          ? paymentCopy.depositRuleRentalPercent
              .replace('{percent}', depositPercentLabel)
              .replace('{amount}', formatMoney(rentalDepositPreviewAmount))
              .replace('{unit}', rentalUnitWord)
              .replace('{price}', formatMoney(appointmentPriceBase))
          : paymentCopy.depositRuleRentalFixed
              .replace('{amount}', formatMoney(rentalDepositPreviewAmount))
              .replace('{price}', formatMoney(appointmentPriceBase)))
      : '';
  const depositFooterPayText = depositPayableOnline
    ? (depositPercentLabel
        ? paymentCopy.depositFooterPayPercent
            .replace('{price}', formatMoney(appointmentPriceTotal))
            .replace('{percent}', depositPercentLabel)
            .replace('{amount}', formatMoney(depositAmount))
            .replace('{rest}', formatMoney(depositRemaining))
        : paymentCopy.depositFooterPayFixed
            .replace('{price}', formatMoney(appointmentPriceTotal))
            .replace('{amount}', formatMoney(depositAmount))
            .replace('{rest}', formatMoney(depositRemaining)))
    : '';
  const depositFooterText = !depositConfigured
    ? ''
    : depositPayableOnline
      ? depositFooterPayText
      : depositRuleWithAmount
        ? `${depositRuleWithAmount} ${availablePaymentMethods.length ? '' : paymentCopy.depositOffline}`.trim()
        : `${paymentCopy.depositRulePrice.replace('{rule}', depositRuleLabel)} ${availablePaymentMethods.length ? '' : paymentCopy.depositOffline}`.trim();
  const isReady = companyId && selectedUser && !isSelfAppointment && title.trim() && appointmentDateTime
    && (!vehicleRentalBooking || (rentalDurationDays !== null && location.trim()));

  const repeatLabels = {
    never: copy.repeatNever,
    daily: copy.repeatDaily,
    weekly: copy.repeatWeekly,
    monthly: copy.repeatMonthly,
  };

  const privacyLabels = {
    shared: copy.privacyShared,
    private: copy.privacyPrivate,
  };

  const priorityLabels = {
    low: copy.priorityLow,
    normal: copy.priorityNormal,
    high: copy.priorityHigh,
  };

  const typeLabels = {
    video: { label: copy.typeVideoLabel, sublabel: copy.typeVideoSub },
    audio: { label: copy.typeAudioLabel || copy.typeVideoLabel, sublabel: copy.typeAudioSub || copy.audioLinkPrefix || copy.typeVideoSub },
    in_person: { label: copy.typeInPersonLabel, sublabel: copy.typeInPersonSub },
    phone: { label: copy.typePhoneLabel, sublabel: copy.typePhoneSub },
    message: { label: copy.typeMessageLabel, sublabel: copy.typeMessageSub },
  };

  const localizedTypes = APPOINTMENT_TYPES.map((item) => ({
    ...item,
    label: typeLabels[item.id]?.label || item.id,
    sublabel: typeLabels[item.id]?.sublabel || '',
  }));

  const localizedPriorities = PRIORITIES.map((item) => ({
    ...item,
    label: priorityLabels[item.id] || item.id,
  }));

  const repeatLabel = repeatLabels[repeat] || copy.repeatNever;
  const privacyLabel = privacyLabels[privacy] || copy.privacyShared;
  const selectedTypeLabel = typeLabels[appointmentType]?.label || appointmentType;
  const SelectedTypeIcon = TYPE_ICONS[appointmentType] || CalendarDays;

  const openRepeatSelector = () => {
    Alert.alert(
      copy.repeatTitle,
      copy.repeatSubtitle,
      [
        ...REPEAT_OPTIONS.map((opt) => ({
          text: `${repeat === opt.id ? '✓ ' : ''}${repeatLabels[opt.id] || opt.id}`,
          onPress: () => setRepeat(opt.id),
        })),
        { text: copy.cancel, style: 'cancel' },
      ],
      { cancelable: true }
    );
  };

  const openPrivacySelector = () => {
    Alert.alert(
      copy.privacyTitle,
      copy.privacySubtitle,
      [
        ...PRIVACY_OPTIONS.map((opt) => ({
          text: `${privacy === opt.id ? '✓ ' : ''}${privacyLabels[opt.id] || opt.id}`,
          onPress: () => setPrivacy(opt.id),
        })),
        { text: copy.cancel, style: 'cancel' },
      ],
      { cancelable: true }
    );
  };

  const openDatePicker = () => setDatePickerVisible(true);
  const openTimePicker = () => setTimePickerVisible(true);
  const openReturnDatePicker = () => setReturnDatePickerVisible(true);
  const openReturnTimePicker = () => setReturnTimePickerVisible(true);

  const handleConfirmDate = (selectedDate) => {
    const base = appointmentDateTime ? new Date(appointmentDateTime) : new Date();
    const next = new Date(selectedDate);
    next.setHours(base.getHours(), base.getMinutes(), 0, 0);
    setAppointmentDateTime(next);
    if (vehicleRentalBooking && (!rentalReturnDateTime || rentalReturnDateTime <= next)) {
      setRentalReturnDateTime(alignRentalDateTimeToBusinessHours(new Date(next.getTime() + 86400000)));
    }
    setDatePickerVisible(false);
  };

  const handleConfirmTime = (selectedTime) => {
    const base = appointmentDateTime ? new Date(appointmentDateTime) : new Date();
    base.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
    setAppointmentDateTime(base);
    if (vehicleRentalBooking && (!rentalReturnDateTime || rentalReturnDateTime <= base)) {
      setRentalReturnDateTime(alignRentalDateTimeToBusinessHours(new Date(base.getTime() + 86400000)));
    }
    setTimePickerVisible(false);
  };

  const handleConfirmReturnDate = (selectedDate) => {
    const base = rentalReturnDateTime || new Date((appointmentDateTime || new Date()).getTime() + 86400000);
    const next = new Date(selectedDate);
    next.setHours(base.getHours(), base.getMinutes(), 0, 0);
    setRentalReturnDateTime(next);
    setReturnDatePickerVisible(false);
  };

  const handleConfirmReturnTime = (selectedTime) => {
    const base = rentalReturnDateTime || new Date((appointmentDateTime || new Date()).getTime() + 86400000);
    base.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
    setRentalReturnDateTime(base);
    setReturnTimePickerVisible(false);
  };

  const handleSend = async () => {
    if (!isReady || loading) return;
    setSubmissionError('');

    if (isPropertyViewing && new Date(appointmentDateTime).getTime() <= Date.now()) {
      setSubmissionError(viewingCopy.future);
      return;
    }
    if (rentalHoursWarningMessages.length) {
      setSubmissionError(rentalHoursWarningMessages.join(' '));
      return;
    }
    if (!isPropertyViewing) {
      const canSend = await ensurePushReadyOrAlert({ source: 'create-appointment', language: activeLanguage });
      if (!canSend) {
        navigation.navigate('NotificationLabs');
        return;
      }
    }

    if (isSelfAppointment) {
      Alert.alert(
        copy.impossibleTitle,
        copy.impossibleBody
      );
      return;
    }

    const dateTime = appointmentDateTime;
    const dateLabel = formatDateLabel(dateTime, resolvedCopyLanguage);
    const timeLabel = formatTimeLabel(dateTime, resolvedCopyLanguage);

    setLoading(true);
    try {
      const isAudioAppointment = appointmentType === 'audio';
      const shouldAttachVideoLink = appointmentType === 'video' || isAudioAppointment;
      const generatedVideoLink = shouldAttachVideoLink
        ? buildVideoMeetingUrl({
            companyId,
            senderId: user?._id,
            receiverId: selectedUser?._id,
            date: dateTime,
          })
        : '';
      const finalLocation = shouldAttachVideoLink
        ? (location.trim() || generatedVideoLink)
        : location;
      const rentalSummary = vehicleRentalBooking
        ? [
            `${paymentCopy.pickup}: ${formatDateLabel(dateTime, resolvedCopyLanguage)} ${formatTimeLabel(dateTime, resolvedCopyLanguage)}`,
            `${paymentCopy.return}: ${formatDateLabel(rentalReturnDateTime, resolvedCopyLanguage)} ${formatTimeLabel(rentalReturnDateTime, resolvedCopyLanguage)}`,
            `${paymentCopy.pickupLocation}: ${location.trim()}`,
            `${rentalDurationDays} ${paymentCopy.days}`,
          ].join('\n')
        : '';
      const callLinkPrefix = isAudioAppointment
        ? (copy.audioLinkPrefix || copy.typeAudioLabel || 'Audio link')
        : copy.videoLinkPrefix;
      const finalNote = [
        note.trim(),
        shouldAttachVideoLink ? `${callLinkPrefix}: ${generatedVideoLink}` : '',
        rentalSummary,
      ].filter(Boolean).join('\n\n');

      const appointmentResult = await createAppointment({
        companyId,
        ...(route?.params?.marketplaceListingId ? { marketplaceListingId: route.params.marketplaceListingId } : {}),
        serviceId: route?.params?.serviceId || service?._id,
        selectedServiceImage: route?.params?.selectedServiceImage || service?.selectedImage || service?.image || '',
        serviceSelection: service ? {
          serviceId: String(service._id || service.serviceId || ''),
          name: service.name || '',
          quantity: Math.max(1, Number(service.quantity) || 1),
          categoryId: service.categoryId || '',
          category: service.category || service.categoryLabel || '',
          price: service.price ?? null,
          selectedImage: service.selectedImage || service.image || '',
        } : undefined,
        serviceSelections: selectedServices.map((item) => ({
          serviceId: String(item?._id || item?.serviceId || ''),
          name: item?.name || '',
          quantity: Math.max(1, Number(item?.quantity) || 1),
          categoryId: item?.categoryId || '',
          category: item?.category || item?.categoryLabel || '',
          price: item?.price ?? null,
          selectedImage: item?.selectedImage || item?.image || '',
        })),
        senderId: user._id,
        receiverId: selectedUser._id,
        title,
        date: dateTime.toISOString(),
        time: timeLabel,
        duration,
        type: appointmentType,
        location: finalLocation,
        note: finalNote,
        priority,
        reminder,
        repeat,
        privacy,
        ...(canPayAppointment ? { paymentMethod } : {}),
        ...(slotHold?.id ? { holdId: slotHold.id } : {}),
        ...(vehicleRentalBooking ? { rentalDetails: {
          pickupAt: dateTime.toISOString(),
          returnAt: rentalReturnDateTime.toISOString(),
          pickupLocation: location.trim(),
        } } : {}),
        message: vehicleRentalBooking
          ? `${title} — ${paymentCopy.pickup}: ${dateLabel} ${timeLabel} · ${paymentCopy.return}: ${formatDateLabel(rentalReturnDateTime, resolvedCopyLanguage)} ${formatTimeLabel(rentalReturnDateTime, resolvedCopyLanguage)}`
          : `${title} — ${dateLabel} ${copy.messageAt} ${timeLabel} (${duration})${isPropertyViewing && location.trim() ? ` · ${location.trim()}` : ''}${isPropertyViewing && privacy === 'shared' && note.trim() ? `\n${note.trim()}` : ''}`,
      });
      holdIdRef.current = '';
      setSlotHold(null);
      if (canPayAppointment) {
        if (!appointmentResult?.checkoutUrl) throw new Error(copy.error || 'Unable to start secure checkout.');
        await Linking.openURL(appointmentResult.checkoutUrl);
      }
      if (isPropertyViewing) setViewingSubmitted(true);
      else navigation.goBack();
    } catch (e) {
      console.log('❌ CREATE APPOINTMENT ERROR:', e.response?.data || e.message);
      setSubmissionError(e?.response?.data?.error || (isPropertyViewing ? viewingCopy.error : t('error', 'Unable to send the request.')));
      if (e?.response?.status === 409 && slotFlow) {
        holdIdRef.current = '';
        setSlotHold(null);
        setSelectedSlot(null);
        setAppointmentDateTime(null);
        loadBookingAvailability();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleBackToBookings = () => {
    const parentNav = navigation.getParent?.();
    const routeNames = parentNav?.getState?.()?.routeNames || [];

    if (routeNames.includes('Booking')) {
      parentNav.navigate('Booking');
      return;
    }

    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  };

  if (viewingSubmitted) {
    return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" /><View style={styles.viewingSuccess}><Text style={styles.viewingSuccessTitle}>{viewingCopy.success}</Text><Text style={styles.viewingSuccessText}>{viewingCopy.pending}</Text><TouchableOpacity style={styles.submitBtn} onPress={() => {
      const root = navigation.getParent?.()?.getParent?.();
      if (root) root.navigate('MarketplaceBrowse');
      else navigation.goBack();
    }} accessibilityRole="button"><Text style={styles.submitBtnText}>{viewingCopy.done}</Text></TouchableOpacity></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" />

      {/* Nav Bar */}
      <View style={styles.navBar}>
        <TouchableOpacity
          style={styles.navBackBtn}
          onPress={handleBackToBookings}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
        >
          <ChevronLeft size={17} color={C.primary} strokeWidth={2.7} />
          <Text style={styles.navCancel}>{copy.back}</Text>
        </TouchableOpacity>
        <Text style={styles.navTitle} numberOfLines={1}>{isPropertyViewing ? viewingCopy.title : vehicleRentalBooking ? paymentCopy.title : isBeautyFashionBooking ? beautyCopy.service : copy.navTitle}</Text>
        {/* The long rental action lives in the bottom button: it does not fit here. */}
        {vehicleRentalBooking ? (
          <View style={styles.navSpacer} />
        ) : (
          <TouchableOpacity
            style={[styles.navSendBtn, (!isReady || loading) && styles.navSendBtnDisabled]}
            onPress={handleSend}
            disabled={!isReady || loading}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
          >
            <Text style={[styles.navSend, (!isReady || loading) && styles.navSendDisabledText]} numberOfLines={1}>
              {loading ? copy.sending : isPropertyViewing ? viewingCopy.send : isBeautyFashionBooking && canPayAppointment ? paymentCopy.authorize : isBeautyFashionBooking ? beautyCopy.confirm : copy.send}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {isPropertyViewing ? <View style={styles.viewingNotice}><Text style={styles.viewingNoticeText}>{viewingCopy.notice}</Text></View> : null}
        {vehicleRentalBooking ? (
          <View style={styles.rentalSteps}>
            {[
              { label: paymentCopy.pickup, done: !!appointmentDateTime },
              { label: paymentCopy.return, done: !!rentalReturnDateTime },
              { label: paymentCopy.requestStep, done: false },
            ].map((step, index, steps) => {
              const active = !step.done && steps.findIndex((item) => !item.done) === index;
              return (
                <React.Fragment key={step.label}>
                  <View style={styles.rentalStep}>
                    <View style={[styles.rentalStepDot, (step.done || active) && styles.rentalStepDotActive]}>
                      {step.done ? (
                        <Check size={12} color="#FFFFFF" strokeWidth={3} />
                      ) : (
                        <Text style={[styles.rentalStepNumber, active && styles.rentalStepNumberActive]}>{index + 1}</Text>
                      )}
                    </View>
                    <Text style={[styles.rentalStepLabel, active && styles.rentalStepLabelActive]} numberOfLines={1}>{step.label}</Text>
                  </View>
                  {index < steps.length - 1 ? (
                    <View style={[styles.rentalStepLine, step.done && styles.rentalStepLineDone]} />
                  ) : null}
                </React.Fragment>
              );
            })}
          </View>
        ) : null}
        {vehicleRentalBooking ? (
          <View style={styles.rentalBookingHero}>
            <Text style={styles.rentalBookingKicker}>{paymentCopy.title}</Text>
            <Text style={styles.rentalBookingTitle}>{service?.name || title.trim()}</Text>
            <Text style={styles.rentalBookingCompany}>{route?.params?.companyName || selectedUser?.name || ''}</Text>
            <Text style={styles.rentalBookingRate}>{Number(service?.price) > 0 ? `${formatMoney(service.price)} ${getVehicleRentalPriceUnitLabel(service, resolvedCopyLanguage === 'fr')}` : (resolvedCopyLanguage === 'fr' ? 'Tarif à confirmer' : 'Price on request')}</Text>
            <View style={styles.rentalBookingSummary}>
              <Text style={styles.rentalBookingSummaryText}>{appointmentDateTime ? formatDateLabel(appointmentDateTime, resolvedCopyLanguage) : paymentCopy.pickup}</Text>
              <Text style={styles.rentalBookingSummaryArrow}>→</Text>
              <Text style={styles.rentalBookingSummaryText}>{rentalReturnDateTime ? formatDateLabel(rentalReturnDateTime, resolvedCopyLanguage) : paymentCopy.return}</Text>
            </View>
            {rentalDurationDays ? <Text style={styles.rentalBookingDays}>{rentalDaysLabel(rentalDurationDays)}</Text> : null}
          </View>
        ) : isBeautyFashionBooking ? (
          <>
            <View style={styles.beautyStepper}>
              {[
                { label: beautyCopy.serviceStep, complete: true, active: false },
                { label: beautyCopy.dateStep, complete: !!appointmentDateTime, active: !appointmentDateTime },
                { label: beautyCopy.requestStep, complete: false, active: !!appointmentDateTime },
              ].map((step, index) => (
                <View key={step.label} style={styles.beautyStep}>
                  <View style={[styles.beautyStepDot, (step.complete || step.active) && styles.beautyStepDotActive]}>
                    <Text style={[styles.beautyStepNumber, (step.complete || step.active) && styles.beautyStepNumberActive]}>{step.complete ? '✓' : index + 1}</Text>
                  </View>
                  <Text style={[styles.beautyStepLabel, step.active && styles.beautyStepLabelActive]}>{step.label}</Text>
                </View>
              ))}
            </View>
            <View style={styles.beautyHeroCard}>
              <Text style={styles.beautyHeroKicker}>{beautyCopy.service}</Text>
              <Text style={styles.beautyHeroTitle}>{service?.name || title.trim()}</Text>
              <Text style={styles.beautyHeroSub}>{route?.params?.companyName || selectedUser?.name || ''}</Text>
              <View style={styles.beautyHeroMeta}>
                <Text style={styles.beautyHeroChip}>{beautyCopy.inPerson}</Text>
                {service?.price > 0 ? <Text style={styles.beautyHeroChip}>${Number(service.price).toFixed(2)}</Text> : null}
              </View>
            </View>
          </>
        ) : (
          <View style={styles.heroCard}>
            <View pointerEvents="none" style={styles.heroGlowA} />
            <View pointerEvents="none" style={styles.heroGlowB} />
            <View style={styles.heroKickerChip}>
              <Sparkles size={12} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.heroKicker}>{copy.planning}</Text>
            </View>
            <Text style={styles.heroTitle}>{title.trim() || copy.navTitle}</Text>
            <Text style={styles.heroSub}>{copy.heroSub}</Text>
            <View style={styles.heroMetaWrap}>
              <View style={styles.heroMetaChip}>
                <SelectedTypeIcon size={12} color="#FFFFFF" strokeWidth={2.3} />
                <Text style={styles.heroMetaText}>{selectedTypeLabel}</Text>
              </View>
              <View style={styles.heroMetaChip}>
                <Clock3 size={12} color="#FFFFFF" strokeWidth={2.3} />
                <Text style={styles.heroMetaText}>{duration}</Text>
              </View>
              <View style={styles.heroMetaChip}>
                <CalendarDays size={12} color="#FFFFFF" strokeWidth={2.3} />
                <Text style={styles.heroMetaText}>{appointmentDateTime ? formatDateLabel(appointmentDateTime, resolvedCopyLanguage) : copy.chooseDate}</Text>
              </View>
            </View>
          </View>
        )}

        {/* Destinataire auto */}
        <SectionLabel text={isBeautyFashionBooking ? beautyCopy.provider : copy.recipient} />
        <Card>
          {selectedUser ? (
            <React.Fragment key={selectedUser._id}>
              <UserRow
                user={selectedUser}
                selected
                onPress={undefined}
              />
            </React.Fragment>
          ) : (
            <View style={styles.row}>
              <Text style={styles.rowSublabel}>{copy.noOwner}</Text>
            </View>
          )}
        </Card>
        {isSelfAppointment && (
          <Text style={styles.hint}>
            {copy.selfHint}
          </Text>
        )}

        {/* Type */}
        {!isBeautyFashionBooking && !vehicleRentalBooking ? (
          <>
            <SectionLabel text={copy.typeSection} />
            <View style={styles.typeGrid}>
              {localizedTypes.map(t => (
                <TypeCard key={t.id} item={t} selected={appointmentType === t.id} onPress={() => setAppointmentType(t.id)} />
              ))}
            </View>
          </>
        ) : null}

        {/* Date & heure */}
        <SectionLabel text={vehicleRentalBooking && showSlotArea ? paymentCopy.pickup : vehicleRentalBooking ? `${paymentCopy.pickup} & ${paymentCopy.return}` : isBeautyFashionBooking ? beautyCopy.dateTime : copy.dateTimeSection} />
        {showSlotArea ? (
          <>
          <Card>
            {!bookingAvailability && !availabilityError ? (
              <View style={styles.slotLoadingRow}>
                <ActivityIndicator size="small" color={C.primary} />
                <Text style={styles.slotLoadingText}>{slotCopy.loading}</Text>
              </View>
            ) : availabilityError && !bookingAvailability ? (
              <View style={styles.slotStateBox}>
                <Text style={styles.slotErrorText}>{availabilityError || slotCopy.error}</Text>
                <TouchableOpacity style={styles.slotRetryBtn} onPress={loadBookingAvailability} accessibilityRole="button">
                  <Text style={styles.slotRetryText}>{slotCopy.retry}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={styles.slotHeaderRow}>
                  <View style={styles.slotHeaderIcon}>
                    <CalendarDays size={15} color={C.primary} strokeWidth={2.2} />
                  </View>
                  <Text style={styles.slotHintText}>{slotCopy.hint}</Text>
                  <View style={styles.slotDurationPill}>
                    <Clock3 size={11} color={C.primaryDark} strokeWidth={2.2} />
                    <Text style={styles.slotDurationPillText}>{bookingAvailability?.slotDurationMinutes || 60} {slotCopy.minutes}</Text>
                  </View>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slotDaysRow}>
                  {(bookingAvailability?.days || []).map((day) => {
                    const parts = formatSlotDay(day.date);
                    const hasFree = day.slots?.some((slot) => slot.available);
                    const selected = day.date === selectedDayKey;
                    return (
                      <TouchableOpacity
                        key={day.date}
                        style={[styles.slotDayChip, selected && styles.slotDayChipSelected, (day.closed || !hasFree) && styles.slotDayChipMuted]}
                        onPress={() => { if (!day.closed) { setSelectedDayKey(day.date); setSlotNotice(''); setWaitlistDone(false); } }}
                        disabled={day.closed}
                        accessibilityRole="button"
                        accessibilityState={{ selected, disabled: day.closed }}
                      >
                        <Text style={[styles.slotDayWeekday, selected && styles.slotDayTextSelected]}>{parts.weekday}</Text>
                        <Text style={[styles.slotDayNumber, selected && styles.slotDayTextSelected]}>{parts.day}</Text>
                        <Text style={[styles.slotDayMonth, selected && styles.slotDayTextSelected]}>{day.closed ? slotCopy.closed : parts.month}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                {selectedDay ? (
                  selectedDay.closed ? (
                    <Text style={styles.slotEmptyText}>{slotCopy.closed}</Text>
                  ) : (
                    <>
                      {selectedDay.slots?.length ? (
                        <View style={styles.slotGrid}>
                          {selectedDay.slots.map((slot) => {
                            const isSelected = selectedSlot?.start === slot.start;
                            return (
                              <TouchableOpacity
                                key={slot.start}
                                style={[styles.slotChip, !slot.available && styles.slotChipUnavailable, isSelected && styles.slotChipSelected]}
                                onPress={() => handleSelectSlot(slot)}
                                disabled={!slot.available || slotHolding}
                                accessibilityRole="button"
                                accessibilityState={{ selected: isSelected, disabled: !slot.available || slotHolding }}
                              >
                                <Text style={[styles.slotChipText, !slot.available && styles.slotChipTextUnavailable, isSelected && styles.slotChipTextSelected]}>{slot.label}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ) : (
                        <Text style={styles.slotEmptyText}>{slotCopy.noSlots}</Text>
                      )}
                      {!selectedDay.slots?.some((slot) => slot.available) ? (
                        waitlistDone ? (
                          <Text style={styles.slotWaitlistDone}>{slotCopy.waitlistDone}</Text>
                        ) : (
                          <TouchableOpacity style={styles.slotWaitlistBtn} onPress={handleJoinWaitlist} disabled={waitlistBusy} accessibilityRole="button">
                            {waitlistBusy ? <ActivityIndicator size="small" color={C.primary} /> : <Text style={styles.slotWaitlistText}>{slotCopy.waitlist}</Text>}
                          </TouchableOpacity>
                        )
                      ) : null}
                    </>
                  )
                ) : null}
                {slotHolding ? (
                  <View style={styles.slotLoadingRow}>
                    <ActivityIndicator size="small" color={C.primary} />
                    <Text style={styles.slotLoadingText}>{slotCopy.holding}</Text>
                  </View>
                ) : null}
                {selectedSlot ? (
                  <View style={styles.slotChosenBox}>
                    <View style={styles.slotChosenIcon}>
                      <Check size={13} color="#FFFFFF" strokeWidth={3} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.slotChosenLabel}>{slotCopy.chosen}</Text>
                      <Text style={styles.slotChosenValue}>
                        {formatDateLabel(new Date(selectedSlot.start), resolvedCopyLanguage)} · {selectedSlot.label}
                      </Text>
                      {slotHold ? (
                        <View style={styles.slotHoldRow}>
                          <Clock3 size={12} color={C.textSecondary} strokeWidth={2.2} />
                          <Text style={styles.slotHoldText}>{slotCopy.holdLeft.replace('{time}', formatHoldLeft(remainingHoldMs))}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                ) : null}
                {slotNotice ? <Text style={styles.slotErrorText}>{slotNotice}</Text> : null}
              </>
            )}
          </Card>
          {vehicleRentalBooking ? (
            <>
              <SectionLabel text={paymentCopy.return} />
              <Card>
                <View style={styles.pickerRow}>
                  <FieldRow
                    invalid={Boolean(rentalReturnIssue)}
                    iconNode={<RotateCcw size={18} color={C.primary} strokeWidth={2} />}
                    caption={paymentCopy.returnDate}
                    placeholder={paymentCopy.chooseReturn}
                    value={rentalReturnDateTime ? formatDateLabel(rentalReturnDateTime, resolvedCopyLanguage) : ''}
                    onChangeText={() => {}}
                  />
                  <TouchableOpacity style={styles.overlayTouch} onPress={openReturnDatePicker} activeOpacity={0.8} />
                </View>
                <RowSeparator />
                <View style={styles.pickerRow}>
                  <FieldRow
                    invalid={Boolean(rentalReturnIssue)}
                    iconNode={<Clock size={18} color={C.primary} strokeWidth={2} />}
                    caption={paymentCopy.returnTime}
                    placeholder={copy.timePlaceholder}
                    value={rentalReturnDateTime ? formatTimeLabel(rentalReturnDateTime, resolvedCopyLanguage) : ''}
                    onChangeText={() => {}}
                  />
                  <TouchableOpacity style={styles.overlayTouch} onPress={openReturnTimePicker} activeOpacity={0.8} />
                </View>
                <View style={styles.rentalQuickDuration}>
                  {[1, 3, 7].map((days) => (
                    <TouchableOpacity
                      key={days}
                      style={[styles.rentalQuickChip, rentalDurationDays === days && styles.rentalQuickChipActive]}
                      onPress={() => applyRentalReturnAfterDays(days)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: rentalDurationDays === days }}
                    >
                      <Text style={[styles.rentalQuickChipText, rentalDurationDays === days && styles.rentalQuickChipTextActive]}>{rentalDaysLabel(days)}</Text>
                    </TouchableOpacity>
                  ))}
                  {rentalDurationDays ? <Text style={styles.rentalDurationLabel}>{rentalDaysLabel(rentalDurationDays)}</Text> : null}
                </View>
              </Card>
            </>
          ) : null}
          </>
        ) : (
        <Card>
                      <View style={styles.pickerRow}>
            <FieldRow
              iconNode={<Calendar size={18} color={C.primary} strokeWidth={2} />}
              caption={vehicleRentalBooking ? paymentCopy.pickupDate : ''}
              placeholder={copy.datePlaceholder}
              value={appointmentDateTime ? formatDateLabel(appointmentDateTime, resolvedCopyLanguage) : ''}
              invalid={Boolean(rentalPickupIssue)}
              onChangeText={() => {}}
            />
            <TouchableOpacity style={styles.overlayTouch} onPress={openDatePicker} activeOpacity={0.8} />
          </View>
          <RowSeparator />
          <View style={styles.pickerRow}>
            <FieldRow
              iconNode={<Clock size={18} color={C.primary} strokeWidth={2} />}
              caption={vehicleRentalBooking ? paymentCopy.pickupTime : ''}
              placeholder={copy.timePlaceholder}
              value={appointmentDateTime ? formatTimeLabel(appointmentDateTime, resolvedCopyLanguage) : ''}
              invalid={Boolean(rentalPickupIssue)}
              onChangeText={() => {}}
            />
            <TouchableOpacity style={styles.overlayTouch} onPress={openTimePicker} activeOpacity={0.8} />
          </View>
          {vehicleRentalBooking ? (
            <>
              <RowSeparator />
              <View style={styles.pickerRow}>
                <FieldRow
                  invalid={Boolean(rentalReturnIssue)}
                  iconNode={<RotateCcw size={18} color={C.primary} strokeWidth={2} />}
                  caption={paymentCopy.returnDate}
                  placeholder={paymentCopy.chooseReturn}
                  value={rentalReturnDateTime ? formatDateLabel(rentalReturnDateTime, resolvedCopyLanguage) : ''}
                  onChangeText={() => {}}
                />
                <TouchableOpacity style={styles.overlayTouch} onPress={openReturnDatePicker} activeOpacity={0.8} />
              </View>
              <RowSeparator />
              <View style={styles.pickerRow}>
                <FieldRow
                  invalid={Boolean(rentalReturnIssue)}
                  iconNode={<Clock size={18} color={C.primary} strokeWidth={2} />}
                  caption={paymentCopy.returnTime}
                  placeholder={copy.timePlaceholder}
                  value={rentalReturnDateTime ? formatTimeLabel(rentalReturnDateTime, resolvedCopyLanguage) : ''}
                  onChangeText={() => {}}
                />
                <TouchableOpacity style={styles.overlayTouch} onPress={openReturnTimePicker} activeOpacity={0.8} />
              </View>
              <View style={styles.rentalQuickDuration}>
                {[1, 3, 7].map((days) => (
                  <TouchableOpacity
                    key={days}
                    style={[styles.rentalQuickChip, rentalDurationDays === days && styles.rentalQuickChipActive]}
                    onPress={() => applyRentalReturnAfterDays(days)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: rentalDurationDays === days }}
                  >
                    <Text style={[styles.rentalQuickChipText, rentalDurationDays === days && styles.rentalQuickChipTextActive]}>{rentalDaysLabel(days)}</Text>
                  </TouchableOpacity>
                ))}
                {rentalDurationDays ? <Text style={styles.rentalDurationLabel}>{rentalDaysLabel(rentalDurationDays)}</Text> : null}
              </View>
            </>
          ) : (
            <>
              <RowSeparator />
              <View style={styles.fieldRow}>
                <FieldIcon><Clock3 size={17} color={C.primary} strokeWidth={2.2} /></FieldIcon>
                <Text style={[styles.rowLabel, { flex: 1 }]}>{copy.duration}</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipScrollContent}>
                {DURATIONS.map(d => <DurationChip key={d} label={d} selected={duration === d} onPress={() => setDuration(d)} />)}
              </ScrollView>
            </>
          )}
        </Card>
        )}

        {rentalHoursRows.length ? (
          <>
            <SectionLabel text={paymentCopy.hoursTitle} />
            <Card>
              <View style={styles.rentalHoursHeader}>
                <View style={styles.rentalHoursIcon}>
                  <Clock3 size={18} color={C.primary} strokeWidth={2.2} />
                </View>
                <View style={styles.rentalHoursHeaderCopy}>
                  <View style={styles.rentalHoursTitleRow}>
                    <Text style={styles.rentalHoursTitle}>{paymentCopy.hoursTitle}</Text>
                    {isOpenNow !== null ? (
                      <View style={[styles.rentalHoursStatus, isOpenNow ? styles.rentalHoursStatusOpen : styles.rentalHoursStatusClosed]}>
                        <View style={[styles.rentalHoursStatusDot, isOpenNow ? styles.rentalHoursStatusDotOpen : styles.rentalHoursStatusDotClosed]} />
                        <Text style={[styles.rentalHoursStatusText, isOpenNow ? styles.rentalHoursStatusTextOpen : styles.rentalHoursStatusTextClosed]}>
                          {isOpenNow ? paymentCopy.openNow : paymentCopy.closedNow}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.rentalHoursNote}>{vehicleRentalBooking ? paymentCopy.hoursNote : paymentCopy.hoursNoteAppointment}</Text>
                </View>
              </View>
              <View style={styles.rentalHoursBody}>
              <View style={styles.rentalHoursList}>
                {rentalHoursRows.map((row, index) => (
                  <View
                    key={row.day}
                    style={[
                      styles.rentalHoursRow,
                      row.isToday && styles.rentalHoursRowToday,
                      index === rentalHoursRows.length - 1 && styles.rentalHoursRowLast,
                    ]}
                  >
                    {row.isToday ? <View style={styles.rentalHoursTodayBar} /> : null}
                    <View style={styles.rentalHoursDayWrap}>
                      <Text style={[styles.rentalHoursDay, row.isToday && styles.rentalHoursDayToday, row.closed && styles.rentalHoursDayClosed]}>{row.label}</Text>
                      {row.isToday ? (
                        <View style={styles.rentalHoursTodayBadge}>
                          <Text style={styles.rentalHoursTodayText}>{paymentCopy.todayLabel}</Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.rentalHoursValueWrap}>
                      {row.closed ? (
                        <View style={styles.rentalHoursClosedPill}>
                          <Text style={styles.rentalHoursClosedText}>{row.schedule}</Text>
                        </View>
                      ) : (
                        <>
                          <Text style={[styles.rentalHoursValue, row.isToday && styles.rentalHoursValueToday]}>{row.schedule}</Text>
                          {row.breakLabel ? <Text style={styles.rentalHoursBreak}>{`${paymentCopy.breakLabel} ${row.breakLabel}`}</Text> : null}
                        </>
                      )}
                    </View>
                  </View>
                ))}
              </View>
              {(rentalPickupOutsideHours || rentalReturnOutsideHours) ? (
                <View style={styles.rentalHoursWarningBox}>
                  <AlertCircle size={15} color={C.warning} strokeWidth={2.2} />
                  <View style={styles.rentalHoursWarningCopy}>
                    {rentalHoursWarningMessages.map((message) => (
                      <Text key={message} style={styles.rentalHoursWarningText}>{message}</Text>
                    ))}
                  </View>
                </View>
              ) : null}
              </View>
            </Card>
          </>
        ) : null}

        {appointmentPriceTotal !== null ? (
          <>
            <SectionLabel text={paymentCopy.title} />
            <Card>
              <View style={styles.paymentBody}>
                {availablePaymentMethods.length ? (
                  <View style={styles.paymentHintRow}>
                    <View style={styles.paymentHintIcon}>
                      <Lock size={13} color={C.primary} strokeWidth={2.4} />
                    </View>
                    <Text style={styles.paymentHint}>{depositActive && depositAmount > 0 ? paymentCopy.depositHint : paymentCopy.hint}</Text>
                  </View>
                ) : (
                  <View style={styles.paymentNotice}>
                    <Text style={styles.paymentNoticeText}>{paymentCopy.unavailable}</Text>
                  </View>
                )}
                {depositConfigured && !availablePaymentMethods.length ? (
                  <View style={styles.paymentNotice}>
                    <Text style={styles.paymentNoticeText}>{`${depositActive && depositAmount > 0 ? depositRuleWithAmount : paymentCopy.depositRule.replace('{rule}', depositRuleLabel)} ${paymentCopy.depositOffline}`}</Text>
                  </View>
                ) : null}
                {vehicleRentalBooking && rentalDurationDays ? (
                  <View style={styles.rentalPriceRow}>
                    <Text style={styles.rentalPriceLabel} numberOfLines={1}>
                      {formatMoney(appointmentPriceBase)} {rentalPriceUnit === 'week' ? paymentCopy.perWeek : rentalPriceUnit === 'month' ? paymentCopy.perMonth : paymentCopy.perDay}
                    </Text>
                    <View style={styles.rentalPriceCountPill}>
                      <Text style={styles.rentalPriceCount}>× {rentalUnitCountLabel(rentalBillingUnits || 1)}</Text>
                    </View>
                  </View>
                ) : null}
                {availablePaymentMethods.length ? (
                  <View style={styles.paymentMethodRow}>
                    {availablePaymentMethods.map(([method, label]) => {
                      const selected = paymentMethod === method;
                      return (
                        <TouchableOpacity key={method} style={[styles.paymentMethodChip, selected && styles.paymentMethodChipActive]} onPress={() => setPaymentMethod(method)} accessibilityRole="button" accessibilityState={{ selected }}>
                          {selected ? (
                            <View style={styles.paymentMethodCheck}>
                              <Check size={11} color="#FFFFFF" strokeWidth={3.2} />
                            </View>
                          ) : null}
                          <Text style={[styles.paymentMethodText, selected && styles.paymentMethodTextActive]}>{label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}
              </View>
              <View style={styles.paymentTotalRow}>
                <Text style={styles.paymentTotalLabel}>{vehicleRentalBooking ? paymentCopy.total : paymentCopy.priceLabel}</Text>
                <View style={styles.paymentTotalAmount}>
                  <Text style={styles.paymentTotalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{formatMoney(appointmentPriceTotal)}</Text>
                  <Text style={styles.paymentTotalCurrency}>USD</Text>
                </View>
              </View>
              {depositActive && depositAmount > 0 ? (
                <View style={styles.depositBox}>
                  <View style={styles.depositRow}>
                    <Text style={styles.depositLabel}>{paymentCopy.depositPayNow}</Text>
                    <Text style={styles.depositValue}>{depositPercentLabel ? `${depositPercentLabel} = ${formatMoney(depositAmount)}` : formatMoney(depositAmount)}</Text>
                  </View>
                  <View style={styles.depositRow}>
                    <Text style={styles.depositLabel}>{paymentCopy.depositRemaining}</Text>
                    <Text style={styles.depositRest}>{formatMoney(depositRemaining)}</Text>
                  </View>
                  <Text style={styles.depositPolicy}>{paymentCopy.depositPolicy.replace('{hours}', String(depositSettings?.refundWindowHours ?? 24))}</Text>
                </View>
              ) : null}
            </Card>
          </>
        ) : null}

        {/* Détails */}
        <SectionLabel text={vehicleRentalBooking ? paymentCopy.pickupLocation : isBeautyFashionBooking ? beautyCopy.requestDetails : copy.details} />
        <Card>
          {vehicleRentalBooking ? null : (
            <>
              <FieldRow
                iconNode={<Pencil size={18} color={C.primary} strokeWidth={2} />}
                placeholder={copy.titlePlaceholder}
                value={title}
                onChangeText={(value) => {
                  setTitleEdited(true);
                  setTitle(value);
                }}
              />
              <RowSeparator />
            </>
          )}
          <FieldRow
            iconNode={<MapPin size={18} color={C.primary} strokeWidth={2} />}
            placeholder={vehicleRentalBooking ? paymentCopy.pickupLocation : isBeautyFashionBooking ? beautyCopy.location : copy.locationPlaceholder}
            value={location}
            onChangeText={setLocation}
          />
          {!isBeautyFashionBooking && !vehicleRentalBooking ? <RowSeparator /> : null}
          {!isBeautyFashionBooking && !vehicleRentalBooking ? (
            <>
              <View style={styles.fieldRow}>
                <FieldIcon><AlertCircle size={17} color={C.primary} strokeWidth={2.2} /></FieldIcon>
                <Text style={styles.rowLabel}>{copy.priority}</Text>
              </View>
              <View style={styles.priorityRow}>
                {localizedPriorities.map(p => (
                  <PriorityChip
                    key={p.id}
                    item={p}
                    selected={priority === p.id}
                    onPress={() => setPriority(p.id)}
                  />
                ))}
              </View>
            </>
          ) : null}
        </Card>

        {/* Notes */}
        <SectionLabel text={copy.notes} />
        <Card>
          <FieldRow
            iconNode={<FileText size={18} color={C.primary} strokeWidth={2} />}
            placeholder={vehicleRentalBooking ? paymentCopy.notePlaceholder : copy.notePlaceholder}
            value={note}
            onChangeText={(value) => {
              setNoteEdited(true);
              setNote(value);
            }}
            multiline
          />
        </Card>

        {/* Options */}
        {!isBeautyFashionBooking && !vehicleRentalBooking ? <>
        <SectionLabel text={copy.options} />
        <Card>
          <View style={styles.row}>
            <FieldIcon><Bell size={17} color={C.primary} strokeWidth={2.2} /></FieldIcon>
            <View style={styles.rowBody}>
              <Text style={styles.rowLabel}>{copy.reminder}</Text>
              <Text style={styles.rowSublabel}>{copy.reminderSub}</Text>
            </View>
            <GoonSwitch
              value={reminder}
              onValueChange={setReminder}
              trackColor={{ false: C.separator, true: C.primary }}
              thumbColor="#FFFFFF"
              ios_backgroundColor={C.separator}
            />
          </View>
          <RowSeparator />
          <TouchableOpacity style={styles.row} activeOpacity={0.6} onPress={openRepeatSelector}>
            <FieldIcon><RefreshCw size={16} color={C.primary} strokeWidth={2.2} /></FieldIcon>
            <View style={styles.rowBody}>
              <Text style={styles.rowLabel}>{copy.repetition}</Text>
              <Text style={styles.rowSublabel}>{repeatLabel}</Text>
            </View>
            <ChevronRight size={18} color={C.textTertiary} strokeWidth={2.2} />
          </TouchableOpacity>
          <RowSeparator />
          <TouchableOpacity style={styles.row} activeOpacity={0.6} onPress={openPrivacySelector}>
            <FieldIcon><Lock size={16} color={C.primary} strokeWidth={2.2} /></FieldIcon>
            <View style={styles.rowBody}>
              <Text style={styles.rowLabel}>{copy.privacy}</Text>
              <Text style={styles.rowSublabel}>{privacyLabel}</Text>
            </View>
            <ChevronRight size={18} color={C.textTertiary} strokeWidth={2.2} />
          </TouchableOpacity>
        </Card>
        </> : null}

        {/* Status hint */}
        {!isReady && (
          <Text style={styles.hint}>
            {[
              isSelfAppointment && copy.missingDifferentAccount,
              !selectedUser && copy.missingRecipient,
              !title.trim() && copy.missingTitle,
              !appointmentDateTime && copy.missingDateTime,
              vehicleRentalBooking && !rentalDurationDays && paymentCopy.chooseReturn,
              vehicleRentalBooking && !location.trim() && paymentCopy.pickupLocation,
            ]
              .filter(Boolean)
              .map((f, i, a) => (i === a.length - 1 ? f : f + ', '))
              .join('')
              .replace(/^./, s => `${copy.missingPrefix}${s}`)}
          </Text>
        )}

        <View style={{ height: 24 }} />
      </ScrollView>

      <View style={styles.footer}>
        {depositConfigured ? (
          <View style={[styles.footerDeposit, depositPayableOnline ? styles.footerDepositPayable : styles.footerDepositInfo]}>
            <Wallet size={16} color={depositPayableOnline ? C.primaryDark : C.warning} strokeWidth={2.2} />
            <Text style={[styles.footerDepositText, depositPayableOnline && styles.footerDepositTextPayable]}>{depositFooterText}</Text>
          </View>
        ) : null}
        {submissionError ? <Text style={styles.submissionError} accessibilityRole="alert">{submissionError}</Text> : null}
        <TouchableOpacity
          style={[styles.submitBtn, styles.footerSubmit, (!isReady || loading) && styles.submitBtnDisabled]}
          onPress={handleSend}
          disabled={!isReady || loading}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <View style={styles.submitBtnRow}>
            <Text style={styles.submitBtnText}>{loading ? copy.creating : isPropertyViewing ? viewingCopy.send : vehicleRentalBooking ? (canPayAppointment ? (depositPayableOnline ? paymentCopy.depositPayAndConfirm.replace('{amount}', formatMoney(depositAmount)) : paymentCopy.authorize) : paymentCopy.requestRental) : isBeautyFashionBooking && canPayAppointment ? paymentCopy.authorize : isBeautyFashionBooking ? beautyCopy.confirm : depositPayableOnline ? paymentCopy.depositPayAndConfirm.replace('{amount}', formatMoney(depositAmount)) : copy.confirm}</Text>
            {vehicleRentalBooking && appointmentPriceTotal !== null && isReady && !loading ? (
              <Text style={styles.submitBtnTotal}>${(depositPayableOnline && depositAmount > 0 ? depositAmount : appointmentPriceTotal).toFixed(2)}</Text>
            ) : null}
          </View>
        </TouchableOpacity>
      </View>
      </KeyboardAvoidingView>

      <DateTimePickerModal
        isVisible={isDatePickerVisible}
        mode="date"
        locale={LOCALE_BY_LANGUAGE[resolvedCopyLanguage] || 'en-US'}
        confirmTextIOS={copy.datePickerConfirm}
        cancelTextIOS={copy.datePickerCancel}
        date={appointmentDateTime || new Date()}
        minimumDate={new Date()}
        onConfirm={handleConfirmDate}
        onCancel={() => setDatePickerVisible(false)}
      />

      <DateTimePickerModal
        isVisible={isTimePickerVisible}
        mode="time"
        locale={LOCALE_BY_LANGUAGE[resolvedCopyLanguage] || 'en-US'}
        confirmTextIOS={copy.datePickerConfirm}
        cancelTextIOS={copy.datePickerCancel}
        date={appointmentDateTime || new Date()}
        onConfirm={handleConfirmTime}
        onCancel={() => setTimePickerVisible(false)}
        is24Hour
      />
      {vehicleRentalBooking ? (
        <>
          <DateTimePickerModal
            isVisible={isReturnDatePickerVisible}
            mode="date"
            locale={LOCALE_BY_LANGUAGE[resolvedCopyLanguage] || 'en-US'}
            confirmTextIOS={copy.datePickerConfirm}
            cancelTextIOS={copy.datePickerCancel}
            date={rentalReturnDateTime || new Date((appointmentDateTime || new Date()).getTime() + 86400000)}
            minimumDate={appointmentDateTime || new Date()}
            onConfirm={handleConfirmReturnDate}
            onCancel={() => setReturnDatePickerVisible(false)}
          />
          <DateTimePickerModal
            isVisible={isReturnTimePickerVisible}
            mode="time"
            locale={LOCALE_BY_LANGUAGE[resolvedCopyLanguage] || 'en-US'}
            confirmTextIOS={copy.datePickerConfirm}
            cancelTextIOS={copy.datePickerCancel}
            date={rentalReturnDateTime || new Date((appointmentDateTime || new Date()).getTime() + 86400000)}
            onConfirm={handleConfirmReturnTime}
            onCancel={() => setReturnTimePickerVisible(false)}
            is24Hour
          />
        </>
      ) : null}
    </SafeAreaView>
  );
}

// ─── Mock data (à retirer quand useHomeScreen est disponible) ─────────────────
const MOCK_USERS = [
  { _id: '1', name: 'Sophie Martin' },
  { _id: '2', name: 'Lucas Bernard' },
  { _id: '3', name: 'Amina Traore' },
];

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  // The safe area is white so the nav bar reaches the status bar.
  safe: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  flex: { flex: 1 },
  scroll: { flex: 1, backgroundColor: C.bg },
  scrollContent: { paddingBottom: 20 },
  viewingSuccess: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  viewingSuccessTitle: { color: C.textPrimary, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  viewingSuccessText: { color: C.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 10 },
  viewingNotice: { marginHorizontal: 16, marginTop: 16, padding: 12, borderRadius: 8, backgroundColor: '#F1E8F7' },
  viewingNoticeText: { color: '#50305F', fontSize: 13, lineHeight: 19 },
  submissionError: { color: C.danger, fontSize: 13, lineHeight: 18, textAlign: 'center', marginBottom: 10, marginHorizontal: 4 },

  // Nav
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.border,
  },
  navBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
    paddingLeft: 6,
    paddingRight: 10,
    paddingVertical: 7,
    borderRadius: T.radius.pill,
    backgroundColor: C.primaryLight,
    minWidth: 64,
  },
  navCancel: { fontSize: 14, color: C.primaryDark, fontWeight: '700' },
  navTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: C.textPrimary, paddingHorizontal: 8, letterSpacing: -0.2 },
  navSendBtn: {
    maxWidth: 132,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: T.radius.pill,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
  },
  navSendBtnDisabled: { backgroundColor: C.surfaceRaised, shadowOpacity: 0, elevation: 0 },
  navSend: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  navSendDisabledText: { color: C.textTertiary },
  navSendDisabled: { opacity: 0.35 },
  navSpacer: { width: 64 },

  rentalSteps: { flexDirection: 'row', alignItems: 'flex-start', marginHorizontal: 16, marginTop: 14 },
  rentalStep: { width: 84, alignItems: 'center' },
  rentalStepDot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border, backgroundColor: '#FFFFFF' },
  rentalStepDotActive: { backgroundColor: C.primary, borderColor: C.primary },
  rentalStepNumber: { color: C.label, fontSize: 12, fontWeight: '800' },
  rentalStepNumberActive: { color: '#FFFFFF' },
  rentalStepLabel: { marginTop: 6, color: C.label, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  rentalStepLabelActive: { color: C.primaryDark, fontWeight: '800' },
  rentalStepLine: { flex: 1, height: 2, marginTop: 12, marginHorizontal: 2, borderRadius: 1, backgroundColor: C.separator },
  rentalStepLineDone: { backgroundColor: C.primary },

  beautyStepper: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 16, marginTop: 16, paddingHorizontal: 8 },
  beautyStep: { flex: 1, alignItems: 'center', gap: 5 },
  beautyStepDot: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center', borderRadius: 13, borderWidth: 1, borderColor: '#D8CCC4', backgroundColor: '#FFFFFF' },
  beautyStepDotActive: { borderColor: '#F47732', backgroundColor: '#F47732' },
  beautyStepNumber: { color: C.label, fontSize: 10, fontWeight: '800' },
  beautyStepNumberActive: { color: '#FFFFFF' },
  beautyStepLabel: { color: C.label, fontSize: 9, textAlign: 'center' },
  beautyStepLabelActive: { color: '#D85D22', fontWeight: '800' },
  beautyHeroCard: { marginHorizontal: 16, marginTop: 16, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#F3D7C8', backgroundColor: '#FFF8F3' },
  beautyHeroKicker: { color: '#D85D22', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  beautyHeroTitle: { color: '#211D1B', fontSize: 18, fontWeight: '800', marginTop: 5 },
  beautyHeroSub: { color: '#857D78', fontSize: 12, marginTop: 3 },
  beautyHeroMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  beautyHeroChip: { color: '#A64C25', backgroundColor: '#FCE8DC', borderRadius: 14, paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, fontWeight: '700' },
  rentalBookingHero: { marginHorizontal: 16, marginTop: 14, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: C.border, backgroundColor: '#FFFFFF', gap: 6,
    shadowColor: '#381456', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 1 },
  rentalBookingKicker: { color: C.primary, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  rentalBookingTitle: { color: C.textPrimary, fontSize: 21, lineHeight: 26, fontWeight: '800', letterSpacing: -0.3 },
  rentalBookingCompany: { color: C.textSecondary, fontSize: 13 },
  rentalBookingRate: { color: C.primaryDark, fontSize: 14, fontWeight: '800', marginTop: 2 },
  rentalBookingSummary: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  rentalBookingSummaryText: { flex: 1, color: C.textPrimary, fontSize: 12, fontWeight: '700' },
  rentalBookingSummaryArrow: { color: C.primary, fontSize: 14, fontWeight: '800' },
  rentalHoursHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 14 },
  rentalHoursIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primaryLight, borderWidth: 1, borderColor: C.primaryMid },
  rentalHoursHeaderCopy: { flex: 1, gap: 4 },
  rentalHoursTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, rowGap: 6 },
  rentalHoursTitle: { flexShrink: 1, color: C.textPrimary, fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  rentalHoursNote: { color: C.textSecondary, fontSize: 12, lineHeight: 17 },
  rentalHoursBody: { paddingHorizontal: 16, paddingBottom: 16 },
  rentalHoursStatus: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, borderWidth: 1 },
  rentalHoursStatusOpen: { backgroundColor: '#EAF6EF', borderColor: '#CFE8DA' },
  rentalHoursStatusClosed: { backgroundColor: '#FCEDEC', borderColor: '#F4D3D0' },
  rentalHoursStatusDot: { width: 6, height: 6, borderRadius: 3 },
  rentalHoursStatusDotOpen: { backgroundColor: '#157347' },
  rentalHoursStatusDotClosed: { backgroundColor: '#B42318' },
  rentalHoursStatusText: { fontSize: 10, fontWeight: '800' },
  rentalHoursStatusTextOpen: { color: '#157347' },
  rentalHoursStatusTextClosed: { color: '#B42318' },
  rentalHoursList: { borderRadius: 16, borderWidth: 1, borderColor: C.separator, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  rentalHoursRow: { position: 'relative', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  rentalHoursRowToday: { backgroundColor: '#F8F1FD' },
  rentalHoursRowLast: { borderBottomWidth: 0 },
  rentalHoursTodayBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: C.primary },
  rentalHoursDayWrap: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  rentalHoursDay: { color: C.textPrimary, fontSize: 13, fontWeight: '700' },
  rentalHoursDayToday: { color: C.primaryDark, fontWeight: '800' },
  rentalHoursDayClosed: { color: C.textTertiary, fontWeight: '600' },
  rentalHoursTodayBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: C.primary },
  rentalHoursTodayText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  rentalHoursValueWrap: { alignItems: 'flex-end' },
  rentalHoursValue: { color: C.textPrimary, fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  rentalHoursValueToday: { color: C.primaryDark },
  rentalHoursBreak: { color: C.textTertiary, fontSize: 10.5, fontWeight: '600', marginTop: 2 },
  rentalHoursClosedPill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, backgroundColor: '#F4F2F7' },
  rentalHoursClosedText: { color: C.textTertiary, fontSize: 11, fontWeight: '700' },
  rentalHoursClosed: { color: C.textTertiary, fontWeight: '600' },
  rentalHoursWarningBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: '#F0D9B5', backgroundColor: '#FCF4E7' },
  rentalHoursWarningCopy: { flex: 1, gap: 2 },
  rentalHoursWarningText: { color: '#8A5A12', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  rentalBookingDays: { color: C.textSecondary, fontSize: 11, fontWeight: '700' },
  rentalDurationRow: { alignItems: 'flex-start', paddingHorizontal: 16, paddingBottom: 12 },
  rentalQuickDuration: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  rentalQuickChip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: C.border, backgroundColor: '#FFFFFF' },
  rentalQuickChipActive: { borderColor: C.primary, backgroundColor: C.primaryLight },
  rentalQuickChipText: { color: C.textSecondary, fontSize: 11, fontWeight: '700' },
  rentalQuickChipTextActive: { color: C.primaryDark },
  rentalDurationLabel: { color: C.primaryDark, backgroundColor: C.primaryLight, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, fontSize: 11, fontWeight: '800', overflow: 'hidden' },
  paymentBody: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, gap: 12 },
  paymentHintRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  paymentHintIcon: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primaryLight },
  paymentHint: { flex: 1, color: C.textSecondary, fontSize: 12.5, lineHeight: 18 },
  paymentNotice: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: C.separator, backgroundColor: '#F7F6FA' },
  paymentNoticeText: { color: C.textSecondary, fontSize: 12, lineHeight: 17 },
  rentalPriceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 14, borderWidth: 1, borderColor: C.primaryMid, backgroundColor: '#FAF6FE' },
  rentalPriceLabel: { flexShrink: 1, color: C.textPrimary, fontSize: 14, fontWeight: '700' },
  rentalPriceCountPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: C.primaryLight },
  rentalPriceCount: { color: C.primaryDark, fontSize: 12, fontWeight: '800' },
  paymentMethodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  paymentMethodChip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 42, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: '#FFFFFF' },
  paymentMethodChipActive: { borderColor: C.primary, backgroundColor: C.primaryLight },
  paymentMethodCheck: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primary },
  paymentMethodText: { color: C.textSecondary, fontSize: 13, fontWeight: '700' },
  paymentMethodTextActive: { color: C.primaryDark },
  paymentTotalRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, paddingTop: 13, paddingHorizontal: 16, paddingBottom: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator, backgroundColor: '#FCFAFE' },
  paymentTotalLabel: { color: C.textSecondary, fontSize: 13, fontWeight: '700', marginBottom: 3 },
  paymentTotalAmount: { flexShrink: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  paymentTotalValue: { flexShrink: 1, color: C.textPrimary, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  paymentTotalCurrency: { color: C.textSecondary, fontSize: 11, fontWeight: '800', letterSpacing: 0.5, marginBottom: 4 },

  heroCard: {
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 20,
    backgroundColor: C.primary,
    overflow: 'hidden',
    shadowColor: '#4A106F',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 10,
  },
  heroGlowA: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    top: -90,
    right: -55,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  heroGlowB: {
    position: 'absolute',
    width: 130,
    height: 130,
    borderRadius: 65,
    bottom: -70,
    left: -35,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  heroKickerChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: T.radius.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginBottom: 12,
  },
  heroKicker: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 26,
    lineHeight: 31,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  heroSub: {
    marginTop: 6,
    color: 'rgba(255,255,255,0.88)',
    fontSize: 13,
    lineHeight: 19,
  },
  heroMetaWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
  },
  heroMetaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: T.radius.pill,
    backgroundColor: 'rgba(255,255,255,0.20)',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  heroMetaText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },

  // Sections
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 24,
    marginBottom: 10,
    marginHorizontal: 20,
  },
  sectionLabelBar: {
    width: 3,
    height: 12,
    borderRadius: 2,
    backgroundColor: C.primary,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: C.label,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },

  // Card
  card: {
    backgroundColor: C.card,
    borderRadius: 20,
    marginHorizontal: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.border,
    shadowColor: '#2A0B3E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 1,
  },

  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: C.separator,
    marginLeft: 66,
  },

  // Row
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  rowBody: { flex: 1 },
  rowLabel: { fontSize: 15, fontWeight: '600', color: C.textPrimary },
  rowSublabel: { fontSize: 12.5, color: C.textSecondary, marginTop: 2 },
  checkMark: { fontSize: 17, color: C.primary, fontWeight: '800' },
  checkBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.primary,
  },
  chevron: { fontSize: 20, color: C.textTertiary, lineHeight: 22 },

  // Avatar
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarSelected: { backgroundColor: C.primaryLight },
  avatarText: { fontSize: 14, fontWeight: '800', color: C.primaryDark },
  avatarTextSelected: { color: C.primaryDark },

  // Type cards
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: 16,
    gap: 10,
  },
  typeCard: {
    width: '48%',
    backgroundColor: C.card,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
    shadowColor: '#2A0B3E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  typeCardSelected: {
    borderWidth: 1.5,
    borderColor: C.primary,
    backgroundColor: C.primaryLight,
    shadowColor: C.primary,
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 3,
  },
  typeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  typeIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.primaryLight,
  },
  typeIconWrapSelected: { backgroundColor: C.primary },
  typeCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: C.primaryMid,
  },
  typeIcon: { fontSize: 22, marginBottom: 6 },
  typeLabel: { fontSize: 14.5, fontWeight: '700', color: C.textPrimary },
  typeLabelSelected: { color: C.primaryDark },
  typeSublabel: { fontSize: 11.5, color: C.textSecondary, marginTop: 3 },

  // Chips (duration)
  chipScroll: { marginTop: 4 },
  chipScrollContent: { paddingHorizontal: 16, paddingBottom: 14, gap: 8 },
  chip: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: T.radius.pill,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
  },
  chipSelected: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 13.5, fontWeight: '600', color: C.textSecondary },
  chipTextSelected: { color: '#FFFFFF', fontWeight: '800' },

  // Fields
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  fieldBody: { flex: 1, justifyContent: 'center' },
  fieldCaption: { fontSize: 10, fontWeight: '800', color: C.label, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 3 },
  fieldIconWrap: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primaryLight },
  fieldIconGlyph: { fontSize: 17 },
  fieldIcon: { fontSize: 20, width: 26, textAlign: 'center' },
  fieldInput: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '500',
    color: C.textPrimary,
    paddingVertical: 0,
  },
  fieldInputInvalid: { color: C.danger },
  fieldInputMultiline: {
    minHeight: 100,
    textAlignVertical: 'top',
    paddingTop: 2,
    fontSize: 15,
    lineHeight: 21,
  },
  fieldRowMultiline: {
    alignItems: 'flex-start',
  },
  pickerRow: {
    position: 'relative',
  },
  overlayTouch: {
    ...StyleSheet.absoluteFillObject,
  },

  // Priority
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  priorityChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
  },
  priorityText: { fontSize: 13, fontWeight: '700' },

  // Hint
  hint: {
    fontSize: 12,
    color: C.textSecondary,
    textAlign: 'center',
    marginTop: 18,
    marginHorizontal: 24,
    lineHeight: 18,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.border,
  },
  footerDeposit: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    marginBottom: 10,
    borderWidth: 1,
  },
  footerDepositPayable: {
    backgroundColor: C.primaryLight,
    borderColor: C.primaryMid,
  },
  footerDepositInfo: {
    backgroundColor: '#FCF4E7',
    borderColor: '#F0D9B5',
  },
  footerDepositText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: C.textSecondary,
  },
  footerDepositTextPayable: {
    color: C.primaryDark,
    fontWeight: '700',
  },
  footerSubmit: {
    marginTop: 0,
    marginHorizontal: 0,
    minHeight: 56,
    borderRadius: 18,
  },
  submitBtn: {
    marginTop: 18,
    marginHorizontal: 16,
    backgroundColor: C.primary,
    borderRadius: 18,
    minHeight: 56,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 6,
  },
  submitBtnDisabled: {
    opacity: 0.42,
    shadowOpacity: 0,
    elevation: 0,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  submitBtnRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 18 },
  submitBtnTotal: { color: 'rgba(255,255,255,0.92)', fontSize: 15, fontWeight: '800' },

  // Créneaux disponibles
  slotLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 20 },
  slotLoadingText: { fontSize: 13, fontWeight: '600', color: C.textSecondary },
  slotStateBox: { paddingHorizontal: 16, paddingVertical: 18, gap: 12 },
  slotErrorText: { fontSize: 13, color: C.danger, paddingHorizontal: 16, paddingVertical: 6, lineHeight: 19 },
  slotRetryBtn: { alignSelf: 'flex-start', paddingHorizontal: 16, paddingVertical: 9, borderRadius: T.radius.pill, backgroundColor: C.primaryLight },
  slotRetryText: { fontSize: 13, fontWeight: '800', color: C.primaryDark },
  slotHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 },
  slotHeaderIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primaryLight },
  slotHintText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: C.textSecondary },
  slotDurationPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: T.radius.pill, backgroundColor: C.primaryLight },
  slotDurationPillText: { fontSize: 11, fontWeight: '800', color: C.primaryDark },
  slotDaysRow: { paddingHorizontal: 16, paddingBottom: 14, gap: 8 },
  slotDayChip: { width: 60, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: C.border, backgroundColor: C.bg, alignItems: 'center' },
  slotDayChipSelected: {
    backgroundColor: C.primary,
    borderColor: C.primary,
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 4,
  },
  slotDayChipMuted: { opacity: 0.38 },
  slotDayWeekday: { fontSize: 11, fontWeight: '700', color: C.textSecondary, textTransform: 'capitalize' },
  slotDayNumber: { fontSize: 19, fontWeight: '800', color: C.textPrimary, marginVertical: 1 },
  slotDayMonth: { fontSize: 10, fontWeight: '700', color: C.textTertiary, textTransform: 'capitalize' },
  slotDayTextSelected: { color: '#FFFFFF' },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 14 },
  slotChip: { width: '31.5%', paddingHorizontal: 4, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  slotChipUnavailable: { backgroundColor: C.surfaceRaised, opacity: 0.5, borderColor: 'transparent' },
  slotChipSelected: { backgroundColor: C.primary, borderColor: C.primary },
  slotChipText: { fontSize: 14, fontWeight: '800', color: C.textPrimary },
  slotChipTextUnavailable: { color: C.textTertiary, textDecorationLine: 'line-through' },
  slotChipTextSelected: { color: '#FFFFFF' },
  slotEmptyText: { fontSize: 13, color: C.textSecondary, paddingHorizontal: 16, paddingBottom: 14 },
  slotWaitlistBtn: { marginHorizontal: 16, marginBottom: 14, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: C.primaryMid, backgroundColor: C.primaryLight, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  slotWaitlistText: { fontSize: 13, fontWeight: '800', color: C.primaryDark },
  slotWaitlistDone: { fontSize: 13, fontWeight: '600', color: C.success, paddingHorizontal: 16, paddingBottom: 14, lineHeight: 19 },
  slotChosenBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginHorizontal: 16, marginBottom: 14, padding: 14, borderRadius: 16, backgroundColor: '#F2FAF6', borderWidth: 1, borderColor: '#CBEAD8' },
  slotChosenIcon: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: C.success, marginTop: 1 },
  slotChosenLabel: { fontSize: 10, fontWeight: '800', color: C.success, textTransform: 'uppercase', letterSpacing: 0.8 },
  slotChosenValue: { fontSize: 15, fontWeight: '800', color: C.textPrimary, marginTop: 3 },
  slotHoldRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 },
  slotHoldText: { fontSize: 12, fontWeight: '500', color: C.textSecondary },

  // Acompte
  depositBox: { marginHorizontal: 16, marginBottom: 14, padding: 14, borderRadius: 16, backgroundColor: C.primaryLight, borderWidth: 1, borderColor: C.primaryMid, gap: 7 },
  depositRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  depositLabel: { fontSize: 13, color: C.textSecondary, flex: 1 },
  depositValue: { fontSize: 15, fontWeight: '800', color: C.primaryDark },
  depositRest: { fontSize: 14, fontWeight: '700', color: C.textPrimary },
  depositPolicy: { fontSize: 11, color: C.textSecondary, lineHeight: 16, marginTop: 2 },
});