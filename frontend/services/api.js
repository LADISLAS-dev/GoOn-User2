import axios from 'axios';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { auth } from './firebase';
import { API_URL } from '../env';
import { isCompanyPubliclyVisible } from '../utils/companyVisibility';
import { geocodeNativeDiscoveryAddress } from '../utils/discoveryLocation';
import AsyncStorage from '@react-native-async-storage/async-storage';
import secureStorage from './secureStorage';
import { createOfflineCacheAdapter } from './offlineApiCache';
export { subscribeOfflineApiCache } from './offlineApiCache';

const DEBUG_API_LOGS = typeof __DEV__ !== 'undefined' && __DEV__ && Boolean(Constants.expoConfig?.extra?.debugApiLogs);

const resolveExpoHost = () => {
  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.manifest2?.extra?.expoClient?.hostUri ||
    Constants.manifest?.debuggerHost ||
    '';

  if (!hostUri) return null;
  return hostUri.split(':')[0];
};

// 🔥 BASE URL UNIQUE
const API = (() => {
  const url = (API_URL || 'https://goon-user.onrender.com').replace(/\/$/, '');
  if (DEBUG_API_LOGS) console.log('API endpoint:', url);
  return url;
})();

// AXIOS INSTANCE
const api = axios.create({
  baseURL: API,
  timeout: 60000,
});

api.defaults.adapter = createOfflineCacheAdapter({
  adapter: axios.getAdapter(api.defaults.adapter),
  storage: secureStorage,
  getScope: (config) => {
    if (auth.currentUser?.uid) return `${API}:${auth.currentUser.uid}`;
    if (config.headers?.Authorization) return null;
    return `${API}:guest`;
  },
  getUri: (config) => api.getUri(config),
});

export const revalidateOfflineApiCache = () => api.defaults.adapter.revalidate((config) => {
  const headers = new axios.AxiosHeaders(config.headers);
  headers.delete('Authorization');
  return api({ ...config, headers });
});

export const clearPrivateOfflineCache = async () => {
  await api.defaults.adapter.clear();
  await secureStorage.clearPrivateData();
};

export const uploadMediaAssetIfEnabled = async ({ asset, purpose, companyId }) => {
  const uri = String(asset?.uri || '');
  if (!uri && !asset?.file) throw new Error('Media file is required.');

  let pipelineConfig;
  try {
    pipelineConfig = (await api.get('/media/config')).data?.data;
  } catch (error) {
    if (error?.response?.status === 404) return null;
    throw error;
  }
  if (pipelineConfig?.s3UploadEnabled !== true) return null;

  const originalName = String(asset?.fileName || asset?.name || asset?.file?.name || uri.split('/').pop() || 'upload');
  const mimeType = String(asset?.mimeType || asset?.file?.type || 'image/jpeg').toLowerCase();
  const sizeBytes = Number(asset?.fileSize || asset?.size || asset?.file?.size || 0);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) throw new Error('Media file size is unavailable. Please select the file again.');

  const intentResponse = await api.post('/media/upload-intents', {
    purpose,
    companyId,
    originalName,
    mimeType,
    sizeBytes,
  });
  const intent = intentResponse.data?.data;
  if (!intent?.assetId || !intent?.uploadUrl || !intent?.fields) throw new Error('Secure media upload could not be prepared.');

  const formData = new FormData();
  Object.entries(intent.fields).forEach(([key, value]) => formData.append(key, String(value)));
  if (Platform.OS === 'web') {
    const file = asset.file || await (await fetch(uri)).blob();
    formData.append('file', file, originalName);
  } else {
    formData.append('file', { uri, name: originalName, type: mimeType });
  }

  const uploadResponse = await fetch(intent.uploadUrl, { method: 'POST', body: formData });
  if (!uploadResponse.ok) throw new Error('Secure media upload failed. Please retry.');
  await api.post(`/media/${encodeURIComponent(intent.assetId)}/complete`);

  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const statusResponse = await api.get(`/media/${encodeURIComponent(intent.assetId)}`);
    const media = statusResponse.data?.data;
    if (media?.status === 'FAILED') throw new Error('Media could not be scanned or processed.');
    if (media?.status === 'READY') {
      const deliveryResponse = await api.get(`/media/${encodeURIComponent(intent.assetId)}/delivery`);
      const delivery = deliveryResponse.data?.data;
      if (!delivery?.url) throw new Error('Processed media URL is unavailable.');
      return { mediaAssetId: intent.assetId, url: delivery.url };
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error('Media is still processing. Please retry in a moment.');
};

let lastNetworkErrorLogAt = 0;
let activeAppLanguage = '';

export const setActiveAppLanguage = (language) => {
  const normalized = String(language || '').trim().toLowerCase();
  activeAppLanguage = /^[a-z]{2,3}$/.test(normalized) ? normalized : '';
};

function detectDeviceCountry() {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale || '';
    const parts = String(locale).split(/[-_]/);
    for (let index = 1; index < parts.length; index += 1) {
      if (/^[A-Za-z]{2}$/.test(parts[index])) return parts[index].toUpperCase();
    }
  } catch (_) {
    // Ignore unavailable Intl locale data.
  }
  return '';
}

function detectDeviceTimezone() {
  try {
    return String(Intl.DateTimeFormat().resolvedOptions().timeZone || '').slice(0, 64);
  } catch (_) {
    return '';
  }
}

const DEVICE_COUNTRY_CODE = detectDeviceCountry();
const DEVICE_TIMEZONE = detectDeviceTimezone();
let deviceIdPromise = null;
function detectDeviceId() {
  if (!deviceIdPromise) {
    deviceIdPromise = (async () => {
      try {
        let id = await AsyncStorage.getItem('goon_device_id');
        if (!id) {
          id = `goon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
          await AsyncStorage.setItem('goon_device_id', id);
        }
        return id;
      } catch (_) {
        return '';
      }
    })();
  }
  return deviceIdPromise;
}

// LOG REQUEST
api.interceptors.request.use(async (req) => {
  if (!req.headers) {
    req.headers = {};
  }

  if (activeAppLanguage) {
    req.headers['X-App-Language'] = activeAppLanguage;
  }

  if (DEVICE_COUNTRY_CODE) {
    req.headers['X-Country-Code'] = DEVICE_COUNTRY_CODE;
  }

  if (DEVICE_TIMEZONE) {
    req.headers['X-Timezone'] = DEVICE_TIMEZONE;
  }

  try {
    const deviceId = await detectDeviceId();
    if (deviceId) req.headers['X-Device-Id'] = deviceId;
  } catch (_) {
    // Device identification is optional for referral anti-fraud.
  }

  if (!req.headers.Authorization && auth.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        req.headers.Authorization = `Bearer ${token}`;
      }
    } catch (err) {
      if (DEBUG_API_LOGS) console.warn('Unable to attach auth token:', err.message);
    }
  }

  if (DEBUG_API_LOGS) console.log('REQUEST:', req.method?.toUpperCase(), req.url);
  return req;
});

// LOG RESPONSE
api.interceptors.response.use(
  res => {
    if (DEBUG_API_LOGS) console.log('RESPONSE:', res.config.url, res.status);
    return res;
  },
  async error => {
    const status = error?.response?.status;
    const originalRequest = error?.config || {};
    const isNetworkError = !error.response;
    const errorMsg = error?.message || 'Unknown error';

    if (DEBUG_API_LOGS) console.log('API ERROR:', isNetworkError ? 'Network Error' : `HTTP ${status}`, errorMsg, originalRequest?.url);
    
    if ((status === 401 || status === 403) && auth.currentUser && !originalRequest._retryAuth) {
      originalRequest._retryAuth = true;

      try {
        const freshToken = await auth.currentUser.getIdToken(true);
        if (freshToken) {
          originalRequest.headers = originalRequest.headers || {};
          originalRequest.headers.Authorization = `Bearer ${freshToken}`;
          if (DEBUG_API_LOGS) console.log('Retrying request with fresh token');
          return api(originalRequest);
        }
      } catch (refreshError) {
        if (DEBUG_API_LOGS) console.log('TOKEN REFRESH ERROR:', refreshError?.message || refreshError);
      }
    }

    return Promise.reject(error);
  }
);

//////////////////////////////
// USERS
//////////////////////////////

export const startPhoneAuth = async (phoneNumber) => {
  const response = await api.post('/auth/phone/start', { phoneNumber });
  return response.data;
};

export const verifyPhoneAuth = async (phoneNumber, code) => {
  const response = await api.post('/auth/phone/verify', { phoneNumber, code });
  return response.data;
};

export const createUserProfile = async (data) => {
  const res = await api.post(
    '/users',
    data,
    data instanceof FormData ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined,
  );
  return res.data;
};

export const updateMyProfile = async (data) => {
  const config = data instanceof FormData
    ? { headers: { 'Content-Type': 'multipart/form-data' } }
    : undefined;

  try {
    const res = await api.patch('/users/profile', data, config);
    return res.data;
  } catch (error) {
    // Use the legacy route only when PATCH is unsupported and the full profile identity is available.
    const status = error?.response?.status;
    const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
    const hasBootstrapIdentity = isFormData
      ? ['firebaseUid', 'name', 'email'].every((field) => String(data.get(field) || '').trim())
      : ['firebaseUid', 'name', 'email'].every((field) => String(data?.[field] || '').trim());

    if ([404, 405].includes(status) && hasBootstrapIdentity) {
      const fallback = await api.post('/users', data, config);
      return fallback.data;
    }
    throw error;
  }
};

export const getMyPaymentMethods = async () => {
  const res = await api.get('/payment-methods');
  return res.data?.data || [];
};

export const createMyCardSetupLink = async (consent) => {
  const res = await api.post('/payment-methods/stripe/setup', consent);
  return res.data?.data;
};

export const setMyDefaultPaymentMethod = async (paymentMethodId) => {
  const res = await api.patch(`/payment-methods/stripe/${encodeURIComponent(paymentMethodId)}/default`);
  return res.data;
};

export const removeMyPaymentMethod = async (paymentMethodId) => {
  const res = await api.delete(`/payment-methods/stripe/${encodeURIComponent(paymentMethodId)}`);
  return res.data;
};

export const getAllUsers = async () => {
  const res = await api.get('/users');
  return res.data;
};

export const getUserByFirebaseUid = async (uid) => {
  const res = await api.get(`/users/firebase/${uid}`);
  return res.data;
};

export const deleteMyAccount = async () => {
  const res = await api.delete('/users/me');
  return res.data;
};

//////////////////////////////
// NOTIFICATIONS
//////////////////////////////

export const sendNotification = async (data) => {
  const res = await api.post('/notifications', data);
  return res.data;
};

export const getNotifications = async (userId, params = {}) => {
  const res = await api.get(`/notifications/${userId}`, { params });
  return res.data;
};

export const getNotificationById = async (notificationId) => {
  const res = await api.get(`/notifications/details/${encodeURIComponent(notificationId)}`);
  return res.data;
};

export const markNotificationAsRead = async (notificationId) => {
  const res = await api.patch(`/notifications/${notificationId}/read`);
  return res.data;
};

export const markAllNotificationsAsRead = async () => {
  const res = await api.patch('/notifications/read-all');
  return res.data;
};

export const recordNotificationInteraction = async (notificationId, eventType, options = {}) => {
  const res = await api.post(`/notifications/${encodeURIComponent(notificationId)}/interactions`, {
    eventType,
    ...options,
  });
  return res.data;
};

export const getBusinessNotificationAnalytics = async (companyId, days = 30) => {
  const res = await api.get(`/notifications/analytics/companies/${encodeURIComponent(companyId)}`, { params: { days } });
  return res.data?.data || null;
};

export const deleteNotificationApi = async (notificationId) => {
  const res = await api.delete(`/notifications/${notificationId}`);
  return res.data;
};

//////////////////////////////
// APPOINTMENTS
//////////////////////////////

export const createAppointment = async (data) => {
  const res = await api.post('/appointments', data);
  return res.data;
};

export const getPublicAppointmentPaymentOptions = async (companyId) => {
  const res = await api.get(`/appointments/public/company/${companyId}/payment-options`);
  return res.data?.paymentOptions || { stripe: false, paypal: false };
};

export const getAppointmentById = async (id) => {
  const res = await api.get(`/appointments/${id}`);
  return res.data;
};

export const updateAppointmentStatus = async (id, status, extra = {}) => {
  const res = await api.patch(`/appointments/${id}`, { status, ...extra });
  return res.data;
};

export const getAppointmentAppreciations = async (id) => {
  const res = await api.get(`/appointments/${id}/appreciations`);
  return res.data;
};

export const submitAppointmentAppreciation = async (id, payload) => {
  const res = await api.post(`/appointments/${id}/appreciations`, payload);
  return res.data;
};

export const respondToAppointmentReview = async (appointmentId, appreciationId, businessResponse) => {
  const res = await api.patch(`/appointments/${encodeURIComponent(appointmentId)}/appreciations/${encodeURIComponent(appreciationId)}/business-response`, { businessResponse });
  return res.data?.data || null;
};

export const getAppointmentsByCompany = async (companyId) => {
  const res = await api.get(`/appointments/company/${companyId}`);
  return res.data;
};

export const getCompanyBookingAvailability = async (companyId, params = {}) => {
  const res = await api.get(`/appointments/public/company/${encodeURIComponent(companyId)}/availability`, { params });
  return res.data?.availability || null;
};

export const holdAppointmentSlot = async (companyId, startAt) => {
  const res = await api.post('/appointments/holds', { companyId, startAt });
  return res.data?.hold || null;
};

export const releaseAppointmentHold = async (holdId) => {
  if (!holdId) return;
  await api.delete(`/appointments/holds/${encodeURIComponent(holdId)}`).catch(() => null);
};

export const joinAppointmentWaitlist = async (companyId, day = '') => {
  const res = await api.post('/appointments/waitlist', { companyId, day });
  return res.data;
};

export const rescheduleAppointment = async (id, date) => {
  const res = await api.patch(`/appointments/${encodeURIComponent(id)}/reschedule`, { date });
  return res.data;
};

export const getCompanyAppointmentStats = async (companyId) => {
  const res = await api.get(`/appointments/company/${encodeURIComponent(companyId)}/stats`);
  return res.data?.stats || null;
};

export const getMyAgenda = async () => {
  const res = await api.get('/appointments/mine/agenda');
  return res.data?.data || { appointments: [], personal: [] };
};

export const createPersonalAppointment = async (payload) => {
  const res = await api.post('/appointments/personal', payload);
  return res.data?.data || null;
};

export const updatePersonalAppointment = async (id, payload) => {
  const res = await api.patch(`/appointments/personal/${encodeURIComponent(id)}`, payload);
  return res.data?.data || null;
};

export const deletePersonalAppointment = async (id) => {
  const res = await api.delete(`/appointments/personal/${encodeURIComponent(id)}`);
  return res.data;
};

export const getCompanyBookingSettings = async (companyId) => {
  const res = await api.get(`/companies/${encodeURIComponent(companyId)}/booking-settings`);
  return {
    bookingSettings: res.data?.bookingSettings || null,
    services: Array.isArray(res.data?.services) ? res.data.services : [],
  };
};

export const updateCompanyBookingSettings = async (companyId, bookingSettings, servicePrices = null) => {
  const body = Array.isArray(servicePrices)
    ? { bookingSettings, servicePrices }
    : bookingSettings;
  const res = await api.patch(`/companies/${encodeURIComponent(companyId)}/booking-settings`, body);
  return {
    bookingSettings: res.data?.bookingSettings || null,
    services: Array.isArray(res.data?.services) ? res.data.services : [],
  };
};

export const updatePushToken = async (userId, token, pushContext = null) => {
  if (!token) {
    return { skipped: true };
  }

  const payload = {
    expoPushToken: token,
    ...(pushContext ? { pushContext } : {}),
  };

  if (!userId) {
    const fallbackRes = await api.patch('/users/push-token', payload);
    return fallbackRes.data;
  }

  const res = await api.patch(`/users/${userId}/push-token`, payload);
  return res.data;
};

export const removePushToken = async (userId, token) => {
  if (!userId || !token) return { skipped: true };
  try {
    const res = await api.delete(`/users/${userId}/push-token`, { data: { expoPushToken: token } });
    return res.data;
  } catch (e) {
    console.warn('removePushToken failed:', e?.message || e);
    return { skipped: true };
  }
};

export const getPushTokenDiagnostic = async () => {
  const res = await api.get('/users/diagnostic/tokens');
  return res.data;
};

export const sendDiagnosticTestPush = async () => {
  const res = await api.post('/users/diagnostic/test-push');
  return res.data;
};

export const getNotificationPreferencesApi = async () => {
  const res = await api.get('/users/notification-preferences');
  return res.data?.preferences || null;
};

export const updateNotificationPreferencesApi = async (preferences) => {
  const res = await api.patch('/users/notification-preferences', { preferences });
  return res.data?.preferences || null;
};

// ======================
// COMPANIES
// ======================

export const createCompany = async (data) => {
  try {
    if (DEBUG_API_LOGS) console.log('createCompany called with:', typeof data);
    
    // Si c'est déjà un FormData, on l'utilise directement
    if (data instanceof FormData) {
      if (DEBUG_API_LOGS) console.log('Data is FormData, sending directly');
      const response = await api.post('/companies', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data.data;
    }
    
    // Sinon, on convertit en FormData
    if (DEBUG_API_LOGS) console.log('Converting data to FormData...');
    const formData = new FormData();
    Object.keys(data).forEach(key => {
      const value = data[key];
      if (value === undefined || value === null || value === '') return;

      if (
        typeof File !== 'undefined' && value instanceof File ||
        typeof Blob !== 'undefined' && value instanceof Blob
      ) {
        formData.append(key, value);
      } else {
        formData.append(key, String(value));
      }
    });
    
    const response = await api.post('/companies', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data.data;
  } catch (error) {
    if (DEBUG_API_LOGS) console.error('Create company error:', error.message);
    throw error;
  }
};

export const generateBusinessDraft = async ({ brief, language }) => {
  const res = await api.post('/ai/business-draft', { brief, language });
  return res.data?.data;
};

export const getBusinessInsights = async (companyId, language = 'fr') => {
  const res = await api.get(`/ai/companies/${encodeURIComponent(companyId)}/insights`, { params: { language } });
  return res.data?.data || null;
};

export const getAIActionProposals = async (companyId) => {
  const res = await api.get(`/ai/companies/${encodeURIComponent(companyId)}/action-proposals`);
  return Array.isArray(res.data?.data?.proposals) ? res.data.data.proposals : [];
};

export const createAIActionProposal = async (companyId, payload) => {
  const res = await api.post(`/ai/companies/${encodeURIComponent(companyId)}/action-proposals`, { payload });
  return res.data?.data?.proposal || null;
};

export const approveAIActionProposal = async (companyId, proposalId, payloadHash) => {
  const res = await api.post(`/ai/companies/${encodeURIComponent(companyId)}/action-proposals/${encodeURIComponent(proposalId)}/approve`, { payloadHash });
  return res.data?.data || null;
};

export const rejectAIActionProposal = async (companyId, proposalId, payloadHash) => {
  const res = await api.post(`/ai/companies/${encodeURIComponent(companyId)}/action-proposals/${encodeURIComponent(proposalId)}/reject`, { payloadHash });
  return res.data?.data || null;
};

export const askBusinessAssistant = async ({ companyId, message, conversationId, messages, language }) => {
  const res = await api.post(`/ai/companies/${encodeURIComponent(companyId)}/chat`, {
    ...(message !== undefined ? { message } : { messages }),
    ...(conversationId ? { conversationId } : {}),
    language,
  });
  return res.data?.data || { answer: '', conversationId: null };
};

export const getBusinessAssistantConversations = async (companyId) => {
  const res = await api.get(`/ai/companies/${encodeURIComponent(companyId)}/conversations`);
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getBusinessAssistantConversation = async (companyId, conversationId) => {
  const res = await api.get(`/ai/companies/${encodeURIComponent(companyId)}/conversations/${encodeURIComponent(conversationId)}`);
  return res.data?.data || null;
};

export const deleteBusinessAssistantConversation = async (companyId, conversationId) => {
  const res = await api.delete(`/ai/companies/${encodeURIComponent(companyId)}/conversations/${encodeURIComponent(conversationId)}`);
  return Boolean(res.data?.success);
};

export const askPublicCompanyAssistant = async ({ companyId, messages, language }) => {
  const res = await api.post(`/ai/public/companies/${encodeURIComponent(companyId)}/chat`, { messages, language });
  return String(res.data?.data?.answer || '');
};

export const askPublicBookingAssistant = async ({ companyId, messages, language }) => {
  const res = await api.post(`/ai/public/companies/${encodeURIComponent(companyId)}/booking-assistant`, { messages, language });
  const data = res.data?.data || {};
  return {
    answer: String(data.answer || ''),
    suggestedSlots: Array.isArray(data.suggestedSlots) ? data.suggestedSlots : [],
  };
};

export const generateAiReviewReply = async (companyId, { reviewId, language = 'fr', instruction = '' } = {}) => {
  const res = await api.post(`/ai/companies/${encodeURIComponent(companyId)}/reviews/reply`, {
    reviewId,
    language,
    ...(instruction ? { instruction } : {}),
  });
  return String(res.data?.data?.reply || '');
};

export const getAiRequestsSummary = async (companyId, language = 'fr') => {
  const res = await api.get(`/ai/companies/${encodeURIComponent(companyId)}/requests/summary`, { params: { language } });
  const data = res.data?.data || {};
  return {
    generatedAt: data.generatedAt || null,
    totalAppointments: Number(data.totalAppointments) || 0,
    totalOrders: Number(data.totalOrders) || 0,
    items: Array.isArray(data.items) ? data.items : [],
  };
};

export const getAiBusinessSuggestions = async (companyId, language = 'fr') => {
  const res = await api.post(`/ai/companies/${encodeURIComponent(companyId)}/suggestions`, { language });
  const data = res.data?.data || {};
  return {
    services: Array.isArray(data.services) ? data.services : [],
    hours: Array.isArray(data.hours) ? data.hours : [],
    tips: Array.isArray(data.tips) ? data.tips : [],
  };
};

export const translateAiTexts = async ({ texts, targetLanguage, language = 'fr' }) => {
  const res = await api.post('/ai/translate', { texts, targetLanguage, language });
  return Array.isArray(res.data?.data?.translations) ? res.data.data.translations : [];
};

export const getWeeklyCampaignPlan = async (companyId, language = 'fr') => {
  const res = await api.post(`/ai/companies/${encodeURIComponent(companyId)}/marketing/weekly-plan`, { language });
  return Array.isArray(res.data?.data?.ideas) ? res.data.data.ideas : [];
};

export const semanticSearchBusinesses = async ({ query, limit = 8, language = 'fr' } = {}) => {
  const res = await api.post('/ai/search/semantic', { query, limit, language });
  const data = res.data?.data || {};
  return {
    mode: data.mode === 'keyword' ? 'keyword' : 'semantic',
    data: Array.isArray(data.data) ? data.data : [],
  };
};

export const getCompaniesByCategory = async (categoryId) => {
  const res = await api.get(`/companies/category/${categoryId}`);
  const rows = Array.isArray(res.data) ? res.data : [];
  return rows.filter(isCompanyPubliclyVisible);
};

export const getAllCompanies = async () => {
  const res = await api.get('/companies', { params: { scope: 'all' } });
  const rows = Array.isArray(res.data?.data) ? res.data.data : [];
  return rows.filter(isCompanyPubliclyVisible);
};

export const getNearbyCompanies = async (coordinates) => {
  const res = await api.get('/companies/nearby', { params: coordinates });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const searchDiscoveryLocations = async (address) => {
  if (Platform.OS === 'ios') return geocodeNativeDiscoveryAddress(address);
  const res = await api.post('/companies/discovery-location', { address });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const discoverCompanies = async (params = {}) => {
  const res = await api.get('/companies/discover', { params });
  return {
    data: Array.isArray(res.data?.data) ? res.data.data : [],
    nextCursor: res.data?.nextCursor || null,
    hasMore: Boolean(res.data?.hasMore),
    locationRequired: Boolean(res.data?.locationRequired),
  };
};

export const getRecommendedBusinesses = async (limit = 10, coordinates = null) => {
  const res = await api.get('/recommendations/businesses', {
    params: { limit, ...(coordinates || {}) },
  });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const recordCategorySearch = async (categoryId) => {
  const res = await api.post('/recommendations/category-search', { categoryId: String(categoryId) });
  return res.data;
};

export const checkNearbyBusinessProximity = async (latitude, longitude, businessId) => {
  const res = await api.post('/recommendations/nearby-check', {
    latitude,
    longitude,
    ...(businessId ? { businessId: String(businessId) } : {}),
  });
  return res.data?.data || { notified: 0 };
};

export const getNearbyBusinessGeofenceRegions = async () => {
  const res = await api.get('/recommendations/nearby-regions');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getOwnedCompanies = async () => {
  const res = await api.get('/companies', { params: { scope: 'owned', compact: '1' } });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

const isValidCompanyId = (id) => {
  const value = String(id ?? '').trim();
  return !!value && value !== 'undefined' && value !== 'null';
};

// The companies admin screen saves a company with this name. It was missing here.
export const updateCompany = async (id, payload = {}) => {
  const res = await api.patch(`/companies/${encodeURIComponent(id)}`, payload);
  return res.data?.data || res.data;
};

export const getCompanyById = async (id) => {
  if (!isValidCompanyId(id)) {
    const error = new Error('Invalid companyId: request skipped');
    error.code = 'INVALID_COMPANY_ID';
    throw error;
  }
  const res = await api.get(`/companies/${id}`);
  return res.data;
};

export const getCompanyActivityFeed = async (id, params = {}) => {
  const res = await api.get(`/business-activity/companies/${encodeURIComponent(id)}`, { params });
  return res.data;
};

export const getPersonalizedBusinessFeed = async (limit = 20, coordinates = null) => {
  const res = await api.get('/business-activity/feed/personalized', { params: { limit, ...(coordinates || {}) } });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getCompanyBusinessTimeline = async (id, params = {}) => {
  const res = await api.get(`/business-activity/companies/${encodeURIComponent(id)}/timeline`, { params });
  return res.data;
};

export const getBusinessPublicEvents = async (companyId) => {
  const res = await api.get(`/business-events/public/company/${encodeURIComponent(companyId)}`);
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getBusinessPublicEventDetail = async (eventId) => {
  const res = await api.get(`/business-events/public/${encodeURIComponent(eventId)}`);
  return res.data?.data || null;
};

export const getManageBusinessEvents = async (companyId) => {
  const res = await api.get(`/business-events/company/${encodeURIComponent(companyId)}`);
  return res.data;
};

export const createBusinessPublicEvent = async (companyId, input) => {
  const res = await api.post(`/business-events/company/${encodeURIComponent(companyId)}`, input);
  return res.data || null;
};

export const cancelBusinessPublicEvent = async (eventId) => {
  const res = await api.patch(`/business-events/${encodeURIComponent(eventId)}/cancel`);
  return res.data?.data || null;
};

export const uploadBusinessEventImage = async (companyId, asset) => {
  const uri = String(asset?.uri || '');
  if (!uri) throw new Error('Image URI is required.');
  const s3Upload = await uploadMediaAssetIfEnabled({ asset, purpose: 'company_media', companyId });
  if (s3Upload?.url) return s3Upload.url;
  const formData = new FormData();
  formData.append('media', {
    uri,
    name: asset?.fileName || uri.split('/').pop() || 'business-event.jpg',
    type: asset?.mimeType || 'image/jpeg',
  });
  const res = await api.post(`/companies/${encodeURIComponent(companyId)}/upload-media`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  if (res.data?.resourceType !== 'image' || !res.data?.url) throw new Error('Upload did not return an image.');
  return res.data.url;
};

export const recordBusinessPublicEventView = async (eventId) => {
  const res = await api.post(`/business-events/${encodeURIComponent(eventId)}/view`);
  return res.data;
};

export const getMyBusinessEventAttendance = async (companyId) => {
  const res = await api.get(`/business-events/company/${encodeURIComponent(companyId)}/my-attendance`);
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const attendBusinessPublicEvent = async (eventId) => {
  const res = await api.put(`/business-events/${encodeURIComponent(eventId)}/attendance`);
  return res.data?.data || null;
};

export const cancelBusinessPublicEventAttendance = async (eventId) => {
  const res = await api.delete(`/business-events/${encodeURIComponent(eventId)}/attendance`);
  return res.data || null;
};

export const getBusinessEventAnalytics = async (id, days = 90) => {
  const res = await api.get(`/business-activity/companies/${encodeURIComponent(id)}/analytics/events`, { params: { days } });
  return res.data?.data || null;
};

export const getBusinessProductAnalytics = async (id, days = 90) => {
  const res = await api.get(`/business-activity/companies/${encodeURIComponent(id)}/analytics/products`, { params: { days } });
  return res.data?.data || null;
};

export const getBusinessServiceAnalytics = async (id, days = 90) => {
  const res = await api.get(`/business-activity/companies/${encodeURIComponent(id)}/analytics/services`, { params: { days } });
  return res.data?.data || null;
};

export const getCompanyFollowStatus = async (id) => {
  const res = await api.get(`/companies/${encodeURIComponent(id)}/follow-status`);
  return res.data;
};

export const setCompanyNotificationPreference = async (id, enabled) => {
  const res = await api.patch(`/companies/${encodeURIComponent(id)}/follow-notifications`, { enabled });
  return res.data;
};

export const recordCompanyVisit = async (id) => {
  const res = await api.post(`/companies/${encodeURIComponent(id)}/visit`);
  return res.data;
};

export const followCompany = async (id) => {
  const res = await api.put(`/companies/${encodeURIComponent(id)}/follow`);
  return res.data;
};

export const unfollowCompany = async (id) => {
  const res = await api.delete(`/companies/${encodeURIComponent(id)}/follow`);
  return res.data;
};

export const hideCompany = async (id) => {
  const res = await api.put(`/companies/${encodeURIComponent(id)}/hide`);
  return res.data;
};

export const unhideCompany = async (id) => {
  const res = await api.delete(`/companies/${encodeURIComponent(id)}/hide`);
  return res.data;
};

export const getCompanyAiContentDraft = async (id) => {
  const res = await api.get(`/companies/${id}/ai-content-draft`);
  return res.data?.data || null;
};

export const updateCompanyAiContentDraftReview = async (id, reviewed) => {
  const res = await api.patch(`/companies/${id}/ai-content-draft`, { reviewed });
  return res.data?.data;
};

export const getCompanyMarketingDrafts = async (id) => {
  const res = await api.get(`/ai/companies/${encodeURIComponent(id)}/marketing/drafts`);
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const createCompanyMarketingDraft = async (id, payload) => {
  const res = await api.post(`/ai/companies/${encodeURIComponent(id)}/marketing/drafts`, payload);
  return res.data?.data || null;
};

export const getBusinessTypes = async () => {
  const res = await api.get('/business-types');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};
export const getSuperAdminAccess = async () => {
  const res = await api.get('/admin/access');
  return Boolean(res.data?.isSuperAdmin);
};
export const getAdminCatalog = async () => {
  const res = await api.get('/admin/catalog');
  return res.data?.data || { businessTypes: [], businessModules: [] };
};

export const getAdminOverview = async () => {
  const res = await api.get('/admin/overview');
  return res.data?.data || { totals: {}, companiesByType: [], revenueByCurrency: [] };
};
export const getAdminStoreDownloads = async (params = {}) => {
  const res = await api.get('/admin/store-downloads', { params });
  return res.data?.data || null;
};
export const getAdminLiveUsers = async () => {
  const res = await api.get('/admin/live-users');
  return res.data?.data || null;
};
export const getAdminUsers = async (params = {}) => {
  const res = await api.get('/admin/users', { params });
  return res.data;
};
export const getAdminUser = async (userId) => {
  const res = await api.get(`/admin/users/${encodeURIComponent(userId)}`);
  return res.data?.data || null;
};
export const updateAdminUserAccess = async (userId, payload) => {
  const res = await api.patch(`/admin/users/${encodeURIComponent(userId)}/access`, payload);
  return res.data?.data || null;
};

export const getAdminBusinesses = async (params = {}) => {
  const res = await api.get('/admin/businesses', { params });
  return res.data;
};
export const createAdminBusinessType = async (payload) => {
  const res = await api.post('/admin/business-types', payload);
  return res.data?.data;
};
export const updateAdminBusinessType = async (key, payload) => {
  const res = await api.patch(`/admin/business-types/${encodeURIComponent(key)}`, payload);
  return res.data?.data;
};
export const updateAdminBusinessModule = async (key, active) => {
  const res = await api.patch(`/admin/business-modules/${encodeURIComponent(key)}`, { active });
  return res.data?.data;
};
export const getAdminAuditLogs = async (params = {}) => {
  const res = await api.get('/admin/audit-logs', { params });
  return res.data;
};
export const getAdminRestaurantPayments = async (params = {}) => {
  const res = await api.get('/admin/restaurant-payments', { params });
  return res.data;
};

export const getSupportTickets = async (params = {}) => {
  const res = await api.get('/support/tickets/mine', { params });
  return res.data;
};

export const createSupportTicket = async (payload) => {
  const res = await api.post('/support/tickets', payload);
  return res.data?.data;
};

export const getSupportTicket = async (ticketId) => {
  const res = await api.get(`/support/tickets/${encodeURIComponent(ticketId)}`);
  return res.data?.data;
};

export const replyToSupportTicket = async (ticketId, body) => {
  const res = await api.post(`/support/tickets/${encodeURIComponent(ticketId)}/messages`, { body });
  return res.data;
};

const uploadSupportAttachment = async (url, file) => {
  const formData = new FormData();
  const uploadFile = Platform.OS === 'web' && file?.file
    ? file.file
    : { uri: file?.uri, name: file?.name || 'attachment', type: file?.mimeType || file?.type || 'application/octet-stream' };
  formData.append('file', uploadFile);
  const res = await api.post(url, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  return res.data?.data;
};

export const uploadSupportTicketAttachment = async (ticketId, messageId, file) => (
  uploadSupportAttachment(
    `/support/tickets/${encodeURIComponent(ticketId)}/messages/${encodeURIComponent(messageId)}/attachments`,
    file,
  )
);

export const getSupportTicketAttachmentDownload = async (ticketId, messageId, attachmentId) => {
  const res = await api.get(`/support/tickets/${encodeURIComponent(ticketId)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/download`, {
    responseType: Platform.OS === 'web' ? 'blob' : 'arraybuffer',
  });
  return { data: res.data, contentType: res.headers?.['content-type'] || 'application/octet-stream' };
};

export const getAdminSupportSummary = async () => {
  const res = await api.get('/admin/support/summary');
  return res.data?.data;
};

export const getAdminSupportFilters = async () => {
  const res = await api.get('/admin/support/filters');
  return res.data?.data || { companies: [], agents: [] };
};

export const getAdminSupportTickets = async (params = {}) => {
  const res = await api.get('/admin/support/tickets', { params });
  return res.data;
};

export const getAdminSupportTicket = async (ticketId) => {
  const res = await api.get(`/admin/support/tickets/${encodeURIComponent(ticketId)}`);
  return res.data?.data;
};

export const updateAdminSupportTicket = async (ticketId, payload) => {
  const res = await api.patch(`/admin/support/tickets/${encodeURIComponent(ticketId)}`, payload);
  return res.data?.data;
};

export const replyToAdminSupportTicket = async (ticketId, body) => {
  const res = await api.post(`/admin/support/tickets/${encodeURIComponent(ticketId)}/messages`, { body });
  return res.data;
};

export const uploadAdminSupportAttachment = async (ticketId, messageId, file) => (
  uploadSupportAttachment(
    `/admin/support/tickets/${encodeURIComponent(ticketId)}/messages/${encodeURIComponent(messageId)}/attachments`,
    file,
  )
);

export const getAdminSupportAttachmentDownload = async (ticketId, messageId, attachmentId) => {
  const res = await api.get(`/admin/support/tickets/${encodeURIComponent(ticketId)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/download`);
  return res.data;
};

export const getProducts = async (companyId, params = {}) => {
  const res = await api.get(`/products/company/${companyId}`, { params });
  return res.data;
};

export const createProduct = async (companyId, payload) => {
  const res = await api.post(`/products/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const updateProduct = async (productId, payload) => {
  const res = await api.patch(`/products/${encodeURIComponent(productId)}`, payload);
  return res.data?.data;
};

export const archiveProduct = async (productId) => {
  const res = await api.delete(`/products/${encodeURIComponent(productId)}`);
  return res.data?.data;
};

export const uploadProductImage = async (companyId, asset) => {
  const uri = String(asset?.uri || '');
  if (!uri) throw new Error('Image URI is required.');
  const formData = new FormData();
  const name = asset?.fileName || uri.split('/').pop() || 'product.jpg';
  if (Platform.OS === 'web') formData.append('image', asset?.file || await (await fetch(uri)).blob(), name);
  else formData.append('image', { uri, name, type: asset?.mimeType || 'image/jpeg' });
  const res = await api.post(
    `/products/company/${encodeURIComponent(companyId)}/upload-image`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  );
  if (!res.data?.url) throw new Error('Upload did not return an image.');
  return res.data.url;
};

export const getInventoryMovements = async (productId, params = {}) => {
  const res = await api.get(`/products/${encodeURIComponent(productId)}/movements`, { params });
  return res.data;
};

export const createInventoryMovement = async (productId, payload) => {
  const res = await api.post(`/products/${encodeURIComponent(productId)}/movements`, payload);
  return res.data?.data;
};

export const getPublicRestaurantMenu = async (companyId, params = {}) => {
  const res = await api.get(`/products/public/company/${companyId}`, { params });
  return res.data;
};

export const getPublicRetailProducts = async (companyId, params = {}) => {
  const res = await api.get(`/products/public/retail/company/${companyId}`, { params });
  return res.data;
};

export const getProductQrImageUrl = (productId) => `${API}/qr/products/${encodeURIComponent(productId)}/qr`;
export const getProductPublicLink = (productId) => `${API}/qr/p/${encodeURIComponent(productId)}`;
export const getCompanyQrImageUrl = (companyId) => `${API}/qr/companies/${encodeURIComponent(companyId)}/qr`;
export const getCompanyPublicLink = (companyId) => `${API}/qr/b/${encodeURIComponent(companyId)}`;

export const recordProductView = async (productId) => {
  const res = await api.post(`/products/${encodeURIComponent(productId)}/view`);
  return res.data;
};

export const recordServiceView = async (companyId, serviceId) => {
  const res = await api.post(`/companies/${encodeURIComponent(companyId)}/services/${encodeURIComponent(serviceId)}/view`);
  return res.data;
};

export const getServiceViewCount = async (companyId, serviceId) => {
  const res = await api.get(`/companies/${encodeURIComponent(companyId)}/services/${encodeURIComponent(serviceId)}/view-count`);
  return res.data?.viewCount;
};

export const getServiceViewCounts = async (companyId) => {
  const res = await api.get(`/companies/${encodeURIComponent(companyId)}/services/view-counts`);
  return res.data?.data || [];
};

export const getPublicMarketplaceListings = async (params = {}) => {
  const res = await api.get('/marketplace/public', { params });
  return res.data;
};

export const getPublicMarketplaceListing = async (listingId) => {
  const res = await api.get(`/marketplace/public/listing/${listingId}`);
  return res.data?.data;
};

export const recordMarketplaceListingView = async (listingId) => {
  const res = await api.post(`/marketplace/${encodeURIComponent(listingId)}/view`);
  return res.data;
};

export const applyToMarketplaceJob = async (listingId, details, resume) => {
  const formData = new FormData();
  Object.entries(details).forEach(([key, value]) => formData.append(key, value));
  if (Platform.OS === 'web' && resume.file) formData.append('resume', resume.file, resume.name);
  else formData.append('resume', { uri: resume.uri, name: resume.name, type: resume.mimeType });
  const res = await api.post(`/marketplace/${listingId}/applications`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  return res.data;
};

export const getMarketplaceApplications = async (listingId, page = 1) => {
  const res = await api.get(`/marketplace/${listingId}/applications`, { params: { page, limit: 50 } });
  return res.data;
};

export const getMarketplaceViewings = async (listingId, page = 1) => {
  const res = await api.get(`/marketplace/${encodeURIComponent(listingId)}/viewings`, { params: { page, limit: 50 } });
  return res.data;
};

export const updateMarketplaceApplication = async (listingId, applicationId, status) => {
  const res = await api.patch(`/marketplace/${listingId}/applications/${applicationId}`, { status });
  return res.data?.data;
};

export const getMarketplaceApplicationResume = async (listingId, applicationId) => {
  const res = await api.get(`/marketplace/${listingId}/applications/${applicationId}/resume`);
  return res.data?.url;
};

export const getMarketplaceListings = async (companyId, params = {}) => {
  const res = await api.get(`/marketplace/company/${companyId}`, { params });
  return res.data;
};

export const uploadMarketplaceImage = async (companyId, asset) => {
  const uri = String(asset?.uri || '');
  if (!uri) throw new Error('Image URI is required.');
  const s3Upload = await uploadMediaAssetIfEnabled({ asset, purpose: 'marketplace_listing', companyId });
  if (s3Upload?.url) return s3Upload.url;
  const formData = new FormData();
  const extension = asset.mimeType === 'image/png' ? 'png' : asset.mimeType === 'image/webp' ? 'webp' : asset.mimeType === 'image/heic' ? 'heic' : 'jpg';
  const name = asset.fileName || `listing.${extension}`;
  if (Platform.OS === 'web') formData.append('image', asset.file || await (await fetch(uri)).blob(), name);
  else formData.append('image', { uri, name, type: asset.mimeType || 'image/jpeg' });
  const res = await api.post(`/marketplace/company/${encodeURIComponent(companyId)}/image`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  return res.data?.url;
};

export const createMarketplaceListing = async (companyId, payload) => {
  const res = await api.post(`/marketplace/company/${companyId}`, payload);
  return res.data?.data;
};

export const updateMarketplaceListing = async (listingId, payload) => {
  const res = await api.patch(`/marketplace/${listingId}`, payload);
  return res.data?.data;
};

export const renewMarketplaceListing = async (listingId) => {
  const res = await api.post(`/marketplace/${encodeURIComponent(listingId)}/renew`);
  return res.data?.data;
};

export const archiveMarketplaceListing = async (listingId) => {
  const res = await api.delete(`/marketplace/${listingId}`);
  return res.data;
};

export const getMarketplaceFavorites = async () => {
  const res = await api.get('/marketplace/public/favorites');
  return res.data?.data || [];
};

export const toggleMarketplaceFavorite = async (listingId) => {
  const res = await api.post(`/marketplace/public/${listingId}/favorite`);
  return res.data;
};

export const createRetailCheckout = async (companyId, payload) => {
  const res = await api.post(`/sales-orders/public/retail/company/${companyId}/checkout`, payload);
  return res.data?.data;
};

export const validatePromotionCoupon = async (companyId, payload) => {
  const res = await api.post(`/promotions/public/company/${companyId}/validate`, payload);
  return res.data?.data;
};

export const getNotifiedPromotionDetail = async (promotionId) => {
  const res = await api.get(`/promotions/notification-detail/${encodeURIComponent(promotionId)}`);
  return res.data?.data || null;
};

export const getPublicPromotionDetail = async (promotionId) => {
  const res = await api.get(`/promotions/public-detail/${encodeURIComponent(promotionId)}`);
  return res.data?.data || null;
};

export const recordPromotionView = async (promotionId) => {
  const res = await api.post(`/promotions/${encodeURIComponent(promotionId)}/view`);
  return res.data;
};

export const getPromotionCoupons = async (companyId, params = {}) => {
  const res = await api.get(`/promotions/company/${companyId}`, { params });
  return res.data;
};

export const createPromotionCoupon = async (companyId, payload) => {
  const res = await api.post(`/promotions/company/${companyId}`, payload);
  return res.data?.data;
};

export const updatePromotionCoupon = async (couponId, payload) => {
  const res = await api.patch(`/promotions/${couponId}`, payload);
  return res.data?.data;
};

export const archivePromotionCoupon = async (couponId) => {
  const res = await api.delete(`/promotions/${couponId}`);
  return res.data;
};

export const getMyLoyaltyPoints = async (companyId) => {
  const res = await api.get(`/loyalty/company/${companyId}/me`);
  return res.data?.data || { accounts: [], transactions: [] };
};

export const getCompanyLoyaltySummary = async (companyId) => {
  const res = await api.get(`/loyalty/company/${companyId}/summary`);
  return res.data?.data || { memberCount: 0, pointsOutstanding: 0, recentTransactions: [] };
};

export const getGoOnRewardsOverview = async () => {
  const res = await api.get('/rewards/me');
  return res.data?.data || { availablePoints: 0, lifetimeEarnedPoints: 0, lifetimeSpentPoints: 0, earnedThisWeek: 0, transactions: [] };
};

export const getGoOnRewardsHistory = async (params = {}) => {
  const res = await api.get('/rewards/history', { params });
  return { data: Array.isArray(res.data?.data) ? res.data.data : [], nextCursor: res.data?.nextCursor || null };
};

export const getGoOnRewardOffers = async () => {
  const res = await api.get('/rewards/offers');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getGoOnRewardsNotifications = async (params = {}) => {
  const res = await api.get('/rewards/notifications', { params });
  return res.data?.data || { notifications: [], unreadCount: 0, pagination: { page: 1, pages: 1, total: 0 } };
};

export const markGoOnRewardsNotificationRead = async (notificationId, read = true) => {
  const res = await api.patch(`/rewards/notifications/${encodeURIComponent(notificationId)}/read`, { read });
  return res.data?.data;
};

export const markAllGoOnRewardsNotificationsRead = async () => {
  const res = await api.post('/rewards/notifications/read-all');
  return res.data?.data;
};

export const deleteGoOnRewardsNotification = async (notificationId) => {
  const res = await api.delete(`/rewards/notifications/${encodeURIComponent(notificationId)}`);
  return res.data?.data;
};

export const deleteGoOnRewardsNotifications = async (ids) => {
  const res = await api.post('/rewards/notifications/delete', { ids });
  return res.data?.data;
};

export const getGoOnRewardsPreferences = async () => {
  const res = await api.get('/rewards/notification-preferences');
  return res.data?.data || {};
};

export const updateGoOnRewardsPreferences = async (patch) => {
  const res = await api.patch('/rewards/notification-preferences', patch);
  return res.data?.data || {};
};

export const getGoOnRewardsClaimSources = async () => {
  const res = await api.get('/rewards/points-claims/sources');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const createGoOnRewardsClaim = async ({ sourceType, sourceId, comment }) => {
  const res = await api.post('/rewards/points-claims', { sourceType, sourceId, comment });
  return res.data?.data;
};

export const getGoOnRewardsClaims = async (params = {}) => {
  const res = await api.get('/rewards/points-claims', { params });
  return res.data?.data || { claims: [], pagination: { page: 1, pages: 1, total: 0 } };
};

export const getGoOnRewardOffer = async (offerId) => {
  const res = await api.get(`/rewards/offers/${encodeURIComponent(offerId)}`);
  return res.data?.data || null;
};

export const cancelGoOnRewardRedemption = async (redemptionId) => {
  const res = await api.post(`/rewards/redemptions/${encodeURIComponent(redemptionId)}/cancel`);
  return res.data?.data;
};

export const redeemGoOnRewardOffer = async (offerId, requestId) => {
  const key = String(requestId || '').trim();
  const res = await api.post(`/rewards/offers/${encodeURIComponent(offerId)}/redeem`, { requestId: key }, { headers: { 'Idempotency-Key': key } });
  return res.data?.data;
};

export const getCompanyRewardOffers = async (companyId) => {
  const res = await api.get(`/rewards/company/${encodeURIComponent(companyId)}/offers`);
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const createCompanyRewardOffer = async (companyId, payload) => {
  const res = await api.post(`/rewards/company/${encodeURIComponent(companyId)}/offers`, payload);
  return res.data?.data;
};

export const archiveCompanyRewardOffer = async (companyId, offerId) => {
  const res = await api.delete(`/rewards/company/${encodeURIComponent(companyId)}/offers/${encodeURIComponent(offerId)}`);
  return res.data?.data;
};

export const updateCompanyRewardOffer = async (companyId, offerId, payload) => {
  const res = await api.patch(`/rewards/company/${encodeURIComponent(companyId)}/offers/${encodeURIComponent(offerId)}`, payload);
  return res.data?.data;
};

export const confirmCompanyRewardRedemption = async (companyId, redemptionCode) => {
  const res = await api.post(`/rewards/company/${encodeURIComponent(companyId)}/redemptions/confirm`, { redemptionCode: String(redemptionCode || '').trim() });
  return res.data?.data;
};

export const updateCompanyDeliveryZones = async (companyId, deliveryZones) => {
  const res = await api.patch(`/sales-orders/company/${companyId}/delivery-zones`, { deliveryZones });
  return res.data?.data;
};

export const getExchangeRates = async () => {
  const res = await api.get('/exchange-rates');
  return res.data;
};

export const getMyDishLikes = async (companyId) => {
  const res = await api.get(`/products/public/company/${companyId}/my-likes`);
  return res.data?.data || [];
};

export const toggleDishLike = async (companyId, productId) => {
  const res = await api.post(`/products/public/company/${companyId}/${productId}/like`);
  return res.data;
};

export const createPublicRestaurantOrder = async (companyId, payload) => {
  const res = await api.post(`/sales-orders/public/company/${companyId}/checkout`, payload);
  return res.data?.data;
};

export const getMyOrders = async () => {
  const res = await api.get('/sales-orders/mine');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getMyOrderReceipt = async (orderId) => {
  const res = await api.get(`/sales-orders/mine/${encodeURIComponent(orderId)}/receipt`);
  return res.data?.data || null;
};

export const getSalesOrders = async (companyId, params = {}) => {
  const res = await api.get(`/sales-orders/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const createSalesOrder = async (companyId, payload) => {
  const res = await api.post(`/sales-orders/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

const SALES_ORDER_ACTIONS = ['confirm', 'ready', 'fulfill', 'cancel'];

export const transitionSalesOrder = async (orderId, action, payload) => {
  const cleanAction = String(action || '').trim().toLowerCase();
  if (!SALES_ORDER_ACTIONS.includes(cleanAction)) {
    throw new Error('Unknown order action.');
  }
  const res = await api.post(`/sales-orders/${encodeURIComponent(orderId)}/${cleanAction}`, payload || undefined);
  return res.data?.data;
};

export const recordSalesOrderPayment = async (orderId, payload) => {
  const res = await api.post(`/sales-orders/${encodeURIComponent(orderId)}/payments`, payload);
  return res.data?.data;
};

export const createInvoiceFromSalesOrder = async (orderId) => {
  const res = await api.post(`/sales-orders/${encodeURIComponent(orderId)}/invoice`);
  return res.data?.data;
};

export const getCustomers = async (companyId, params = {}) => {
  const res = await api.get(`/customers/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const createCustomer = async (companyId, payload) => {
  const res = await api.post(`/customers/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const updateCustomer = async (customerId, payload) => {
  const res = await api.patch(`/customers/${encodeURIComponent(customerId)}`, payload);
  return res.data?.data;
};

export const deleteCustomer = async (customerId) => {
  const res = await api.delete(`/customers/${encodeURIComponent(customerId)}`);
  return res.data;
};

export const getCompanyAuditLogs = async (companyId, params = {}) => {
  const res = await api.get(`/audit-logs/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const getSuppliers = async (companyId, params = {}) => {
  const res = await api.get(`/procurement/suppliers/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const createSupplier = async (companyId, payload) => {
  const res = await api.post(`/procurement/suppliers/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const updateSupplier = async (supplierId, payload) => {
  const res = await api.patch(`/procurement/suppliers/${encodeURIComponent(supplierId)}`, payload);
  return res.data?.data;
};

export const getPurchaseOrders = async (companyId, params = {}) => {
  const res = await api.get(`/procurement/purchase-orders/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const createPurchaseOrder = async (companyId, payload) => {
  const res = await api.post(`/procurement/purchase-orders/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const receivePurchaseOrder = async (orderId, payload) => {
  const res = await api.post(`/procurement/purchase-orders/${encodeURIComponent(orderId)}/receive`, payload);
  return res.data?.data;
};

export const getCompanyTeam = async (companyId) => {
  const res = await api.get(`/employees/company/${encodeURIComponent(companyId)}`);
  return res.data?.data || { roles: [], employees: [], invitations: [], permissions: [], canManage: false };
};

export const addCompanyEmployee = async (companyId, payload) => {
  const res = await api.post(`/employees/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const updateCompanyEmployee = async (employeeId, payload) => {
  const res = await api.patch(`/employees/${encodeURIComponent(employeeId)}`, payload);
  return res.data?.data;
};

export const createCompanyRole = async (companyId, payload) => {
  const res = await api.post(`/employees/company/${encodeURIComponent(companyId)}/roles`, payload);
  return res.data?.data;
};

export const updateCompanyRole = async (companyId, roleId, payload) => {
  const res = await api.patch(`/employees/company/${encodeURIComponent(companyId)}/roles/${encodeURIComponent(roleId)}`, payload);
  return res.data?.data;
};

export const revokeCompanyInvitation = async (invitationId) => {
  const res = await api.patch(`/employees/invitations/${encodeURIComponent(invitationId)}/revoke`);
  return res.data;
};

export const acceptCompanyInvitation = async (token) => {
  const res = await api.post('/employees/invitations/accept', { token });
  return res.data?.data;
};

export const getTeamCallRoom = async (companyId) => {
  const res = await api.get('/team/calls/current', { params: { companyId } });
  return res.data?.data || null;
};

export const createTeamCallRoom = async (companyId) => {
  const res = await api.post('/team/calls', { companyId });
  return res.data?.data || null;
};

export const shareTeamCallRoom = async (companyId, language) => {
  const res = await api.post('/team/calls/current/notify', { companyId, language });
  return res.data?.data || null;
};

export const getBusinessTasks = async (companyId, params = {}) => {
  const res = await api.get(`/tasks/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const createBusinessTask = async (companyId, payload) => {
  const res = await api.post(`/tasks/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const updateBusinessTask = async (taskId, payload) => {
  const res = await api.patch(`/tasks/${encodeURIComponent(taskId)}`, payload);
  return res.data?.data;
};

export const cancelBusinessTask = async (taskId) => {
  const res = await api.delete(`/tasks/${encodeURIComponent(taskId)}`);
  return res.data;
};

export const getBusinessWorkflows = async (companyId, params = {}) => {
  const res = await api.get(`/workflows/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const createBusinessWorkflow = async (companyId, payload) => {
  const res = await api.post(`/workflows/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const startBusinessWorkflow = async (workflowId) => {
  const res = await api.post(`/workflows/${encodeURIComponent(workflowId)}/start`);
  return res.data?.data;
};

export const archiveBusinessWorkflow = async (workflowId) => {
  const res = await api.delete(`/workflows/${encodeURIComponent(workflowId)}`);
  return res.data;
};

export const getBusinessDocuments = async (companyId, params = {}) => {
  const res = await api.get(`/documents/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const createBusinessDocument = async (companyId, payload) => {
  const res = await api.post(`/documents/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const updateBusinessDocument = async (documentId, payload) => {
  const res = await api.patch(`/documents/${encodeURIComponent(documentId)}`, payload);
  return res.data?.data;
};

export const archiveBusinessDocument = async (documentId) => {
  const res = await api.delete(`/documents/${encodeURIComponent(documentId)}`);
  return res.data;
};

export const uploadBusinessDocumentAttachment = async (documentId, asset) => {
  const uri = asset?.uri;
  if (!uri) throw new Error('File URI required');
  const filename = asset?.name || uri.split('/').pop() || 'document';
  const mime = asset?.mimeType || 'application/pdf';
  const formData = new FormData();
  if (Platform.OS === 'web' && asset?.file) formData.append('file', asset.file, filename);
  else formData.append('file', { uri, name: filename, type: mime });
  const res = await api.post(`/documents/${encodeURIComponent(documentId)}/attachments`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  return res.data?.data;
};

export const getBusinessDocumentAttachmentUrl = async (documentId, attachmentId) => {
  const res = await api.get(`/documents/${encodeURIComponent(documentId)}/attachments/${encodeURIComponent(attachmentId)}/download`);
  return res.data?.url || '';
};

export const deleteBusinessDocumentAttachment = async (documentId, attachmentId) => {
  const res = await api.delete(`/documents/${encodeURIComponent(documentId)}/attachments/${encodeURIComponent(attachmentId)}`);
  return res.data;
};

export const createService = async (companyId, payload) => {
  const res = await api.post(`/companies/${encodeURIComponent(companyId)}/services`, payload);
  return res.data?.data || res.data?.service || res.data;
};

export const createReport = async (payload) => {
  const res = await api.post('/reports', payload);
  return res.data?.report || res.data?.data || res.data;
};

// Accepts a ready FormData (the chat screens build one with the file) or the field object.
export const sendMessageApi = async (payload = {}) => {
  let formData;
  if (typeof FormData !== 'undefined' && payload instanceof FormData) {
    formData = payload;
  } else {
    const { companyId, receiverId, text, callUrl, callType, language, attachment, replyToId } = payload || {};
    formData = new FormData();
    formData.append('companyId', String(companyId || ''));
    formData.append('receiverId', String(receiverId || ''));
    formData.append('text', String(text || ''));
    if (replyToId) formData.append('replyToId', String(replyToId));
    if (callUrl) formData.append('callUrl', String(callUrl));
    if (callUrl && callType) formData.append('callType', String(callType));
    if (language) formData.append('language', String(language));
    if (attachment?.uri) {
      formData.append('attachment', {
        uri: attachment.uri,
        name: attachment.name || 'attachment',
        type: attachment.mimeType || 'application/octet-stream',
      });
    }
  }
  const res = await api.post('/messages', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  return res.data?.data || res.data;
};

export const requestLiveKitTokenApi = async ({ roomName, callType = 'video' } = {}) => {
  const res = await api.post('/calls/livekit/token', { roomName, callType });
  const data = res.data?.data || res.data;
  if (!data?.token || !data?.url) throw new Error('LiveKit token unavailable');
  return data;
};

export const startCallSessionApi = async ({ companyId, receiverId, callType = 'video', callUrl, language } = {}) => {
  const res = await api.post('/calls/sessions', { companyId, receiverId, callType, callUrl, language });
  return res.data?.data || res.data;
};

export const getIncomingCallSessionsApi = async () => {
  const res = await api.get('/calls/sessions/incoming');
  const data = res.data?.data || res.data;
  return Array.isArray(data) ? data : [];
};

export const getCallSessionApi = async (sessionId) => {
  const res = await api.get(`/calls/sessions/${encodeURIComponent(sessionId)}`);
  return res.data?.data || res.data;
};

export const acceptCallSessionApi = async (sessionId) => {
  const res = await api.post(`/calls/sessions/${encodeURIComponent(sessionId)}/accept`);
  return res.data?.data || res.data;
};

export const declineCallSessionApi = async (sessionId) => {
  const res = await api.post(`/calls/sessions/${encodeURIComponent(sessionId)}/decline`);
  return res.data?.data || res.data;
};

export const endCallSessionApi = async (sessionId) => {
  const res = await api.post(`/calls/sessions/${encodeURIComponent(sessionId)}/end`);
  return res.data?.data || res.data;
};

export const inviteToCallSessionApi = async ({ roomUrl, userIds, callType } = {}) => {
  const res = await api.post('/calls/invite', { roomUrl, userIds, callType });
  return res.data?.data || res.data;
};

// --- Messaging -------------------------------------------------------------
// The chat screens call these five functions. They were missing from this file,
// so every message list stayed empty ("getMessages is not a function").
export const getMessages = async (companyId) => {
  const res = await api.get(`/messages/${encodeURIComponent(companyId)}`);
  return Array.isArray(res.data) ? res.data : [];
};

export const updateMessageApi = async (messageId, text) => {
  const res = await api.patch(`/messages/${encodeURIComponent(messageId)}`, { text });
  return res.data?.data || res.data;
};

export const deleteMessageApi = async (messageId) => {
  const res = await api.delete(`/messages/${encodeURIComponent(messageId)}`);
  return res.data;
};

export const sendTypingStatus = async ({ companyId, receiverId, isTyping } = {}) => {
  const res = await api.post('/messages/typing', { companyId, receiverId, isTyping: !!isTyping });
  return res.data;
};

export const getTypingStatus = async ({ companyId, peerId } = {}) => {
  const res = await api.get(`/messages/typing/${encodeURIComponent(companyId)}/${encodeURIComponent(peerId)}`);
  return res.data;
};

export const blockUserApi = async (userId) => {
  const res = await api.post('/messages/block', { userId });
  return res.data;
};

export const unblockUserApi = async (userId) => {
  const res = await api.post('/messages/unblock', { userId });
  return res.data;
};

export const getInvoices = async (companyId, params = {}) => {
  const res = await api.get(`/invoices/company/${encodeURIComponent(companyId)}`, { params });
  return res.data;
};

export const getInvoiceSummary = async (companyId) => {
  const res = await api.get(`/invoices/company/${encodeURIComponent(companyId)}/summary`);
  return res.data?.data || null;
};

export const createInvoice = async (companyId, payload) => {
  const res = await api.post(`/invoices/company/${encodeURIComponent(companyId)}`, payload);
  return res.data?.data;
};

export const updateInvoice = async (invoiceId, payload) => {
  const res = await api.patch(`/invoices/${encodeURIComponent(invoiceId)}`, payload);
  return res.data?.data;
};

export const issueInvoice = async (invoiceId) => {
  const res = await api.post(`/invoices/${encodeURIComponent(invoiceId)}/issue`);
  return res.data?.data;
};

export const recordInvoicePayment = async (invoiceId, payload) => {
  const res = await api.post(`/invoices/${encodeURIComponent(invoiceId)}/payments`, payload);
  return res.data?.data;
};

export const getInvoicePayments = async (invoiceId) => {
  const res = await api.get(`/invoices/${encodeURIComponent(invoiceId)}/payments`);
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getCompanyPaymentAccounts = async (companyId) => {
  const res = await api.get(`/payment-accounts/company/${companyId}`);
  return res.data?.data;
};

export const getRestaurantPaymentAccounts = getCompanyPaymentAccounts;

export const createStripeConnectLink = async (companyId) => {
  const res = await api.post(`/payment-accounts/company/${companyId}/stripe/connect`);
  return res.data?.data;
};

export const createPayPalConnectLink = async (companyId, payload) => {
  const res = await api.post(`/payment-accounts/company/${companyId}/paypal/connect`, payload);
  return res.data?.data;
};

export const getSubscriptionPlans = async () => {
  const res = await api.get('/subscriptions/plans');
  return res.data?.data;
};

export const getCompanySubscription = async (companyId) => {
  const res = await api.get(`/subscriptions/company/${companyId}`);
  return res.data?.data;
};

export const createCompanySubscriptionCheckout = async (companyId, payload) => {
  const res = await api.post(`/subscriptions/company/${companyId}/checkout`, payload);
  return res.data?.data;
};

export const cancelCompanySubscription = async (companyId) => {
  const res = await api.post(`/subscriptions/company/${companyId}/cancel`);
  return res.data?.data;
};

export const resumeCompanySubscription = async (companyId) => {
  const res = await api.post(`/subscriptions/company/${companyId}/resume`);
  return res.data?.data;
};

// BANNERS

export const getBanners = async () => {
  const res = await api.get('/banners');
  return Array.isArray(res.data?.banners) ? res.data.banners : [];
};

export const getActiveHeaderDecoration = async () => {
  const res = await api.get('/header-decorations/active');
  return res.data?.data || null;
};

export const createBanner = async (payload) => {
  const res = await api.post('/banners', payload);
  return res.data;
};

export const updateBanner = async (bannerId, payload) => {
  const res = await api.patch(`/banners/${encodeURIComponent(bannerId)}`, payload);
  return res.data;
};

export const deleteBanner = async (bannerId) => {
  const res = await api.delete(`/banners/${encodeURIComponent(bannerId)}`);
  return res.data;
};

export const uploadBannerMedia = async (asset) => {
  const uri = typeof asset === 'string' ? asset : asset?.uri;
  if (!uri) throw new Error('Media URI required');
  const filename = uri.split('/').pop() || 'banner-media';
  const mime = asset?.mimeType || (/\.png|\.webp|\.jpg|\.jpeg$/i.test(filename) ? 'image/jpeg' : 'video/mp4');
  const formData = new FormData();
  if (Platform.OS === 'web' && asset?.file) {
    formData.append('media', asset.file, filename);
  } else {
    formData.append('media', { uri, name: filename, type: mime });
  }
  const res = await api.post('/banners/upload-media', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
  return res.data;
};

export const recordBannerView = async (bannerId) => {
  const res = await api.post(`/banners/${encodeURIComponent(bannerId)}/view`);
  return res.data;
};

export const getMyBannerViewCounts = async () => {
  const res = await api.get('/banners/mine/view-counts');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getMyCompany = async () => {
  const res = await api.get('/companies/me');
  return res.data?.data || res.data || null;
};

export const getMyProAccess = async () => {
  const accountSubscription = await getAccountSubscription();
  const accountStatus = String(accountSubscription?.status || '').toLowerCase();
  if (accountStatus === 'active' || accountStatus === 'trialing') {
    return { companyId: '', subscription: accountSubscription, hasActiveSubscription: true };
  }

  let company;
  try {
    company = await getMyCompany();
  } catch (error) {
    if (error?.response?.status === 404) {
      return { companyId: '', subscription: null, hasActiveSubscription: false };
    }
    throw error;
  }

  const companyId = String(company?._id || company?.id || '').trim();
  if (!companyId) {
    return { companyId: '', subscription: null, hasActiveSubscription: false };
  }

  const subscription = await getCompanySubscription(companyId);
  const status = String(subscription?.status || '').toLowerCase();
  return {
    companyId,
    subscription,
    hasActiveSubscription: status === 'active' || status === 'trialing',
  };
};

export const getAccountSubscription = async () => {
  const res = await api.get('/subscriptions/account/me');
  return res.data?.data || null;
};

export const createAccountSubscriptionCheckout = async (payload) => {
  const res = await api.post('/subscriptions/account/checkout', payload);
  return res.data?.data;
};

export const cancelAccountSubscription = async () => {
  const res = await api.post('/subscriptions/account/cancel');
  return res.data?.data;
};

export const resumeAccountSubscription = async () => {
  const res = await api.post('/subscriptions/account/resume');
  return res.data?.data;
};

export const getCompanyModules = async (id) => {
  if (!isValidCompanyId(id)) {
    const error = new Error('Invalid companyId: request skipped');
    error.code = 'INVALID_COMPANY_ID';
    throw error;
  }
  const res = await api.get(`/companies/${encodeURIComponent(id)}/modules`);
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getCompanyModuleSettings = async (id) => {
  if (!isValidCompanyId(id)) {
    const error = new Error('Invalid companyId: request skipped');
    error.code = 'INVALID_COMPANY_ID';
    throw error;
  }
  const res = await api.get(`/companies/${encodeURIComponent(id)}/modules`);
  return {
    modules: Array.isArray(res.data?.data) ? res.data.data : [],
    canManage: res.data?.canManage === true,
  };
};

export const updateCompanyModules = async (id, modules) => {
  if (!isValidCompanyId(id)) {
    const error = new Error('Invalid companyId: request skipped');
    error.code = 'INVALID_COMPANY_ID';
    throw error;
  }
  const res = await api.patch(`/companies/${encodeURIComponent(id)}/modules`, { modules });
  return res.data?.data;
};
export const getGamificationProfile = async () => {
  const res = await api.get('/gamification/me');
  return res.data?.data || null;
};

export const getGamificationMissions = async () => {
  const res = await api.get('/gamification/missions');
  const data = res.data?.data ?? res.data?.missions;
  return Array.isArray(data) ? data : Array.isArray(res.data) ? res.data : [];
};

export const claimGamificationMission = async (key) => {
  const res = await api.post(`/gamification/missions/${encodeURIComponent(key)}/claim`);
  return res.data?.data || res.data;
};

export const getGamificationChallenges = async () => {
  const res = await api.get('/gamification/challenges');
  const data = res.data?.data ?? res.data?.challenges;
  return Array.isArray(data) ? data : Array.isArray(res.data) ? res.data : [];
};

export const joinGamificationChallenge = async (key) => {
  const res = await api.post(`/gamification/challenges/${encodeURIComponent(key)}/join`);
  return res.data?.data || res.data;
};

export const claimGamificationChallenge = async (key) => {
  const res = await api.post(`/gamification/challenges/${encodeURIComponent(key)}/claim`);
  return res.data?.data || res.data;
};

export const getGamificationHistory = async (params = {}) => {
  const res = await api.get('/gamification/me/history', { params });
  const data = res.data?.data ?? res.data?.history;
  return Array.isArray(data) ? data : Array.isArray(res.data) ? res.data : [];
};

// PHASE 7 GROWTH
export const getGrowthOnboarding = async () => {
  const res = await api.get('/growth/onboarding');
  return res.data?.data;
};

export const updateGrowthOnboarding = async (payload = {}) => {
  const res = await api.patch('/growth/onboarding', payload);
  return res.data?.data;
};

export const getGrowthHelp = async (params = {}) => {
  const res = await api.get('/growth/help', { params });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getGrowthHelpArticle = async (slug) => {
  const res = await api.get(`/growth/help/${encodeURIComponent(slug)}`);
  return res.data?.data || null;
};

export const getGrowthAnnouncements = async () => {
  const res = await api.get('/growth/announcements');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getGrowthInvites = async () => {
  const res = await api.get('/growth/invites');
  return res.data?.data || { codes: [], stats: {} };
};

export const createGrowthInvite = async (payload = {}) => {
  const res = await api.post('/growth/invites', payload);
  return res.data;
};

export const acceptGrowthInvite = async (code) => {
  const res = await api.post('/growth/invites/accept', { code });
  return res.data?.data;
};

export const revokeGrowthInvite = async (codeId) => {
  const res = await api.post(`/growth/invites/${encodeURIComponent(codeId)}/revoke`);
  return res.data?.data;
};

export const getGrowthReferralPayouts = async () => {
  const res = await api.get('/growth/referral-payouts');
  return res.data?.data || { wallet: {}, minPayoutMinor: 1000, payoutRequests: [], payouts: [] };
};

export const createGrowthReferralPayoutRequest = async (payload = {}) => {
  const res = await api.post('/growth/referral-payouts', payload);
  return res.data?.data;
};

export const cancelGrowthReferralPayoutRequest = async (requestId) => {
  const res = await api.post(`/growth/referral-payouts/${encodeURIComponent(requestId)}/cancel`);
  return res.data?.data;
};

export const submitGrowthFeedback = async (payload = {}) => {
  const res = await api.post('/growth/feedback', payload);
  return res.data?.data;
};

export const getGrowthInvitePreview = async (code) => {
  const res = await api.get(`/growth/invite/${encodeURIComponent(code)}`);
  return res.data?.data || null;
};

// AI FOR YOU
export const getForYouRecommendations = async (params = {}) => {
  const res = await api.get('/ai/for-you', { params });
  return res.data;
};

export const hideForYouRecommendation = async (recommendationId) => {
  const res = await api.post(`/ai/for-you/${encodeURIComponent(recommendationId)}/hide`);
  return res.data;
};

export const markForYouRecommendation = async (recommendationId, action = 'click') => {
  const safeAction = action === 'accept' ? 'accept' : 'click';
  const res = await api.post(`/ai/for-you/${encodeURIComponent(recommendationId)}/${safeAction}`);
  return res.data;
};

// MEETING INTELLIGENCE (Phase 2.5)
const meetingPath = (sessionId, suffix = '') => `/meetings/sessions/${encodeURIComponent(sessionId)}${suffix}`;

export const getMeetingIntelligence = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/intelligence'));
  return res.data?.data || null;
};

export const runMeetingIntelligence = async (sessionId, options = {}) => {
  const res = await api.post(meetingPath(sessionId, '/intelligence/run'), { force: options.force === true });
  return res.data?.data || null;
};

export const getMeetingSummaries = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/summaries'));
  return res.data?.data || null;
};

export const getMeetingActions = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/actions'));
  return res.data?.data || { actions: [] };
};

export const getMeetingDecisions = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/decisions'));
  return res.data?.data || { decisions: [] };
};

export const getMeetingRisks = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/risks'));
  return res.data?.data || { risks: [] };
};

export const getMeetingOpportunities = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/opportunities'));
  return res.data?.data || { opportunities: [] };
};

export const getMeetingFollowUps = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/follow-ups'));
  return res.data?.data || { followUps: {} };
};

export const getMeetingCoach = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/coach'));
  return res.data?.data || { coach: {} };
};

export const getMeetingAnalytics = async (sessionId) => {
  const res = await api.get(meetingPath(sessionId, '/analytics'));
  return res.data?.data || { insights: {} };
};

export const getMeetingMemory = async (sessionId, params = {}) => {
  const res = await api.get(meetingPath(sessionId, '/memory'), { params });
  return res.data?.data || { memory: [] };
};

export const getMeetingTimeline = async (sessionId, params = {}) => {
  const res = await api.get(meetingPath(sessionId, '/timeline'), { params });
  return res.data?.data || { timeline: [] };
};

export const applyMeetingCRMProposal = async (sessionId, payload = {}) => {
  const res = await api.post(meetingPath(sessionId, '/crm/apply'), payload);
  return res.data?.data || null;
};

export const rejectMeetingCRMProposal = async (sessionId) => {
  const res = await api.post(meetingPath(sessionId, '/crm/reject'));
  return res.data?.data || null;
};

// AI EXPERIENCE & BUSINESS BRAIN (Phase 3)
const aiExperienceUnwrap = (res) => res.data?.data ?? res.data;

export const getAIHomeDashboard = async (params = {}) => {
  const res = await api.get('/ai/home', { params });
  return aiExperienceUnwrap(res);
};

export const getAIHomeWidgets = async (params = {}) => {
  const res = await api.get('/ai/home/widgets', { params });
  return aiExperienceUnwrap(res);
};

export const updateAIHomeWidgets = async (companyId, widgets) => {
  const res = await api.patch('/ai/home/widgets', { companyId, widgets });
  return aiExperienceUnwrap(res);
};

export const getTodayDailyBrief = async (params = {}) => {
  const res = await api.get('/ai/brief/today', { params });
  return aiExperienceUnwrap(res);
};

export const generateDailyBrief = async (companyId, options = {}) => {
  const res = await api.post('/ai/brief/generate', {
    companyId,
    force: options.force === true,
    timezoneOffsetMinutes: options.timezoneOffsetMinutes,
  });
  return aiExperienceUnwrap(res);
};

export const getDailyBriefHistory = async (companyId, limit = 30) => {
  const res = await api.get('/ai/brief/history', { params: { companyId, limit } });
  return aiExperienceUnwrap(res);
};

export const askBusinessBrain = async (companyId, question, options = {}) => {
  const res = await api.post('/ai/brain/query', {
    companyId,
    question,
    customerId: options.customerId || undefined,
    conversationId: options.conversationId || undefined,
    allowSemantic: options.allowSemantic !== false,
    useAi: options.useAi === true,
  });
  return aiExperienceUnwrap(res);
};

export const runNaturalLanguageSearch = async (companyId, query, options = {}) => {
  const res = await api.post('/ai/search/natural', {
    companyId,
    query,
    customerId: options.customerId || undefined,
    useAi: options.useAi === true,
  });
  return aiExperienceUnwrap(res);
};

export const runGlobalAISearch = async (companyId, query, filters = {}, limit = 60) => {
  const res = await api.get('/ai/search/global', {
    params: {
      companyId,
      query,
      types: Array.isArray(filters.types) && filters.types.length ? filters.types.join(',') : undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      userId: filters.userId || undefined,
      customerId: filters.customerId || undefined,
      companyIdFilter: undefined,
      project: filters.project || undefined,
      priority: filters.priority || undefined,
      limit,
    },
  });
  return aiExperienceUnwrap(res);
};

export const prepareMeetingAI = async (meetingId, companyId, options = {}) => {
  const res = await api.post(`/ai/meetings/${encodeURIComponent(meetingId)}/prepare`, {
    companyId,
    customerId: options.customerId || undefined,
  });
  return aiExperienceUnwrap(res);
};

export const generatePostMeetingAI = async (meetingId, companyId, options = {}) => {
  const res = await api.post(`/ai/meetings/${encodeURIComponent(meetingId)}/post-meeting`, {
    companyId,
    language: options.language || undefined,
  });
  return aiExperienceUnwrap(res);
};

export const validateFollowUpDraftAI = async (meetingId, companyId, channel, approved) => {
  const res = await api.post(`/ai/meetings/${encodeURIComponent(meetingId)}/follow-up/validate`, {
    companyId,
    channel,
    approved: approved === true,
  });
  return aiExperienceUnwrap(res);
};

export const getRealtimeCoachSuggestions = async (meetingId, companyId, options = {}) => {
  const res = await api.post(`/ai/meetings/${encodeURIComponent(meetingId)}/coach/suggestions`, {
    companyId,
    consentGranted: options.consentGranted === true,
    consentConfirmed: options.consentConfirmed === true,
    transcriptExcerpt: options.transcriptExcerpt || '',
    section: options.section || 'all',
  });
  return aiExperienceUnwrap(res);
};

export const getEnterpriseMemory = async (companyId, params = {}) => {
  const res = await api.get('/ai/memory', { params: { ...params, companyId } });
  return aiExperienceUnwrap(res);
};

export const getEnterpriseMemoryLevels = async (companyId) => {
  const res = await api.get('/ai/memory/levels', { params: { companyId } });
  return aiExperienceUnwrap(res);
};

export const createEnterpriseMemory = async (companyId, payload) => {
  const res = await api.post('/ai/memory', { companyId, ...payload });
  return aiExperienceUnwrap(res);
};

export const updateEnterpriseMemory = async (memoryId, companyId, payload) => {
  const res = await api.patch(`/ai/memory/${encodeURIComponent(memoryId)}`, { companyId, ...payload });
  return aiExperienceUnwrap(res);
};

export const archiveEnterpriseMemory = async (memoryId, companyId) => {
  const res = await api.delete(`/ai/memory/${encodeURIComponent(memoryId)}`, { params: { companyId } });
  return aiExperienceUnwrap(res);
};

export const getSmartAutomations = async (companyId) => {
  const res = await api.get('/ai/automations', { params: { companyId } });
  return aiExperienceUnwrap(res);
};

export const configureSmartAutomation = async (companyId, type, settings = {}) => {
  const res = await api.post('/ai/automations', { companyId, type, settings });
  return aiExperienceUnwrap(res);
};

export const approveSmartAutomation = async (companyId, type) => {
  const res = await api.post(`/ai/automations/${encodeURIComponent(type)}/approve`, { companyId });
  return aiExperienceUnwrap(res);
};

export const rejectSmartAutomation = async (companyId, type) => {
  const res = await api.post(`/ai/automations/${encodeURIComponent(type)}/reject`, { companyId });
  return aiExperienceUnwrap(res);
};

export const configureCompanySmartAutomation = async (companyId, type, enabled = true, settings = {}) => {
  const res = await api.post('/ai/automations/company-config', {
    companyId,
    type,
    enabled: enabled === true,
    explicitCompanyApproval: true,
    settings,
  });
  return aiExperienceUnwrap(res);
};

export const runSmartAutomation = async (companyId, type, input = {}, idempotencyKey = '') => {
  const res = await api.post(`/ai/automations/${encodeURIComponent(type)}/run`, { companyId, type, input, idempotencyKey });
  return aiExperienceUnwrap(res);
};

export const getExecutiveAnalytics = async (companyId, params = {}) => {
  const res = await api.get('/ai/analytics/executive', { params: { ...params, companyId } });
  return aiExperienceUnwrap(res);
};

// ---------------------------------------------------------------------------
// Phase 4 — AI Action Layer & Intelligent Automation
// ---------------------------------------------------------------------------
const aiActionUnwrap = async (promise) => {
  const res = await promise;
  return res?.data?.data ?? res?.data ?? res;
};

export const getApprovalCenter = async (companyId, params = {}) => aiActionUnwrap(
  api.get('/ai/approval-center', { params: { ...params, companyId } })
);

export const getPendingAIActions = async (companyId, params = {}) => aiActionUnwrap(
  api.get('/ai/actions/pending', { params: { ...params, companyId } })
);

export const getAIActionHistory = async (companyId, params = {}) => aiActionUnwrap(
  api.get('/ai/actions/history', { params: { ...params, companyId } })
);

export const getAIActionAnalytics = async (companyId, params = {}) => aiActionUnwrap(
  api.get('/ai/actions/analytics', { params: { ...params, companyId } })
);

export const getAIActionTimeline = async (companyId, actionId) => aiActionUnwrap(
  api.get(`/ai/actions/${encodeURIComponent(actionId)}`, { params: { companyId } })
);

export const planAIActions = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/actions/plan', { ...payload, companyId })
);

export const planMeetingAIActions = async (companyId, meetingId, payload = {}) => aiActionUnwrap(
  api.post(`/ai/meetings/${encodeURIComponent(meetingId)}/actions/plan`, { ...payload, companyId })
);

export const approveAIAction = async (companyId, actionId, payload = {}) => aiActionUnwrap(
  api.post(`/ai/actions/${encodeURIComponent(actionId)}/approve`, { ...payload, companyId })
);

export const modifyAIAction = async (companyId, actionId, payload = {}) => aiActionUnwrap(
  api.patch(`/ai/actions/${encodeURIComponent(actionId)}`, { ...payload, companyId })
);

export const rejectAIAction = async (companyId, actionId, payload = {}) => aiActionUnwrap(
  api.post(`/ai/actions/${encodeURIComponent(actionId)}/reject`, { ...payload, companyId })
);

export const postponeAIAction = async (companyId, actionId, payload = {}) => aiActionUnwrap(
  api.post(`/ai/actions/${encodeURIComponent(actionId)}/postpone`, { ...payload, companyId })
);

export const cancelAIAction = async (companyId, actionId, payload = {}) => aiActionUnwrap(
  api.post(`/ai/actions/${encodeURIComponent(actionId)}/cancel`, { ...payload, companyId })
);

export const executeAIAction = async (companyId, actionId) => aiActionUnwrap(
  api.post(`/ai/actions/${encodeURIComponent(actionId)}/execute`, { companyId })
);

export const rollbackAIAction = async (companyId, actionId, payload = {}) => aiActionUnwrap(
  api.post(`/ai/actions/${encodeURIComponent(actionId)}/rollback`, { ...payload, companyId })
);

export const generateEmailDraft = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/communications/email/draft', { ...payload, companyId })
);

export const summarizeEmailBeforeSend = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/communications/email/summarize', { ...payload, companyId })
);

export const adaptEmailTone = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/communications/email/adapt', { ...payload, companyId })
);

export const generateSmsDraft = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/communications/sms/draft', { ...payload, companyId })
);

export const generateNotificationDraft = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/communications/notification/draft', { ...payload, companyId })
);

export const getCommunicationDrafts = async (companyId, params = {}) => aiActionUnwrap(
  api.get('/ai/communications/drafts', { params: { ...params, companyId } })
);

export const suggestCalendarSlots = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/calendar/suggest-slots', { ...payload, companyId })
);

export const prepareCalendarAgenda = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/calendar/prepare-agenda', { ...payload, companyId })
);

export const detectCalendarConflicts = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/calendar/conflicts', { ...payload, companyId })
);

export const suggestCrmActions = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/crm/suggest', { ...payload, companyId })
);

export const getCrmAutopilotConfig = async (companyId) => aiActionUnwrap(
  api.get('/ai/crm/autopilot', { params: { companyId } })
);

export const saveCrmAutopilotConfig = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/crm/autopilot-config', { ...payload, companyId })
);

export const generateAIDocument = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/documents/generate', { ...payload, companyId })
);

export const getAIWorkflows = async (companyId) => aiActionUnwrap(
  api.get('/ai/workflows', { params: { companyId } })
);

export const createAIWorkflow = async (companyId, payload = {}) => aiActionUnwrap(
  api.post('/ai/workflows', { ...payload, companyId })
);

export const updateAIWorkflow = async (companyId, workflowId, payload = {}) => aiActionUnwrap(
  api.patch(`/ai/workflows/${encodeURIComponent(workflowId)}`, { ...payload, companyId })
);

export const approveAIWorkflow = async (companyId, workflowId) => aiActionUnwrap(
  api.post(`/ai/workflows/${encodeURIComponent(workflowId)}/approve`, { companyId })
);

export const rejectAIWorkflow = async (companyId, workflowId) => aiActionUnwrap(
  api.post(`/ai/workflows/${encodeURIComponent(workflowId)}/reject`, { companyId })
);

export const triggerAIWorkflow = async (companyId, workflowId, payload = {}) => aiActionUnwrap(
  api.post(`/ai/workflows/${encodeURIComponent(workflowId)}/trigger`, { ...payload, companyId })
);

// ---------------------------------------------------------------------------
// Phase 5 — Autonomous Business AI Platform
// ---------------------------------------------------------------------------
const aiBusinessUnwrap = aiActionUnwrap;

export const getAIMemoryGraph = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/memory/graph', { params: { ...params, companyId } })
);

export const retrieveAIMemories = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/memory/retrieve', { params: { ...params, companyId } })
);

export const createAIMemoryNode = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/memory/nodes', { ...payload, companyId })
);

export const createAIMemoryRelation = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/memory/relations', { ...payload, companyId })
);

export const archiveAIMemoryNode = async (companyId, nodeId, payload = {}) => aiBusinessUnwrap(
  api.post(`/ai/memory/nodes/${encodeURIComponent(nodeId)}/archive`, { ...payload, companyId })
);

export const getAIMemoryPolicies = async (companyId) => aiBusinessUnwrap(
  api.get('/ai/memory/policies', { params: { companyId } })
);

export const createAIMemoryPolicy = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/memory/policies', { ...payload, companyId })
);

export const getAIMemoryQuality = async (companyId) => aiBusinessUnwrap(
  api.get('/ai/memory/quality', { params: { companyId } })
);

export const queryAIRag = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/rag/query', { ...payload, companyId })
);

export const indexAIKnowledgeDocument = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/rag/index', { ...payload, companyId })
);

export const getAIKnowledgeDocuments = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/rag/documents', { params: { ...params, companyId } })
);

export const getAIExecutiveCopilot = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/executive/copilot', { params: { ...params, companyId } })
);

export const scheduleAIWorkflow = async (companyId, workflowId, payload = {}) => aiBusinessUnwrap(
  api.post(`/ai/workflows/${encodeURIComponent(workflowId)}/schedule`, { ...payload, companyId })
);

export const evaluateAIWorkflowConditions = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/workflows/conditions/evaluate', { ...payload, companyId })
);

export const detectAIWorkflowAnomalies = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/workflows/anomalies/detect', { ...payload, companyId })
);

export const getAIWorkflowSchedulerStatus = async (companyId) => aiBusinessUnwrap(
  api.get('/ai/workflows/scheduler/status', { params: { companyId } })
);

export const submitAIFeedback = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/feedback', { ...payload, companyId })
);

export const getAIQuality = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/quality', { params: { ...params, companyId } })
);

export const evaluateAIQuality = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/quality/evaluate', { ...payload, companyId })
);

export const processAILearning = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/learning/process', { ...payload, companyId })
);

export const getAILearning = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/learning', { params: { ...params, companyId } })
);

export const scanAISecurity = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/security/scan', { ...payload, companyId })
);

export const enforceAISecurityPolicy = async (companyId, payload = {}) => aiBusinessUnwrap(
  api.post('/ai/security/enforce', { ...payload, companyId })
);

export const getAIBusinessAnalytics = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/business/analytics', { params: { ...params, companyId } })
);

export const getAIBusinessInsights = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/business/insights', { params: { ...params, companyId } })
);

export const getAIBusinessAnalyticsOverview = async (companyId, params = {}) => aiBusinessUnwrap(
  api.get('/ai/business/analytics/overview', { params: { ...params, companyId } })
);

// PERSONAL AI ASSISTANT — Phase 6
const personalAIUnwrap = async (promise) => {
  const res = await promise;
  return res?.data?.data ?? res?.data ?? res;
};

export const getPersonalAssistant = async (params = {}) => personalAIUnwrap(
  api.get('/ai/me/assistant', { params })
);

export const updatePersonalAssistant = async (payload = {}) => personalAIUnwrap(
  api.patch('/ai/me/assistant', payload)
);

export const updatePersonalPrivacy = async (payload = {}) => personalAIUnwrap(
  api.patch('/ai/me/privacy', payload)
);

export const getPersonalAssistantDashboard = async (params = {}) => personalAIUnwrap(
  api.get('/ai/me/dashboard', { params })
);

export const generatePersonalBrief = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/brief/generate', payload)
);

export const generatePersonalReflection = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/reflection/generate', payload)
);

export const getPersonalBriefs = async (params = {}) => personalAIUnwrap(
  api.get('/ai/me/briefs', { params })
);

export const getPersonalMeetings = async (params = {}) => personalAIUnwrap(
  api.get('/ai/me/meetings', { params })
);

export const preparePersonalMeeting = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/meetings/prepare', payload)
);

export const generatePersonalMeetingReport = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/meetings/report', payload)
);

export const getPersonalReports = async (params = {}) => personalAIUnwrap(
  api.get('/ai/me/reports', { params })
);

export const createPersonalLiveInsights = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/live-insights', payload)
);

export const getPersonalLiveInsights = async (params = {}) => personalAIUnwrap(
  api.get('/ai/me/live-insights', { params })
);

export const getPersonalMemories = async (params = {}) => personalAIUnwrap(
  api.get('/ai/me/memory', { params })
);

export const createPersonalMemory = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/memory', payload)
);

export const deletePersonalMemory = async (id) => personalAIUnwrap(
  api.delete(`/ai/me/memory/${encodeURIComponent(id)}`)
);

export const clearPersonalMemories = async () => personalAIUnwrap(
  api.delete('/ai/me/memory')
);

export const searchPersonalAI = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/search', payload)
);

export const getPersonalSuggestions = async (params = {}) => personalAIUnwrap(
  api.get('/ai/me/suggestions', { params })
);

export const createPersonalSuggestion = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/suggestions', payload)
);

export const decidePersonalSuggestion = async (id, decision, payload = {}) => personalAIUnwrap(
  api.post(`/ai/me/suggestions/${encodeURIComponent(id)}/decide`, { ...payload, decision })
);

export const getPersonalCoach = async () => personalAIUnwrap(
  api.get('/ai/me/coach')
);

export const generatePersonalCoach = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/coach/generate', payload)
);

export const deletePersonalData = async () => personalAIUnwrap(
  api.delete('/ai/me/data')
);

export const startPersonalRecording = async (payload = {}) => personalAIUnwrap(
  api.post('/ai/me/meetings/recordings/start', payload)
);

export const getPersonalRecordingUploadUrl = async (meetingId, payload = {}) => personalAIUnwrap(
  api.post(`/ai/me/meetings/${encodeURIComponent(meetingId)}/recordings/upload-url`, payload)
);

export const completePersonalRecording = async (meetingId, recordingId, payload = {}) => personalAIUnwrap(
  api.post(`/ai/me/meetings/${encodeURIComponent(meetingId)}/recordings/${encodeURIComponent(recordingId)}/complete`, payload)
);

export const getPersonalRecordingStatus = async (meetingId, recordingId, params = {}) => personalAIUnwrap(
  api.get(`/ai/me/meetings/${encodeURIComponent(meetingId)}/recordings/${encodeURIComponent(recordingId)}/status`, { params })
);

export default api;

export const deleteCompany = async (id) => {
  if (!isValidCompanyId(id)) {
    const error = new Error('Invalid companyId: request skipped');
    error.code = 'INVALID_COMPANY_ID';
    throw error;
  }
  const res = await api.delete(`/companies/${encodeURIComponent(id)}`);
  return res.data?.data || res.data;
};