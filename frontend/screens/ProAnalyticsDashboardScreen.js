import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { ArrowUpRight, Check, Plus, Send, Sparkles, Trash2, X } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import { getCompanyCategoryVisual } from '../components/CompanyCategoryVisual';

import api, {
  askBusinessAssistant,
  deleteBusinessAssistantConversation,
  getBusinessInsights,
  getAIActionProposals,
  createAIActionProposal,
  approveAIActionProposal,
  rejectAIActionProposal,
  getBusinessEventAnalytics,
  getBusinessProductAnalytics,
  getBusinessServiceAnalytics,
  getBusinessNotificationAnalytics,
  getBusinessAssistantConversation,
  getBusinessAssistantConversations,
} from '../services/api';
import { useLanguage } from '../context/LanguageContext';

const COLORS = {
  bg: '#F4F7FB',
  card: '#FFFFFF',
  title: '#0F172A',
  body: '#334155',
  muted: '#64748B',
  accent: '#2563EB',
  accentSoft: '#DBEAFE',
  success: '#059669',
  warning: '#D97706',
  danger: '#DC2626',
  border: '#E2E8F0',
  violet: '#7C3AED',
  slate: '#64748B',
};

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function pct(part, total) {
  if (!total) return 0;
  return (part / total) * 100;
}

function monthKey(dateLike) {
  const date = new Date(dateLike);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(key) {
  if (!key) return '';
  const [year, month] = key.split('-').map((v) => Number(v));
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString('fr-FR', { month: 'short' });
}

function buildMonthlyTrend(appointments = []) {
  const months = [];
  const now = new Date();

  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push({ key, label: monthLabel(key), value: 0 });
  }

  const byKey = new Map(months.map((m) => [m.key, m]));

  appointments.forEach((item) => {
    const key = monthKey(item?.createdAt || item?.updatedAt || item?.date);
    if (!key || !byKey.has(key)) return;
    byKey.get(key).value += 1;
  });

  return months;
}

function summarizeAppointments(appointments = []) {
  const statuses = {
    pending: 0,
    accepted: 0,
    rejected: 0,
    completed: 0,
    cancelled: 0,
  };

  appointments.forEach((item) => {
    const status = String(item?.status || '').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(statuses, status)) {
      statuses[status] += 1;
    }
  });

  const total = appointments.length;
  const acceptedOrCompleted = statuses.accepted + statuses.completed;

  return {
    total,
    ...statuses,
    acceptanceRate: pct(acceptedOrCompleted, total),
    completionRate: pct(statuses.completed, total),
    rejectionRate: pct(statuses.rejected, total),
  };
}

function buildStatusBreakdown(summary) {
  if (!summary?.total) return [];

  const total = summary.total;
  const items = [
    { key: 'pending', label: 'Pending', value: summary.pending, color: '#F59E0B' },
    { key: 'accepted', label: 'Accepted', value: summary.accepted, color: '#10B981' },
    { key: 'completed', label: 'Completed', value: summary.completed, color: '#2563EB' },
    { key: 'rejected', label: 'Rejected', value: summary.rejected, color: '#EF4444' },
    { key: 'cancelled', label: 'Cancelled', value: summary.cancelled, color: '#64748B' },
  ];

  return items
    .map((item) => ({
      ...item,
      pct: pct(item.value, total),
    }))
    .filter((item) => item.value > 0);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createSmoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let d = `M ${points[0].x} ${points[0].y}`;

  for (let i = 0; i < points.length - 1; i += 1) {
    const current = points[i];
    const next = points[i + 1];
    const prev = points[i - 1] || current;
    const after = points[i + 2] || next;

    const smoothing = 0.18;
    const cp1x = current.x + (next.x - prev.x) * smoothing;
    const cp1y = current.y + (next.y - prev.y) * smoothing;
    const cp2x = next.x - (after.x - current.x) * smoothing;
    const cp2y = next.y - (after.y - current.y) * smoothing;

    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${next.x} ${next.y}`;
  }

  return d;
}

export default function AnalyticsDashboardScreen({ companyId: fixedCompanyId = '' }) {
  const { t, activeLanguage } = useLanguage();
  const navigation = useNavigation();
  const isFrench = activeLanguage === 'fr';
  const eventTypeLabels = isFrench ? {
    BUSINESS_CREATED: 'Nouvelle entreprise', BUSINESS_EVENT_CREATED: 'Evenement publie', BUSINESS_EVENT_CANCELLED: 'Evenement annule', BUSINESS_LOCATION_CHANGED: 'Adresse modifiée', BUSINESS_HOURS_CHANGED: 'Horaires modifies',
    PRODUCT_CREATED: 'Produit ajouté', PRODUCT_VIEWED: 'Produit consulte', PRODUCT_FAVORITED: 'Produit favori', PRODUCT_RESTOCKED: 'Produit reapprovisionne',
    SERVICE_VIEWED: 'Service consulte',
    PRODUCT_UNFAVORITED: 'Favori retiré', SERVICE_CREATED: 'Service ajouté', PROMOTION_CREATED: 'Promotion créée',
    BUSINESS_MEDIA_UPDATED: 'Photos mises a jour', DELIVERY_ENABLED: 'Livraison activee', REVIEW_RESPONDED: 'Reponse a un avis',
    ORDER_CREATED: 'Commande créée', ORDER_COMPLETED: 'Commande terminée', ORDER_CANCELLED: 'Commande annulée',
    APPOINTMENT_CREATED: 'Rendez-vous créé', APPOINTMENT_CANCELLED: 'Rendez-vous annulé',
    MESSAGE_RECEIVED: 'Message reçu', REVIEW_CREATED: 'Avis reçu', USER_FOLLOWED_BUSINESS: 'Abonnement',
    USER_UNFOLLOWED_BUSINESS: 'Désabonnement', USER_VISITED_BUSINESS: 'Visite',
  } : {
    BUSINESS_CREATED: 'Business created', BUSINESS_EVENT_CREATED: 'Event published', BUSINESS_EVENT_CANCELLED: 'Event cancelled', BUSINESS_LOCATION_CHANGED: 'Location changed', BUSINESS_HOURS_CHANGED: 'Hours changed',
    PRODUCT_CREATED: 'Product created', PRODUCT_VIEWED: 'Product viewed', PRODUCT_FAVORITED: 'Product favorited', PRODUCT_RESTOCKED: 'Product restocked',
    SERVICE_VIEWED: 'Service viewed',
    PRODUCT_UNFAVORITED: 'Product unfavorited', SERVICE_CREATED: 'Service created', PROMOTION_CREATED: 'Promotion created',
    BUSINESS_MEDIA_UPDATED: 'Photos updated', DELIVERY_ENABLED: 'Delivery enabled', REVIEW_RESPONDED: 'Review reply',
    ORDER_CREATED: 'Order created', ORDER_COMPLETED: 'Order completed', ORDER_CANCELLED: 'Order cancelled',
    APPOINTMENT_CREATED: 'Booking created', APPOINTMENT_CANCELLED: 'Booking cancelled',
    MESSAGE_RECEIVED: 'Message received', REVIEW_CREATED: 'Review received', USER_FOLLOWED_BUSINESS: 'Follow',
    USER_UNFOLLOWED_BUSINESS: 'Unfollow', USER_VISITED_BUSINESS: 'Visit',
  };
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [companies, setCompanies] = useState([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState('');

  const [summary, setSummary] = useState(null);
  const [engagement, setEngagement] = useState(null);
  const [monthlyTrend, setMonthlyTrend] = useState([]);
  const [serverInsights, setServerInsights] = useState([]);
  const [insightSourcesByKey, setInsightSourcesByKey] = useState({});
  const [eventAnalytics, setEventAnalytics] = useState(null);
  const [productAnalytics, setProductAnalytics] = useState(null);
  const [serviceAnalytics, setServiceAnalytics] = useState(null);
  const [notificationAnalytics, setNotificationAnalytics] = useState(null);
  const [insightLoadError, setInsightLoadError] = useState('');
  const [assistantMessages, setAssistantMessages] = useState([]);
  const [assistantConversations, setAssistantConversations] = useState([]);
  const [assistantConversationId, setAssistantConversationId] = useState('');
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantError, setAssistantError] = useState('');
  const [actionProposals, setActionProposals] = useState([]);
  const [proposalDescription, setProposalDescription] = useState('');
  const [proposalBusyId, setProposalBusyId] = useState('');
  const [proposalError, setProposalError] = useState('');

  const selectedCompany = useMemo(
    () => companies.find((c) => String(c._id) === String(selectedCompanyId)) || null,
    [companies, selectedCompanyId]
  );
  const companyVisual = useMemo(() => selectedCompany
    ? getCompanyCategoryVisual(
      selectedCompany.categoryId || selectedCompany.categoryIds?.[0],
      [],
      'Business',
      selectedCompany.designPresetId,
    )
    : null, [selectedCompany]);
  const businessAccent = companyVisual?.accent || COLORS.accent;
  const businessAccentSoft = companyVisual?.background || COLORS.accentSoft;

  useEffect(() => {
    setAssistantMessages([]);
    setAssistantConversations([]);
    setAssistantConversationId('');
    setAssistantInput('');
    setAssistantError('');
  }, [selectedCompanyId]);

  useEffect(() => {
    let active = true;
    if (!selectedCompanyId) return () => { active = false; };
    getBusinessAssistantConversations(selectedCompanyId)
      .then(async (conversations) => {
        if (!active) return;
        setAssistantConversations(conversations);
        if (conversations.length) {
          const latest = await getBusinessAssistantConversation(selectedCompanyId, conversations[0]._id);
          if (!active || !latest) return;
          setAssistantConversationId(String(latest.conversation._id));
          setAssistantMessages(latest.messages.map(({ role, content }) => ({ role, content })));
        }
      })
      .catch(() => {
        if (active) setAssistantError(isFrench ? 'Impossible de charger les conversations.' : 'Unable to load conversations.');
      });
    return () => { active = false; };
  }, [selectedCompanyId, isFrench]);

  const loadAnalytics = useCallback(async (companyId) => {
    try {
      setError('');

      if (!companyId) {
        setSummary(null);
        setEngagement(null);
        setMonthlyTrend([]);
        setServerInsights([]);
        setInsightSourcesByKey({});
        setEventAnalytics(null);
        setProductAnalytics(null);
        setServiceAnalytics(null);
        setNotificationAnalytics(null);
          setActionProposals([]);
          setProposalError('');
        setInsightLoadError('');
        setError(t('analyticsNoCompany'));
        return;
      }

      const [companyRes, insightsData, eventAnalyticsData, productAnalyticsData, serviceAnalyticsData, actionProposalData, notificationAnalyticsData] = await Promise.all([
        api.get(`/companies/${companyId}`),
        getBusinessInsights(companyId, activeLanguage).catch(() => null),
        getBusinessEventAnalytics(companyId, 90).catch(() => null),
        getBusinessProductAnalytics(companyId, 90).catch(() => null),
        getBusinessServiceAnalytics(companyId, 90).catch(() => null),
        getAIActionProposals(companyId).catch(() => []),
        getBusinessNotificationAnalytics(companyId, 30).catch(() => null),
      ]);
      setEventAnalytics(eventAnalyticsData);
      setProductAnalytics(productAnalyticsData);
      setServiceAnalytics(serviceAnalyticsData);
        setActionProposals(actionProposalData);
        setNotificationAnalytics(notificationAnalyticsData);
        setActionProposals([]);
        setNotificationAnalytics(null);
      setServerInsights(Array.isArray(insightsData?.insights) ? insightsData.insights : []);
      setInsightSourcesByKey(Object.fromEntries((insightsData?.sources || []).map((source) => [source.key, source])));
      setInsightLoadError(insightsData ? '' : (activeLanguage === 'fr' ? 'Les recommandations ne sont pas disponibles pour le moment.' : 'Recommendations are unavailable right now.'));

      let appointments = [];
      try {
        // Owner analytics: include all appointments tied to the company.
        const appointmentsRes = await api.get(`/appointments/company/${companyId}`);
        appointments = Array.isArray(appointmentsRes?.data) ? appointmentsRes.data : [];
      } catch (ownerScopeError) {
        const status = ownerScopeError?.response?.status;
        if (status === 403 || status === 404) {
          // Fallback for older data/auth edge cases.
          try {
            const mineRes = await api.get(`/appointments/mine/company/${companyId}`);
            appointments = Array.isArray(mineRes?.data) ? mineRes.data : [];
          } catch (_) {
            appointments = [];
          }
        } else {
          throw ownerScopeError;
        }
      }

      const appointmentSummary = summarizeAppointments(appointments);
      const trend = buildMonthlyTrend(appointments);

      const appreciationSummary = companyRes?.data?.appreciationSummary || {};
      const likes = toNumber(appreciationSummary.likes);
      const dislikes = toNumber(appreciationSummary.dislikes);
      const totalFeedback = toNumber(appreciationSummary.total);
      const averageRating = appreciationSummary.averageRating ?? null;

      const positivity = pct(likes, likes + dislikes);
      const engagementIndex = (
        (appointmentSummary.acceptanceRate * 0.45)
        + (appointmentSummary.completionRate * 0.35)
        + (positivity * 0.20)
      );

      setSummary(appointmentSummary);
      setMonthlyTrend(trend);
      setEngagement({
        totalFeedback,
        likes,
        dislikes,
        averageRating,
        positivity,
        engagementIndex,
      });
    } catch (e) {
      setError(e?.response?.data?.error || e?.message || 'Analytics unavailable');
      setSummary(null);
      setEngagement(null);
      setMonthlyTrend([]);
      setServerInsights([]);
      setInsightSourcesByKey({});
      setEventAnalytics(null);
      setProductAnalytics(null);
      setInsightLoadError('');
    }
  }, [activeLanguage, t]);

  const loadCompanies = useCallback(async () => {
    if (fixedCompanyId) {
      const companyRes = await api.get(`/companies/${fixedCompanyId}`);
      const company = companyRes?.data?.data || companyRes?.data;
      const list = company?._id ? [company] : [];
      setCompanies(list);
      return list;
    }

    const res = await api.get('/companies', { params: { compact: '1' } });
    const list = Array.isArray(res?.data?.data) ? res.data.data : [];

    if (list.length > 0) {
      setCompanies(list);
      return list;
    }

    try {
      const mineRes = await api.get('/companies/me');
      const mine = mineRes?.data;
      if (mine && mine._id) {
        const one = [mine];
        setCompanies(one);
        return one;
      }
    } catch (_) {
      // Keep empty list if fallback fails.
    }

    setCompanies([]);
    return [];
  }, [fixedCompanyId]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const list = await loadCompanies();

        if (!list.length) {
          setSelectedCompanyId('');
          setSummary(null);
          setEngagement(null);
          setMonthlyTrend([]);
          setError('');
          return;
        }

        const firstCompanyId = String(list[0]._id);
        setSelectedCompanyId(firstCompanyId);
        await loadAnalytics(firstCompanyId);
      } catch (e) {
        setError(e?.response?.data?.error || e?.message || 'Analytics unavailable');
      } finally {
        setLoading(false);
      }
    })();
  }, [loadAnalytics, loadCompanies, t]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const list = await loadCompanies();
      if (!list.length) {
        setSelectedCompanyId('');
        setSummary(null);
        setEngagement(null);
        setMonthlyTrend([]);
        setError('');
        return;
      }

      const activeId = selectedCompanyId || String(list?.[0]?._id || '');
      if (activeId) {
        if (!selectedCompanyId) setSelectedCompanyId(activeId);
        await loadAnalytics(activeId);
      }
    } finally {
      setRefreshing(false);
    }
  }, [loadAnalytics, loadCompanies, selectedCompanyId]);

  const onSelectCompany = useCallback(
    async (companyId) => {
      const id = String(companyId || '');
      if (!id || id === selectedCompanyId) return;
      setSelectedCompanyId(id);
      await loadAnalytics(id);
    },
    [loadAnalytics, selectedCompanyId]
  );

  const topKpis = useMemo(() => {
    if (!summary || !engagement) return [];
    return [
      {
        key: 'total',
        label: t('analyticsAppointmentsTotal'),
        value: summary.total,
        tone: businessAccent,
      },
      {
        key: 'acceptance',
        label: t('analyticsAcceptanceRate'),
        value: `${summary.acceptanceRate.toFixed(1)}%`,
        tone: COLORS.success,
      },
      {
        key: 'completion',
        label: t('analyticsCompletionRate'),
        value: `${summary.completionRate.toFixed(1)}%`,
        tone: COLORS.warning,
      },
      {
        key: 'engagement',
        label: t('analyticsEngagementIndex'),
        value: `${engagement.engagementIndex.toFixed(1)}%`,
        tone: businessAccent,
      },
    ];
  }, [summary, engagement, businessAccent, t]);

  const statusBreakdown = useMemo(() => buildStatusBreakdown(summary), [summary]);
  const businessInsights = useMemo(() => serverInsights.map((insight) => ({
    ...insight,
    tone: insight.key === 'acceptance-rate' ? COLORS.danger : insight.key === 'steady-activity' ? COLORS.success : insight.action === 'bookings' ? COLORS.warning : businessAccent,
    actionLabel: insight.action === 'bookings'
      ? (isFrench ? 'Rendez-vous' : 'Bookings')
      : (isFrench ? 'Voir la vitrine' : 'View storefront'),
    sourceLabel: (insight.sourceKeys || [])
      .map((key) => insightSourcesByKey[key])
      .filter(Boolean)
      .map((source) => `${source.label} · ${source.window}`)
      .join(' · '),
  })), [serverInsights, insightSourcesByKey, businessAccent, isFrench]);
  const openInsightDestination = (destination) => {
    const activeCompanyId = selectedCompanyId || fixedCompanyId;
    if (!activeCompanyId) return;
    const routeNames = navigation.getState?.()?.routeNames || [];
    if (destination === 'bookings' && routeNames.includes('Booking')) {
      navigation.navigate('Booking', { companyId: activeCompanyId });
      return;
    }
    if (routeNames.includes('CompanyOverview')) {
      navigation.navigate('CompanyOverview', { companyId: activeCompanyId });
    }
  };
  const createDescriptionProposal = async () => {
    const activeCompanyId = selectedCompanyId || fixedCompanyId;
    const description = proposalDescription.trim();
    if (!activeCompanyId || !description || proposalBusyId) return;
    setProposalBusyId('create');
    setProposalError('');
    try {
      const proposal = await createAIActionProposal(activeCompanyId, { description });
      if (proposal) setActionProposals((current) => [proposal, ...current]);
      setProposalDescription('');
    } catch (requestError) {
      setProposalError(requestError?.response?.data?.error || (isFrench ? 'Impossible de créer la proposition.' : 'Unable to create the proposal.'));
    } finally {
      setProposalBusyId('');
    }
  };
  const useLatestAssistantReply = () => {
    const latestReply = assistantMessages.slice().reverse().find((message) => message.role === 'assistant');
    const description = String(latestReply?.content || '').trim();
    if (!description) return;
    if (description.length > 180) {
      setProposalError(isFrench ? 'Demandez à l’assistant une version plus courte (180 caractères max.).' : 'Ask the assistant for a shorter version (180 characters max.).');
      return;
    }
    setProposalError('');
    setProposalDescription(description);
  };
  const decideDescriptionProposal = async (proposal, decision) => {
    const activeCompanyId = selectedCompanyId || fixedCompanyId;
    if (!activeCompanyId || proposalBusyId) return;
    setProposalBusyId(String(proposal._id));
    setProposalError('');
    try {
      if (decision === 'approve') {
        await approveAIActionProposal(activeCompanyId, proposal._id, proposal.payloadHash);
      } else {
        await rejectAIActionProposal(activeCompanyId, proposal._id, proposal.payloadHash);
      }
      setActionProposals(await getAIActionProposals(activeCompanyId));
    } catch (requestError) {
      setProposalError(requestError?.response?.data?.error || (isFrench ? 'Impossible de traiter cette proposition.' : 'Unable to process this proposal.'));
      setActionProposals(await getAIActionProposals(activeCompanyId).catch(() => actionProposals));
    } finally {
      setProposalBusyId('');
    }
  };
  const sendAssistantMessage = async () => {
    const activeCompanyId = selectedCompanyId || fixedCompanyId;
    const content = assistantInput.trim();
    if (!activeCompanyId || !content || assistantLoading) return;

    const nextMessages = [...assistantMessages, { role: 'user', content }].slice(-8);
    setAssistantMessages(nextMessages);
    setAssistantInput('');
    setAssistantError('');
    setAssistantLoading(true);
    try {
      const result = await askBusinessAssistant({
        companyId: activeCompanyId,
        message: content,
        conversationId: assistantConversationId || undefined,
        language: activeLanguage,
      });
      setAssistantConversationId(String(result.conversationId || ''));
      setAssistantMessages((current) => [...current, { role: 'assistant', content: result.answer }].slice(-8));
      setAssistantConversations(await getBusinessAssistantConversations(activeCompanyId));
    } catch (requestError) {
      setAssistantError(
        requestError?.response?.data?.error || (isFrench ? 'Impossible de répondre pour le moment.' : 'Unable to get an answer right now.')
      );
    } finally {
      setAssistantLoading(false);
    }
  };
  const startAssistantConversation = () => {
    setAssistantConversationId('');
    setAssistantMessages([]);
    setAssistantError('');
  };
  const openAssistantConversation = async (conversationId) => {
    const activeCompanyId = selectedCompanyId || fixedCompanyId;
    if (!activeCompanyId || assistantLoading) return;
    setAssistantLoading(true);
    setAssistantError('');
    try {
      const result = await getBusinessAssistantConversation(activeCompanyId, conversationId);
      if (!result) return;
      setAssistantConversationId(String(result.conversation._id));
      setAssistantMessages(result.messages.map(({ role, content }) => ({ role, content })));
    } catch (requestError) {
      setAssistantError(requestError?.response?.data?.error || (isFrench ? 'Impossible de charger cette conversation.' : 'Unable to load this conversation.'));
    } finally {
      setAssistantLoading(false);
    }
  };
  const removeAssistantConversation = async () => {
    const activeCompanyId = selectedCompanyId || fixedCompanyId;
    if (!activeCompanyId || !assistantConversationId || assistantLoading) return;
    setAssistantLoading(true);
    try {
      await deleteBusinessAssistantConversation(activeCompanyId, assistantConversationId);
      setAssistantConversations((current) => current.filter((item) => String(item._id) !== assistantConversationId));
      startAssistantConversation();
    } catch (requestError) {
      setAssistantError(requestError?.response?.data?.error || (isFrench ? 'Impossible de supprimer cette conversation.' : 'Unable to delete this conversation.'));
    } finally {
      setAssistantLoading(false);
    }
  };
  const trendMax = useMemo(
    () => Math.max(...monthlyTrend.map((x) => x.value), 1),
    [monthlyTrend]
  );
  const trendChart = useMemo(() => {
    if (!monthlyTrend.length) return null;

    const width = 320;
    const height = 180;
    const paddingLeft = 20;
    const paddingRight = 16;
    const paddingTop = 20;
    const paddingBottom = 30;
    const plotWidth = width - paddingLeft - paddingRight;
    const plotHeight = height - paddingTop - paddingBottom;
    const maxValue = Math.max(trendMax, 1);

    const stepX = monthlyTrend.length > 1 ? plotWidth / (monthlyTrend.length - 1) : plotWidth;

    const points = monthlyTrend.map((item, index) => {
      const valueRatio = clamp(item.value / maxValue, 0, 1);
      return {
        ...item,
        x: paddingLeft + index * stepX,
        y: paddingTop + (1 - valueRatio) * plotHeight,
      };
    });

    const linePath = createSmoothPath(points);
    const areaPath = points.length
      ? `${linePath} L ${points[points.length - 1].x} ${height - paddingBottom} L ${points[0].x} ${height - paddingBottom} Z`
      : '';

    return {
      width,
      height,
      paddingLeft,
      paddingBottom,
      linePath,
      areaPath,
      points,
      maxValue,
    };
  }, [monthlyTrend, trendMax]);

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={COLORS.accent} />
        <Text style={styles.loadingText}>{t('analyticsLoading')}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>{t('analyticsTitle')}</Text>
            <Text style={styles.subtitle}>{t('analyticsSubtitle')}</Text>
            {selectedCompany ? (
              <Text style={[styles.companyName, { color: businessAccent }]}>{selectedCompany.name}</Text>
            ) : null}
          </View>
          <TouchableOpacity style={[styles.refreshBtn, { backgroundColor: businessAccentSoft }]} onPress={onRefresh} activeOpacity={0.8}>
            <Text style={[styles.refreshText, { color: businessAccent }]}>{t('analyticsRefresh')}</Text>
          </TouchableOpacity>
        </View>

        {!fixedCompanyId && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t('analyticsByCompany')}</Text>
            <FlatList
              horizontal
              data={companies}
              keyExtractor={(item) => String(item._id)}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.companyList}
              renderItem={({ item }) => {
                const active = String(item._id) === String(selectedCompanyId);
                return (
                  <TouchableOpacity
                    style={[styles.companyChip, active && { backgroundColor: businessAccentSoft, borderColor: companyVisual?.shape || businessAccent }]}
                    activeOpacity={0.8}
                    onPress={() => onSelectCompany(item._id)}
                  >
                    <Text style={[styles.companyChipText, active && { color: businessAccent }]}>
                      {item.name}
                    </Text>
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={<Text style={styles.emptyText}>{t('analyticsNoCompanyList')}</Text>}
            />
          </View>
        )}

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        {!summary ? (
          <View style={styles.card}>
            <Text style={styles.emptyText}>{t('analyticsNoData')}</Text>
          </View>
        ) : (
          <>
            <View style={styles.grid}>
              {topKpis.map((kpi) => (
                <View key={kpi.key} style={styles.kpiCard}>
                  <Text style={styles.kpiLabel}>{kpi.label}</Text>
                  <Text style={[styles.kpiValue, { color: kpi.tone }]}>{kpi.value}</Text>
                </View>
              ))}
            </View>

            {eventAnalytics ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{isFrench ? 'Activité GoOn · 90 jours' : 'GoOn activity · 90 days'}</Text>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{isFrench ? 'Événements suivis' : 'Events tracked'}</Text>
                  <Text style={styles.metricValue}>{eventAnalytics.total || 0}</Text>
                </View>
                {(eventAnalytics.byType || []).slice(0, 8).map((item) => (
                  <View key={item.eventType} style={styles.rowBetween}>
                    <Text style={styles.metricLabel}>{eventTypeLabels[item.eventType] || item.eventType}</Text>
                    <Text style={styles.metricValue}>{item.count}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {Array.isArray(productAnalytics?.data) && productAnalytics.data.length ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{isFrench ? 'Produits · vues et ventes' : 'Products · views and sales'}</Text>
                {productAnalytics.data.slice(0, 8).map((item) => (
                  <View key={item.productId} style={styles.rowBetween}>
                    <Text style={[styles.metricLabel, { flex: 1 }]} numberOfLines={1}>{item.name || item.productId}</Text>
                    <Text style={styles.metricValue}>
                      {item.views || 0}{isFrench ? ' vues' : ' views'}
                      {Number.isFinite(item.unitsSold) ? ` · ${item.unitsSold}${isFrench ? ' vendus' : ' sold'}` : ''}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {Array.isArray(serviceAnalytics?.data) && serviceAnalytics.data.length ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{isFrench ? 'Services · consultations' : 'Services · views'}</Text>
                {serviceAnalytics.data.slice(0, 8).map((item) => (
                  <View key={item.serviceId} style={styles.rowBetween}>
                    <Text style={[styles.metricLabel, { flex: 1 }]} numberOfLines={1}>{item.name || item.serviceId}</Text>
                    <Text style={styles.metricValue}>{item.views || 0}{isFrench ? ' vues' : ' views'}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {notificationAnalytics?.totals ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{isFrench ? 'Notifications · 30 jours' : 'Notifications · 30 days'}</Text>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{isFrench ? 'Créées' : 'Created'}</Text>
                  <Text style={styles.metricValue}>{notificationAnalytics.totals.created || 0}</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{isFrench ? 'Envoyées' : 'Sent'}</Text>
                  <Text style={styles.metricValue}>{notificationAnalytics.totals.sent || 0}</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{isFrench ? 'Ouvertes' : 'Opened'}</Text>
                  <Text style={styles.metricValue}>{notificationAnalytics.totals.opened || 0}</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{isFrench ? 'Masquées' : 'Dismissed'}</Text>
                  <Text style={styles.metricValue}>{notificationAnalytics.totals.dismissed || 0}</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{isFrench ? 'Destinations demandées' : 'Destination requests'}</Text>
                  <Text style={styles.metricValue}>{notificationAnalytics.totals.destinationRequested || 0}</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{isFrench ? 'Actions attribuées' : 'Attributed actions'}</Text>
                  <Text style={styles.metricValue}>{notificationAnalytics.totals.actionCompleted || 0}</Text>
                </View>
                {Object.entries(notificationAnalytics.actions || {}).map(([actionType, count]) => (
                  <View key={actionType} style={styles.rowBetween}>
                    <Text style={[styles.metricLabel, { paddingLeft: 12 }]}>{isFrench
                      ? ({ follow: 'Suivis', favorite: 'Favoris', booking: 'Réservations', order: 'Commandes', order_completed: 'Commandes terminées', message: 'Messages' }[actionType] || actionType)
                      : ({ follow: 'Follows', favorite: 'Favorites', booking: 'Bookings', order: 'Orders', order_completed: 'Completed orders', message: 'Messages' }[actionType] || actionType)}</Text>
                    <Text style={styles.metricValue}>{count}</Text>
                  </View>
                ))}
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{isFrench ? 'Échecs push' : 'Push failures'}</Text>
                  <Text style={styles.metricValue}>{notificationAnalytics.totals.failed || 0}</Text>
                </View>
              </View>
            ) : null}

            <View style={styles.insightsCard}>
              {businessInsights.length > 0 ? (
                <>
                <View style={styles.insightsHeader}>
                  <View style={[styles.insightsIcon, { backgroundColor: businessAccentSoft }]}><Sparkles size={17} color={businessAccent} /></View>
                  <View style={styles.insightsHeading}>
                    <Text style={styles.insightsTitle}>{isFrench ? 'Assistant GoOn' : 'GoOn Assistant'}</Text>
                    <Text style={styles.insightsSubtitle}>
                      {isFrench ? 'Pistes basées sur vos rendez-vous et avis' : 'Suggestions based on your bookings and reviews'}
                    </Text>
                  </View>
                </View>
                {businessInsights.map((insight) => (
                  <View key={insight.key} style={styles.insightRow}>
                    <View style={[styles.insightDot, { backgroundColor: insight.tone }]} />
                    <View style={styles.insightCopy}>
                      <Text style={styles.insightTitle}>{insight.title}</Text>
                      <Text style={styles.insightBody}>{insight.body}</Text>
                      {insight.sourceLabel ? <Text style={styles.insightSource}>Source : {insight.sourceLabel}</Text> : null}
                    </View>
                    <TouchableOpacity
                      style={styles.insightAction}
                      onPress={() => openInsightDestination(insight.action)}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.insightActionText, { color: insight.tone }]}>{insight.actionLabel}</Text>
                      <ArrowUpRight size={14} color={insight.tone} />
                    </TouchableOpacity>
                  </View>
                ))}
                </>
              ) : null}
                {insightLoadError ? <Text style={styles.insightLoadError}>{insightLoadError}</Text> : null}
                <View style={styles.assistantChat}>
                  <View style={styles.assistantHistoryRow}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assistantHistoryList}>
                      {assistantConversations.map((conversation) => (
                        <TouchableOpacity
                          key={String(conversation._id)}
                          style={[styles.assistantHistoryChip, String(conversation._id) === assistantConversationId && { borderColor: businessAccent, backgroundColor: businessAccentSoft }]}
                          onPress={() => openAssistantConversation(String(conversation._id))}
                          disabled={assistantLoading}
                          accessibilityRole="button"
                        >
                          <Text style={styles.assistantHistoryText} numberOfLines={1}>{conversation.title}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                    <TouchableOpacity style={styles.assistantHistoryAction} onPress={startAssistantConversation} disabled={assistantLoading} accessibilityRole="button" accessibilityLabel={isFrench ? 'Nouvelle conversation' : 'New conversation'}>
                      <Plus size={16} color={businessAccent} />
                    </TouchableOpacity>
                    {assistantConversationId ? (
                      <TouchableOpacity style={styles.assistantHistoryAction} onPress={removeAssistantConversation} disabled={assistantLoading} accessibilityRole="button" accessibilityLabel={isFrench ? 'Supprimer la conversation' : 'Delete conversation'}>
                        <Trash2 size={15} color={COLORS.danger} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  {assistantMessages.length === 0 ? (
                    <Text style={styles.assistantPrompt}>
                      {isFrench
                        ? 'Demande un conseil sur tes rendez-vous, tes avis ou tes services.'
                        : 'Ask about your bookings, reviews, or services.'}
                    </Text>
                  ) : (
                    <View style={styles.assistantTranscript}>
                      {assistantMessages.map((message, index) => (
                        <View
                          key={`${message.role}-${index}`}
                          style={[
                            styles.assistantBubble,
                            message.role === 'user'
                              ? [styles.assistantUserBubble, { backgroundColor: businessAccentSoft }]
                              : styles.assistantReplyBubble,
                          ]}
                        >
                          <Text style={styles.assistantBubbleText}>{message.content}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                  {assistantError ? <Text style={styles.assistantError}>{assistantError}</Text> : null}
                  <View style={styles.assistantComposer}>
                    <TextInput
                      value={assistantInput}
                      onChangeText={setAssistantInput}
                      onSubmitEditing={sendAssistantMessage}
                      placeholder={isFrench ? 'Pose une question sur ton activité' : 'Ask a question about your business'}
                      placeholderTextColor={COLORS.muted}
                      style={styles.assistantInput}
                      accessibilityLabel={isFrench ? 'Question à l’assistant GoOn' : 'Question for GoOn Assistant'}
                      returnKeyType="send"
                      maxLength={1000}
                    />
                    <TouchableOpacity
                      style={[styles.assistantSend, { backgroundColor: businessAccent }, assistantLoading && styles.assistantSendDisabled]}
                      onPress={sendAssistantMessage}
                      disabled={assistantLoading || !assistantInput.trim()}
                      accessibilityRole="button"
                      accessibilityLabel={isFrench ? 'Envoyer la question' : 'Send question'}
                    >
                      {assistantLoading
                        ? <ActivityIndicator size="small" color="#FFFFFF" />
                        : <Send size={15} color="#FFFFFF" />}
                    </TouchableOpacity>
                  </View>
                  <View style={styles.actionProposalSection}>
                    <Text style={styles.proposalTitle}>{isFrench ? 'Préparer une description' : 'Prepare a description'}</Text>
                    {assistantMessages.some((message) => message.role === 'assistant') ? (
                      <TouchableOpacity style={styles.proposalSeedButton} onPress={useLatestAssistantReply} accessibilityRole="button">
                        <Sparkles size={13} color={businessAccent} />
                        <Text style={[styles.proposalSeedText, { color: businessAccent }]}>{isFrench ? 'Utiliser la dernière réponse' : 'Use the latest answer'}</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TextInput
                      value={proposalDescription}
                      onChangeText={setProposalDescription}
                      placeholder={isFrench ? 'Nouvelle description (180 caractères max.)' : 'New description (180 characters max.)'}
                      placeholderTextColor={COLORS.muted}
                      style={styles.proposalInput}
                      accessibilityLabel={isFrench ? 'Nouvelle description proposée' : 'Proposed new description'}
                      maxLength={180}
                      multiline
                    />
                    <TouchableOpacity
                      style={[styles.proposalCreateButton, { backgroundColor: businessAccent }, proposalBusyId && styles.assistantSendDisabled]}
                      onPress={createDescriptionProposal}
                      disabled={Boolean(proposalBusyId) || !proposalDescription.trim()}
                      accessibilityRole="button"
                    >
                      {proposalBusyId === 'create' ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.proposalCreateText}>{isFrench ? 'Soumettre à validation' : 'Submit for approval'}</Text>}
                    </TouchableOpacity>
                    {proposalError ? <Text style={styles.assistantError}>{proposalError}</Text> : null}
                    {actionProposals.filter((item) => item.status === 'pending').map((proposal) => (
                      <View key={String(proposal._id)} style={styles.proposalItem}>
                        <Text style={styles.proposalLabel}>{isFrench ? 'Description actuelle' : 'Current description'}</Text>
                        <Text style={styles.proposalCopy}>{proposal.baseDescription || (isFrench ? 'Vide' : 'Empty')}</Text>
                        <Text style={styles.proposalLabel}>{isFrench ? 'Proposition' : 'Proposed'}</Text>
                        <Text style={styles.proposalCopy}>{proposal.payload?.description}</Text>
                        <View style={styles.proposalActions}>
                          <TouchableOpacity
                            style={[styles.proposalDecision, { borderColor: '#2F7A4F' }]}
                            onPress={() => decideDescriptionProposal(proposal, 'approve')}
                            disabled={Boolean(proposalBusyId)}
                            accessibilityRole="button"
                            accessibilityLabel={isFrench ? 'Approuver la description' : 'Approve description'}
                          >
                            {proposalBusyId === String(proposal._id) ? <ActivityIndicator size="small" color="#2F7A4F" /> : <Check size={15} color="#2F7A4F" />}
                            <Text style={[styles.proposalDecisionText, { color: '#2F7A4F' }]}>{isFrench ? 'Approuver' : 'Approve'}</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.proposalDecision, { borderColor: COLORS.border }]}
                            onPress={() => decideDescriptionProposal(proposal, 'reject')}
                            disabled={Boolean(proposalBusyId)}
                            accessibilityRole="button"
                            accessibilityLabel={isFrench ? 'Refuser la description' : 'Reject description'}
                          >
                            <X size={15} color={COLORS.muted} />
                            <Text style={styles.proposalDecisionText}>{isFrench ? 'Refuser' : 'Reject'}</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>{t('analyticsAppointmentsPerformance')}</Text>
              <View style={styles.rowBetween}>
                <Text style={styles.metricLabel}>{t('pending')}</Text>
                <Text style={styles.metricValue}>{summary.pending}</Text>
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.metricLabel}>{t('accepted')}</Text>
                <Text style={styles.metricValue}>{summary.accepted}</Text>
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.metricLabel}>{t('completed')}</Text>
                <Text style={styles.metricValue}>{summary.completed}</Text>
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.metricLabel}>{t('rejected')}</Text>
                <Text style={styles.metricValue}>{summary.rejected}</Text>
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.metricLabel}>{t('cancelled')}</Text>
                <Text style={styles.metricValue}>{summary.cancelled}</Text>
              </View>

              {statusBreakdown.length ? (
                <View style={styles.statusChartWrap}>
                  {statusBreakdown.map((item) => (
                    <View key={item.key} style={styles.statusRow}>
                      <View style={styles.statusRowHead}>
                        <View style={[styles.statusDot, { backgroundColor: item.color }]} />
                        <Text style={styles.statusLabel}>{item.label}</Text>
                      </View>
                      <Text style={styles.statusMeta}>{item.value} ({item.pct.toFixed(0)}%)</Text>
                      <View style={styles.statusTrack}>
                        <View
                          style={[
                            styles.statusFill,
                            {
                              width: `${Math.max(item.pct, 3)}%`,
                              backgroundColor: item.color,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>{t('analyticsTrend')}</Text>
              {trendChart ? (
                <View style={styles.curveChartCard}>
                  <Svg width="100%" height={trendChart.height} viewBox={`0 0 ${trendChart.width} ${trendChart.height}`}>
                    <Line
                      x1={trendChart.paddingLeft}
                      y1={trendChart.height - trendChart.paddingBottom}
                      x2={trendChart.width - 10}
                      y2={trendChart.height - trendChart.paddingBottom}
                      stroke="#D7E0EC"
                      strokeWidth={1}
                    />
                    <Path d={trendChart.areaPath} fill={companyVisual?.shape || 'rgba(124, 58, 237, 0.12)'} fillOpacity={0.62} />
                    <Path d={trendChart.linePath} fill="none" stroke={businessAccent} strokeWidth={3} />

                    {trendChart.points.map((point) => (
                      <Circle
                        key={`dot-${point.key}`}
                        cx={point.x}
                        cy={point.y}
                        r={3.5}
                        fill="#FFFFFF"
                        stroke={businessAccent}
                        strokeWidth={2}
                      />
                    ))}

                    {trendChart.points.map((point) => (
                      <SvgText
                        key={`label-${point.key}`}
                        x={point.x}
                        y={trendChart.height - 10}
                        fontSize="11"
                        fill="#64748B"
                        textAnchor="middle"
                      >
                        {point.label}
                      </SvgText>
                    ))}

                    {trendChart.points.map((point) => (
                      <SvgText
                        key={`value-${point.key}`}
                        x={point.x}
                        y={point.y - 8}
                        fontSize="10"
                        fill="#334155"
                        fontWeight="700"
                        textAnchor="middle"
                      >
                        {point.value}
                      </SvgText>
                    ))}
                  </Svg>
                </View>
              ) : (
                <Text style={styles.emptyText}>{t('analyticsNoData')}</Text>
              )}
            </View>

            {engagement ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{t('analyticsEngagementReport')}</Text>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{t('analyticsClientFeedback')}</Text>
                  <Text style={styles.metricValue}>{engagement.totalFeedback}</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{t('analyticsAverageRating')}</Text>
                  <Text style={styles.metricValue}>
                    {engagement.averageRating !== null ? `${engagement.averageRating}/5` : '--'}
                  </Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{t('analyticsPositivity')}</Text>
                  <Text style={styles.metricValue}>{engagement.positivity.toFixed(1)}%</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{t('analyticsLikes')}</Text>
                  <Text style={styles.metricValue}>{engagement.likes}</Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={styles.metricLabel}>{t('analyticsDislikes')}</Text>
                  <Text style={styles.metricValue}>{engagement.dislikes}</Text>
                </View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 28,
    gap: 12,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
  },
  loadingText: {
    marginTop: 8,
    color: COLORS.muted,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    color: COLORS.title,
    fontSize: 24,
    fontWeight: '800',
  },
  subtitle: {
    marginTop: 4,
    color: COLORS.muted,
    fontSize: 13,
  },
  companyName: {
    marginTop: 8,
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  refreshBtn: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  refreshText: {
    color: COLORS.accent,
    fontWeight: '700',
    fontSize: 12,
  },
  errorText: {
    color: COLORS.danger,
    fontWeight: '600',
  },
  emptyText: {
    color: COLORS.muted,
    textAlign: 'center',
  },
  companyList: {
    paddingTop: 4,
    paddingBottom: 2,
    gap: 8,
  },
  companyChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    marginRight: 8,
  },
  companyChipActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: '#93C5FD',
  },
  companyChipText: {
    color: COLORS.body,
    fontWeight: '600',
  },
  companyChipTextActive: {
    color: COLORS.accent,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -6,
  },
  kpiCard: {
    width: '50%',
    paddingHorizontal: 6,
    marginBottom: 10,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
  },
  insightsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C9DDED',
    padding: 14,
  },
  insightsHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  insightsIcon: { width: 34, height: 34, borderRadius: 9, backgroundColor: '#E8F3F6', alignItems: 'center', justifyContent: 'center' },
  insightsHeading: { flex: 1 },
  insightsTitle: { color: COLORS.title, fontSize: 15, fontWeight: '800' },
  insightsSubtitle: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  insightRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11, borderTopWidth: 1, borderTopColor: '#EEF2F6' },
  insightDot: { width: 8, height: 8, borderRadius: 4, alignSelf: 'flex-start', marginTop: 5 },
  insightCopy: { flex: 1 },
  insightTitle: { color: COLORS.title, fontSize: 12, fontWeight: '800' },
  insightBody: { color: COLORS.body, fontSize: 11, lineHeight: 16, marginTop: 3 },
  insightSource: { color: COLORS.slate, fontSize: 9, lineHeight: 13, marginTop: 4 },
  insightLoadError: { color: COLORS.muted, fontSize: 10, lineHeight: 15, marginTop: 4 },
  insightAction: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 8 },
  insightActionText: { fontSize: 10, fontWeight: '800' },
  assistantChat: { marginTop: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#EEF2F6' },
  assistantHistoryRow: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  assistantHistoryList: { alignItems: 'center', gap: 6 },
  assistantHistoryChip: { maxWidth: 150, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FFFFFF' },
  assistantHistoryText: { color: COLORS.body, fontSize: 10 },
  assistantHistoryAction: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FFFFFF' },
  assistantPrompt: { color: COLORS.muted, fontSize: 11, lineHeight: 16, marginBottom: 8 },
  assistantTranscript: { gap: 7, marginBottom: 10 },
  assistantBubble: { maxWidth: '90%', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
  assistantUserBubble: { alignSelf: 'flex-end' },
  assistantReplyBubble: { alignSelf: 'flex-start', backgroundColor: '#F3F6F8' },
  assistantBubbleText: { color: COLORS.title, fontSize: 11, lineHeight: 16 },
  assistantError: { color: COLORS.danger, fontSize: 11, marginBottom: 8 },
  assistantComposer: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  assistantInput: { flex: 1, minHeight: 42, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FFFFFF', color: COLORS.title, fontSize: 12, paddingHorizontal: 11, paddingVertical: 8 },
  assistantSend: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  assistantSendDisabled: { opacity: 0.55 },
  actionProposalSection: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#EEF2F6' },
  proposalTitle: { color: COLORS.title, fontSize: 12, fontWeight: '800', marginBottom: 7 },
  proposalSeedButton: { minHeight: 34, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginBottom: 7 },
  proposalSeedText: { fontSize: 10, fontWeight: '800' },
  proposalInput: { minHeight: 68, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FFFFFF', color: COLORS.title, fontSize: 12, lineHeight: 17, paddingHorizontal: 10, paddingVertical: 8, textAlignVertical: 'top' },
  proposalCreateButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8, marginTop: 8, paddingHorizontal: 12 },
  proposalCreateText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  proposalItem: { marginTop: 10, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FFFFFF' },
  proposalLabel: { color: COLORS.muted, fontSize: 9, fontWeight: '800', textTransform: 'uppercase', marginTop: 4 },
  proposalCopy: { color: COLORS.title, fontSize: 11, lineHeight: 16, marginTop: 3 },
  proposalActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  proposalDecision: { minHeight: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 9 },
  proposalDecisionText: { color: COLORS.body, fontSize: 10, fontWeight: '800' },
  kpiLabel: {
    color: COLORS.muted,
    fontSize: 12,
    marginBottom: 6,
  },
  kpiValue: {
    color: COLORS.title,
    fontSize: 24,
    fontWeight: '800',
  },
  sectionTitle: {
    color: COLORS.title,
    fontWeight: '800',
    fontSize: 15,
    marginBottom: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  metricLabel: {
    color: COLORS.body,
    fontSize: 14,
  },
  metricValue: {
    color: COLORS.title,
    fontSize: 14,
    fontWeight: '700',
  },
  statusChartWrap: {
    marginTop: 12,
    gap: 10,
  },
  statusRow: {
    gap: 6,
  },
  statusRowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 99,
  },
  statusLabel: {
    color: COLORS.body,
    fontSize: 13,
    fontWeight: '600',
  },
  statusMeta: {
    color: COLORS.slate,
    fontSize: 12,
  },
  statusTrack: {
    width: '100%',
    height: 8,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  statusFill: {
    height: 8,
    borderRadius: 999,
  },
  curveChartCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFF',
    paddingVertical: 8,
    paddingHorizontal: 4,
    overflow: 'hidden',
  },
});
