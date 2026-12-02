import axios from 'axios';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { auth } from './firebase';
import { API_URL } from '../env';
import { isCompanyPubliclyVisible } from '../utils/companyVisibility';
import { geocodeNativeDiscoveryAddress } from '../utils/discoveryLocation';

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
  console.log('✅ API endpoint:', url);
  return url;
})();

// AXIOS INSTANCE
const api = axios.create({
  baseURL: API,
  timeout: 60000,
});

const DEBUG_API_LOGS = Boolean(Constants.expoConfig?.extra?.debugApiLogs);

let lastNetworkErrorLogAt = 0;

// LOG REQUEST
api.interceptors.request.use(async (req) => {
  if (!req.headers) {
    req.headers = {};
  }

  if (!req.headers.Authorization && auth.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        req.headers.Authorization = `Bearer ${token}`;
        console.log('✅ Auth token attached');
      }
    } catch (err) {
      console.warn('⚠️ Unable to attach auth token:', err.message);
    }
  }

  console.log('➡️ REQUEST:', req.method?.toUpperCase(), req.url);
  return req;
});

// LOG RESPONSE
api.interceptors.response.use(
  res => {
    console.log('✅ RESPONSE:', res.config.url, res.status);
    return res;
  },
  async error => {
    const status = error?.response?.status;
    const originalRequest = error?.config || {};
    const isNetworkError = !error.response;
    const errorMsg = error?.message || 'Unknown error';

    // Log the actual error details
    console.log('❌ API ERROR:');
    console.log('  - Type:', isNetworkError ? 'Network Error' : `HTTP ${status}`);
    console.log('  - Message:', errorMsg);
    console.log('  - URL:', originalRequest?.url);
    
    if (error?.response?.data) {
      console.log('  - Response:', error.response.data);
    }

    if ((status === 401 || status === 403) && auth.currentUser && !originalRequest._retryAuth) {
      originalRequest._retryAuth = true;

      try {
        const freshToken = await auth.currentUser.getIdToken(true);
        if (freshToken) {
          originalRequest.headers = originalRequest.headers || {};
          originalRequest.headers.Authorization = `Bearer ${freshToken}`;
          console.log('🔄 Retrying request with fresh token');
          return api(originalRequest);
        }
      } catch (refreshError) {
        console.log('❌ TOKEN REFRESH ERROR:', refreshError?.message || refreshError);
      }
    }

    return Promise.reject(error);
  }
);

//////////////////////////////
// USERS
//////////////////////////////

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
    console.log('📤 createCompany called with:', typeof data);
    
    // Si c'est déjà un FormData, on l'utilise directement
    if (data instanceof FormData) {
      console.log('✅ Data is FormData, sending directly');
      const response = await api.post('/companies', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data.data;
    }
    
    // Sinon, on convertit en FormData
    console.log('🔄 Converting data to FormData...');
    const formData = new FormData();
    Object.keys(data).forEach(key => {
      const value = data[key];
      if (value === undefined || value === null || value === '') return;

      if (
        typeof File !== 'undefined' && value instanceof File ||
        typeof Blob !== 'undefined' && value instanceof Blob
      ) {
        formData.append(key, value);
        console.log(`  - Appended ${key} (File/Blob)`);
      } else {
        formData.append(key, String(value));
        console.log(`  - Appended ${key}: ${String(value).substring(0, 50)}`);
      }
    });
    
    console.log('📤 Sending POST /companies...');
    const response = await api.post('/companies', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    console.log('✅ Company created successfully:', response.data);
    return response.data.data;
  } catch (error) {
    console.error('❌ Create company error:', error.message);
    console.error('  - Full error:', error);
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
  return res.data?.data || { totals: {}, companiesByType: [] };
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
  const res = await api.get(`/support/tickets/${encodeURIComponent(ticketId)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/download`);
  return res.data;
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

export const getPublicRestaurantMenu = async (companyId, params = {}) => {
  const res = await api.get(`/products/public/company/${companyId}`, { params });
  return res.data;
};

export const getPublicRetailProducts = async (companyId, params = {}) => {
  const res = await api.get(`/products/public/retail/company/${companyId}`, { params });
  return res.data;
};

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

export default api;