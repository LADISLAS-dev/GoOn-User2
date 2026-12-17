import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import {
  Briefcase,
  CalendarDays,
  Camera,
  Check,
  ChevronLeft,
  Clock,
  Copy,
  Info,
  Languages,
  Lock,
  Mail,
  Megaphone,
  MessageCircle,
  RefreshCw,
  Sparkles,
  Star,
  ThumbsUp,
} from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import {
  generateAiReviewReply,
  getAiBusinessSuggestions,
  getAiRequestsSummary,
  getCompanyById,
  getWeeklyCampaignPlan,
  translateAiTexts,
} from '../services/api';

const TABS = [
  { key: 'reviews', Icon: Star },
  { key: 'requests', Icon: CalendarDays },
  { key: 'pricing', Icon: Clock },
  { key: 'translate', Icon: Languages },
  { key: 'campaign', Icon: Megaphone },
];

const TARGET_LANGUAGES = ['fr', 'en', 'es', 'pt'];

const CHANNEL_ICONS = {
  instagram: Camera,
  facebook: ThumbsUp,
  whatsapp: MessageCircle,
  linkedin: Briefcase,
  email: Mail,
};

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

function formatMoney(amount, currency, locale) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '';
  const code = String(currency || 'USD').toUpperCase();
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(amount);
  } catch (_) {
    return `${amount.toLocaleString(locale)} ${code}`;
  }
}

function formatDate(value, locale) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function ProAIStudioScreen({ route, navigation }) {
  const companyId = String(route?.params?.companyId || '').trim();
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const isFrench = activeLanguage === 'fr';
  const locale = isFrench ? 'fr-FR' : 'en-US';

  const [activeTab, setActiveTab] = useState('reviews');
  const [copiedKey, setCopiedKey] = useState('');
  const [error, setError] = useState('');

  // Reviews
  const [company, setCompany] = useState(null);
  const [companyLoading, setCompanyLoading] = useState(true);
  const [replyLoadingId, setReplyLoadingId] = useState('');
  const [replyError, setReplyError] = useState('');
  const [replies, setReplies] = useState({});

  // Requests summary
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestsData, setRequestsData] = useState(null);
  const [requestsError, setRequestsError] = useState('');

  // Pricing & hours
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingData, setPricingData] = useState(null);
  const [pricingError, setPricingError] = useState('');

  // Translate
  const [translateText, setTranslateText] = useState('');
  const [targetLanguage, setTargetLanguage] = useState('en');
  const [translateLoading, setTranslateLoading] = useState(false);
  const [translation, setTranslation] = useState('');
  const [translateError, setTranslateError] = useState('');

  // Campaign plan
  const [campaignLoading, setCampaignLoading] = useState(false);
  const [campaignIdeas, setCampaignIdeas] = useState(null);
  const [campaignError, setCampaignError] = useState('');

  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const copy = isFrench
    ? {
        title: 'GoOn AI',
        subtitle: 'Ton studio IA : réponses, résumés, prix, traductions et campagnes.',
        privateLabel: 'Brouillons privés',
        back: 'Retour',
        retry: 'Réessayer',
        copy: 'Copier',
        copied: 'Copié',
        loading: 'Chargement…',
        draftNote: 'Rien n’est publié ni appliqué automatiquement. Relis toujours avant d’utiliser.',
        tabs: {
          reviews: 'Avis',
          requests: 'Demandes',
          pricing: 'Prix & horaires',
          translate: 'Traduire',
          campaign: 'Campagne',
        },
        reviews: {
          intro: 'Réponds à tes avis clients avec une proposition professionnelle.',
          emptyTitle: 'Aucun avis pour le moment',
          empty: 'Les avis de tes clients apparaîtront ici.',
          loadError: 'Impossible de charger les avis de l’entreprise.',
          noComment: 'Avis sans commentaire',
          existingReply: 'Réponse déjà publiée',
          generate: 'Proposer une réponse IA',
          generating: 'Rédaction…',
          draftLabel: 'Ta réponse (modifiable)',
          publishNote: 'Brouillon : copie-le ou utilise-le pour répondre à l’avis.',
          error: 'Impossible de proposer une réponse. Réessayez.',
          anonymous: 'Client',
        },
        requests: {
          intro: 'Résume les réservations et commandes en attente pour agir plus vite.',
          action: 'Résumer les demandes en attente',
          loading: 'Analyse des demandes…',
          countAppointments: 'RDV en attente',
          countOrders: 'Commandes à traiter',
          emptyTitle: 'Rien en attente',
          empty: 'Aucune réservation ni commande en attente pour le moment.',
          high: 'Prioritaire',
          normal: 'À traiter',
          appointment: 'Rendez-vous',
          order: 'Commande',
          nextAction: 'Action suivante',
          error: 'Impossible de résumer les demandes. Réessayez.',
        },
        pricing: {
          intro: 'Obtiens une première grille de prix et des horaires adaptés à ton activité.',
          action: 'Suggérer prix et horaires',
          loading: 'Préparation des suggestions…',
          servicesTitle: 'Services suggérés',
          hoursTitle: 'Horaires suggérés',
          tipsTitle: 'Conseils',
          noPrice: 'Prix à définir',
          noDuration: 'Durée libre',
          closed: 'Fermé',
          open: 'Ouvert',
          note: 'Suggestions à vérifier : rien n’est appliqué automatiquement à ta fiche.',
          emptyTitle: 'Aucune suggestion',
          empty: 'Relance l’outil pour obtenir des propositions.',
          error: 'Impossible de générer les suggestions. Réessayez.',
        },
        translate: {
          intro: 'Traduis une description, un message ou un service dans une autre langue.',
          label: 'Texte à traduire',
          placeholder: 'Écris ou colle ton texte ici…',
          targetLabel: 'Langue cible',
          action: 'Traduire',
          loading: 'Traduction…',
          resultTitle: 'Traduction',
          emptyError: 'Écris un texte à traduire.',
          error: 'Impossible de traduire ce texte. Réessayez.',
        },
        campaign: {
          intro: 'Trois idées de campagne prêtes à relire pour la semaine.',
          action: 'Idées pour la semaine',
          loading: 'Préparation des idées…',
          emptyTitle: 'Aucune idée de campagne',
          empty: 'Relance l’outil pour obtenir des idées.',
          audience: 'Audience',
          objective: 'Objectif',
          error: 'Impossible de préparer les idées de campagne. Réessayez.',
          channels: { instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', email: 'E-mail' },
        },
        languages: { fr: 'Français', en: 'English', es: 'Español', pt: 'Português' },
        weekdays: {
          monday: 'Lundi', tuesday: 'Mardi', wednesday: 'Mercredi', thursday: 'Jeudi',
          friday: 'Vendredi', saturday: 'Samedi', sunday: 'Dimanche',
        },
        errors: { default: 'Une erreur est survenue. Réessayez.' },
      }
    : {
        title: 'GoOn AI',
        subtitle: 'Your AI studio: replies, summaries, pricing, translations and campaigns.',
        privateLabel: 'Private drafts',
        back: 'Back',
        retry: 'Retry',
        copy: 'Copy',
        copied: 'Copied',
        loading: 'Loading…',
        draftNote: 'Nothing is published or applied automatically. Always review before use.',
        tabs: {
          reviews: 'Reviews',
          requests: 'Requests',
          pricing: 'Pricing & hours',
          translate: 'Translate',
          campaign: 'Campaign',
        },
        reviews: {
          intro: 'Reply to customer reviews with a professional proposal.',
          emptyTitle: 'No review yet',
          empty: 'Customer reviews will appear here.',
          loadError: 'Unable to load business reviews.',
          noComment: 'Review without comment',
          existingReply: 'Published reply',
          generate: 'Suggest an AI reply',
          generating: 'Writing…',
          draftLabel: 'Your reply (editable)',
          publishNote: 'Draft: copy it or use it to answer the review.',
          error: 'Unable to suggest a reply. Try again.',
          anonymous: 'Customer',
        },
        requests: {
          intro: 'Summarize pending bookings and orders so you can act faster.',
          action: 'Summarize pending requests',
          loading: 'Analyzing requests…',
          countAppointments: 'Pending bookings',
          countOrders: 'Orders to handle',
          emptyTitle: 'Nothing pending',
          empty: 'No pending booking or order for now.',
          high: 'High priority',
          normal: 'To handle',
          appointment: 'Booking',
          order: 'Order',
          nextAction: 'Next action',
          error: 'Unable to summarize requests. Try again.',
        },
        pricing: {
          intro: 'Get a starting price list and opening hours tailored to your business.',
          action: 'Suggest pricing and hours',
          loading: 'Preparing suggestions…',
          servicesTitle: 'Suggested services',
          hoursTitle: 'Suggested hours',
          tipsTitle: 'Tips',
          noPrice: 'Price to define',
          noDuration: 'Flexible duration',
          closed: 'Closed',
          open: 'Open',
          note: 'Suggestions to review: nothing is applied to your profile automatically.',
          emptyTitle: 'No suggestion',
          empty: 'Run the tool again to get proposals.',
          error: 'Unable to generate suggestions. Try again.',
        },
        translate: {
          intro: 'Translate a description, message or service into another language.',
          label: 'Text to translate',
          placeholder: 'Write or paste your text here…',
          targetLabel: 'Target language',
          action: 'Translate',
          loading: 'Translating…',
          resultTitle: 'Translation',
          emptyError: 'Write a text to translate.',
          error: 'Unable to translate this text. Try again.',
        },
        campaign: {
          intro: 'Three campaign ideas ready to review for the week.',
          action: 'Ideas for the week',
          loading: 'Preparing ideas…',
          emptyTitle: 'No campaign idea',
          empty: 'Run the tool again to get ideas.',
          audience: 'Audience',
          objective: 'Objective',
          error: 'Unable to prepare campaign ideas. Try again.',
          channels: { instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', email: 'Email' },
        },
        languages: { fr: 'Français', en: 'English', es: 'Español', pt: 'Português' },
        weekdays: {
          monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday',
          friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
        },
        errors: { default: 'Something went wrong. Try again.' },
      };

  const loadCompany = useCallback(async () => {
    if (!companyId) {
      setCompanyLoading(false);
      setError(copy.reviews.loadError);
      return;
    }
    setCompanyLoading(true);
    setError('');
    try {
      const data = await getCompanyById(companyId);
      setCompany(data || null);
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.reviews.loadError);
    } finally {
      setCompanyLoading(false);
    }
  }, [companyId, copy.reviews.loadError]);

  useEffect(() => { loadCompany(); }, [loadCompany]);

  const copyToClipboard = async (key, text) => {
    if (!text) return;
    try {
      await Clipboard.setStringAsync(String(text));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((current) => (current === key ? '' : current)), 1600);
    } catch (_) {}
  };

  // ── Reviews ────────────────────────────────────────────────────────────────
  const reviews = Array.isArray(company?.appreciations) ? company.appreciations : [];

  const askReviewReply = async (review) => {
    const reviewId = String(review?._id || '');
    if (!reviewId || replyLoadingId) return;
    setReplyLoadingId(reviewId);
    setReplyError('');
    try {
      const reply = await generateAiReviewReply(companyId, {
        reviewId,
        language: activeLanguage,
      });
      setReplies((current) => ({ ...current, [reviewId]: { text: String(reply || '') } }));
    } catch (askError) {
      setReplyError(askError?.response?.data?.error || copy.reviews.error);
    } finally {
      setReplyLoadingId('');
    }
  };

  const updateReplyDraft = (reviewId, value) => {
    setReplies((current) => ({ ...current, [reviewId]: { ...(current[reviewId] || {}), text: value } }));
  };

  // ── Requests ───────────────────────────────────────────────────────────────
  const loadRequestsSummary = async () => {
    if (requestsLoading) return;
    setRequestsLoading(true);
    setRequestsError('');
    try {
      setRequestsData(await getAiRequestsSummary(companyId, activeLanguage));
    } catch (loadError) {
      setRequestsError(loadError?.response?.data?.error || copy.requests.error);
    } finally {
      setRequestsLoading(false);
    }
  };

  // ── Pricing & hours ────────────────────────────────────────────────────────
  const loadPricingSuggestions = async () => {
    if (pricingLoading) return;
    setPricingLoading(true);
    setPricingError('');
    try {
      setPricingData(await getAiBusinessSuggestions(companyId, activeLanguage));
    } catch (loadError) {
      setPricingError(loadError?.response?.data?.error || copy.pricing.error);
    } finally {
      setPricingLoading(false);
    }
  };

  // ── Translate ──────────────────────────────────────────────────────────────
  const runTranslation = async () => {
    const text = translateText.trim();
    if (!text) {
      setTranslateError(copy.translate.emptyError);
      return;
    }
    if (translateLoading) return;
    setTranslateLoading(true);
    setTranslateError('');
    setTranslation('');
    try {
      const rows = await translateAiTexts({
        texts: [text.slice(0, 800)],
        targetLanguage,
        language: activeLanguage,
      });
      setTranslation(String(rows?.[0] || ''));
    } catch (translateFailure) {
      setTranslateError(translateFailure?.response?.data?.error || copy.translate.error);
    } finally {
      setTranslateLoading(false);
    }
  };

  // ── Campaign ───────────────────────────────────────────────────────────────
  const loadCampaignPlan = async () => {
    if (campaignLoading) return;
    setCampaignLoading(true);
    setCampaignError('');
    try {
      setCampaignIdeas(await getWeeklyCampaignPlan(companyId, activeLanguage));
    } catch (loadError) {
      setCampaignError(loadError?.response?.data?.error || copy.campaign.error);
    } finally {
      setCampaignLoading(false);
    }
  };

  const renderError = (message, onRetry) => (
    <View style={styles.errorBanner}>
      <Info size={16} color={styles.dangerColor} />
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? (
        <TouchableOpacity style={styles.errorRetry} onPress={onRetry} accessibilityRole="button">
          <Text style={styles.errorRetryText}>{copy.retry}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  const renderPrimaryButton = (label, onPress, loading, IconComponent = Sparkles) => (
    <TouchableOpacity
      style={[styles.primaryButton, (loading || !companyId) && styles.disabled]}
      onPress={onPress}
      disabled={loading || !companyId}
      accessibilityRole="button"
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <>
          <IconComponent size={17} color="#FFFFFF" />
          <Text style={styles.primaryButtonText}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );

  const renderReviewsTab = () => (
    <View style={styles.tabContent}>
      <View style={styles.toolCard}>
        <View style={styles.toolHead}>
          <View style={styles.toolIcon}><Star size={20} color={colors.pink} /></View>
          <View style={styles.toolHeadCopy}>
            <Text style={styles.toolTitle}>{copy.tabs.reviews}</Text>
            <Text style={styles.toolSubtitle}>{copy.reviews.intro}</Text>
          </View>
        </View>
      </View>

      {error ? renderError(error, loadCompany) : null}
      {replyError ? renderError(replyError) : null}

      {companyLoading && !company ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={colors.pink} />
          <Text style={styles.loadingText}>{copy.loading}</Text>
        </View>
      ) : null}

      {!companyLoading && !error && !reviews.length ? (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIcon}><Star size={22} color={colors.pink} /></View>
          <Text style={styles.emptyTitle}>{copy.reviews.emptyTitle}</Text>
          <Text style={styles.emptyText}>{copy.reviews.empty}</Text>
        </View>
      ) : null}

      {reviews.map((review) => {
        const reviewId = String(review?._id || '');
        const draft = replies[reviewId];
        const hasComment = Boolean(String(review?.comment || '').trim());
        const rating = Number.isFinite(Number(review?.rating)) ? Number(review.rating) : null;
        const canReply = hasComment || rating !== null;
        const isCopied = copiedKey === `reply:${reviewId}`;
        const isBusy = replyLoadingId === reviewId;
        return (
          <View key={reviewId} style={styles.card}>
            <View style={styles.reviewTopRow}>
              <Text style={styles.reviewerName} numberOfLines={1}>
                {review?.reviewer?.name || copy.reviews.anonymous}
              </Text>
              <Text style={styles.reviewDate}>{formatDate(review?.createdAt, locale)}</Text>
            </View>
            {rating !== null ? (
              <View style={styles.starsRow} accessibilityLabel={`${rating}/5`}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <Star
                    key={value}
                    size={15}
                    color={value <= rating ? '#F5B83D' : colors.border}
                    fill={value <= rating ? '#F5B83D' : 'transparent'}
                  />
                ))}
              </View>
            ) : null}
            {hasComment ? (
              <Text style={styles.reviewComment}>{review.comment}</Text>
            ) : (
              <Text style={styles.mutedText}>{copy.reviews.noComment}</Text>
            )}

            {String(review?.businessResponse || '').trim() ? (
              <View style={styles.existingReply}>
                <Text style={styles.existingReplyLabel}>{copy.reviews.existingReply}</Text>
                <Text style={styles.existingReplyText}>{review.businessResponse}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.secondaryButton, (isBusy || !canReply) && styles.disabled]}
              onPress={() => askReviewReply(review)}
              disabled={isBusy || !canReply}
              accessibilityRole="button"
              activeOpacity={0.8}
            >
              {isBusy ? (
                <ActivityIndicator size="small" color={colors.tintText} />
              ) : (
                <Sparkles size={15} color={colors.tintText} />
              )}
              <Text style={styles.secondaryButtonText}>
                {isBusy ? copy.reviews.generating : copy.reviews.generate}
              </Text>
            </TouchableOpacity>

            {draft ? (
              <View style={styles.draftBox}>
                <Text style={styles.draftLabel}>{copy.reviews.draftLabel}</Text>
                <TextInput
                  value={draft.text || ''}
                  onChangeText={(value) => updateReplyDraft(reviewId, value)}
                  style={styles.draftInput}
                  multiline
                  maxLength={500}
                  textAlignVertical="top"
                  selectionColor={colors.pink}
                />
                <View style={styles.draftActions}>
                  <Text style={styles.draftNote}>{copy.reviews.publishNote}</Text>
                  <TouchableOpacity
                    style={styles.copyButton}
                    onPress={() => copyToClipboard(`reply:${reviewId}`, draft.text)}
                    accessibilityRole="button"
                  >
                    {isCopied ? <Check size={14} color={colors.green} /> : <Copy size={14} color={colors.tintText} />}
                    <Text style={[styles.copyButtonText, isCopied && { color: colors.green }]}>
                      {isCopied ? copy.copied : copy.copy}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );

  const renderRequestsTab = () => (
    <View style={styles.tabContent}>
      <View style={styles.toolCard}>
        <View style={styles.toolHead}>
          <View style={styles.toolIcon}><CalendarDays size={20} color={colors.pink} /></View>
          <View style={styles.toolHeadCopy}>
            <Text style={styles.toolTitle}>{copy.tabs.requests}</Text>
            <Text style={styles.toolSubtitle}>{copy.requests.intro}</Text>
          </View>
        </View>
        {renderPrimaryButton(copy.requests.action, loadRequestsSummary, requestsLoading, RefreshCw)}
      </View>

      {requestsError ? renderError(requestsError, loadRequestsSummary) : null}

      {requestsData ? (
        <>
          <View style={styles.metricsRow}>
            <View style={styles.metricCard}>
              <Text style={styles.metricValue}>{requestsData.totalAppointments}</Text>
              <Text style={styles.metricLabel}>{copy.requests.countAppointments}</Text>
            </View>
            <View style={styles.metricCard}>
              <Text style={styles.metricValue}>{requestsData.totalOrders}</Text>
              <Text style={styles.metricLabel}>{copy.requests.countOrders}</Text>
            </View>
          </View>

          {!requestsData.items?.length ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}><Check size={22} color={colors.pink} /></View>
              <Text style={styles.emptyTitle}>{copy.requests.emptyTitle}</Text>
              <Text style={styles.emptyText}>{copy.requests.empty}</Text>
            </View>
          ) : (
            requestsData.items.map((item) => {
              const isHigh = item.priority === 'high';
              return (
                <View key={String(item.id)} style={styles.card}>
                  <View style={styles.itemTopRow}>
                    <View style={styles.kindPill}>
                      <Text style={styles.kindPillText}>
                        {item.kind === 'order' ? copy.requests.order : copy.requests.appointment}
                      </Text>
                    </View>
                    <View style={[styles.priorityPill, isHigh && styles.priorityPillHigh]}>
                      <Text style={[styles.priorityPillText, isHigh && styles.priorityPillTextHigh]}>
                        {isHigh ? copy.requests.high : copy.requests.normal}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.itemTitle} numberOfLines={2}>{item.title}</Text>
                  {item.client ? <Text style={styles.mutedText}>{item.client}</Text> : null}
                  <Text style={styles.itemSummary}>{item.summary}</Text>
                  {item.nextAction ? (
                    <View style={styles.nextActionRow}>
                      <Sparkles size={14} color={colors.pink} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.nextActionLabel}>{copy.requests.nextAction}</Text>
                        <Text style={styles.nextActionText}>{item.nextAction}</Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </>
      ) : null}
    </View>
  );

  const renderPricingTab = () => {
    const hours = Array.isArray(pricingData?.hours) ? pricingData.hours : [];
    const hoursByDay = new Map(hours.map((entry) => [entry.day, entry]));
    return (
      <View style={styles.tabContent}>
        <View style={styles.toolCard}>
          <View style={styles.toolHead}>
            <View style={styles.toolIcon}><Clock size={20} color={colors.pink} /></View>
            <View style={styles.toolHeadCopy}>
              <Text style={styles.toolTitle}>{copy.tabs.pricing}</Text>
              <Text style={styles.toolSubtitle}>{copy.pricing.intro}</Text>
            </View>
          </View>
          <View style={styles.infoBanner}>
            <Info size={15} color={colors.tintText} />
            <Text style={styles.infoBannerText}>{copy.pricing.note}</Text>
          </View>
          {renderPrimaryButton(copy.pricing.action, loadPricingSuggestions, pricingLoading, Sparkles)}
        </View>

        {pricingError ? renderError(pricingError, loadPricingSuggestions) : null}

        {pricingData ? (
          !pricingData.services?.length && !hours.length && !pricingData.tips?.length ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}><Sparkles size={22} color={colors.pink} /></View>
              <Text style={styles.emptyTitle}>{copy.pricing.emptyTitle}</Text>
              <Text style={styles.emptyText}>{copy.pricing.empty}</Text>
            </View>
          ) : (
            <>
              {pricingData.services?.length ? (
                <>
                  <Text style={styles.sectionHeading}>{copy.pricing.servicesTitle}</Text>
                  {pricingData.services.map((service, index) => (
                    <View key={`${service.name}-${index}`} style={styles.card}>
                      <View style={styles.serviceTopRow}>
                        <Text style={styles.itemTitle} numberOfLines={2}>{service.name}</Text>
                        <Text style={styles.servicePrice}>
                          {service.suggestedPrice !== null && service.suggestedPrice !== undefined
                            ? formatMoney(service.suggestedPrice, service.currency, locale)
                            : copy.pricing.noPrice}
                        </Text>
                      </View>
                      {service.description ? <Text style={styles.mutedText}>{service.description}</Text> : null}
                      <View style={styles.serviceMetaRow}>
                        <Clock size={13} color={colors.muted} />
                        <Text style={styles.serviceMetaText}>
                          {service.durationMinutes ? `${service.durationMinutes} min` : copy.pricing.noDuration}
                        </Text>
                      </View>
                    </View>
                  ))}
                </>
              ) : null}

              {hours.length ? (
                <>
                  <Text style={styles.sectionHeading}>{copy.pricing.hoursTitle}</Text>
                  <View style={styles.card}>
                    {WEEKDAYS.map((day, index) => {
                      const entry = hoursByDay.get(day);
                      if (!entry) return null;
                      const isLast = WEEKDAYS.slice(index + 1).every((nextDay) => !hoursByDay.get(nextDay));
                      return (
                        <View key={day} style={[styles.hoursRow, isLast && styles.hoursRowLast]}>
                          <Text style={styles.hoursDay}>{copy.weekdays[day] || day}</Text>
                          <Text style={[styles.hoursStatus, !entry.closed && styles.hoursStatusOpen]}>
                            {entry.closed ? copy.pricing.closed : copy.pricing.open}
                          </Text>
                          <Text style={styles.hoursValue}>
                            {entry.closed ? '—' : `${entry.open} – ${entry.close}`}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </>
              ) : null}

              {pricingData.tips?.length ? (
                <>
                  <Text style={styles.sectionHeading}>{copy.pricing.tipsTitle}</Text>
                  <View style={styles.card}>
                    {pricingData.tips.map((tip, index) => (
                      <View key={`tip-${index}`} style={styles.tipRow}>
                        <View style={styles.tipDot} />
                        <Text style={styles.tipText}>{tip}</Text>
                      </View>
                    ))}
                  </View>
                </>
              ) : null}
            </>
          )
        ) : null}
      </View>
    );
  };

  const renderTranslateTab = () => {
    const isCopied = copiedKey === 'translation';
    return (
      <View style={styles.tabContent}>
        <View style={styles.toolCard}>
          <View style={styles.toolHead}>
            <View style={styles.toolIcon}><Languages size={20} color={colors.pink} /></View>
            <View style={styles.toolHeadCopy}>
              <Text style={styles.toolTitle}>{copy.tabs.translate}</Text>
              <Text style={styles.toolSubtitle}>{copy.translate.intro}</Text>
            </View>
          </View>

          <Text style={styles.label}>{copy.translate.label}</Text>
          <TextInput
            value={translateText}
            onChangeText={(value) => { setTranslateText(value); if (translateError) setTranslateError(''); }}
            placeholder={copy.translate.placeholder}
            placeholderTextColor={colors.muted}
            selectionColor={colors.pink}
            style={styles.textArea}
            multiline
            maxLength={800}
            textAlignVertical="top"
          />
          <Text style={styles.charCount}>{translateText.length}/800</Text>

          <Text style={styles.label}>{copy.translate.targetLabel}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {TARGET_LANGUAGES.map((code) => {
              const active = targetLanguage === code;
              return (
                <TouchableOpacity
                  key={code}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setTargetLanguage(code)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{copy.languages[code] || code}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {translateError ? (
            <View style={styles.inlineError}>
              <Info size={14} color={styles.dangerColor} />
              <Text style={styles.errorText}>{translateError}</Text>
            </View>
          ) : null}

          {renderPrimaryButton(copy.translate.action, runTranslation, translateLoading, Languages)}
        </View>

        {translation ? (
          <View style={styles.card}>
            <View style={styles.itemTopRow}>
              <Text style={styles.sectionHeadingSmall}>{copy.translate.resultTitle}</Text>
              <TouchableOpacity
                style={styles.copyButton}
                onPress={() => copyToClipboard('translation', translation)}
                accessibilityRole="button"
              >
                {isCopied ? <Check size={14} color={colors.green} /> : <Copy size={14} color={colors.tintText} />}
                <Text style={[styles.copyButtonText, isCopied && { color: colors.green }]}>
                  {isCopied ? copy.copied : copy.copy}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.translationText}>{translation}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  const renderCampaignTab = () => (
    <View style={styles.tabContent}>
      <View style={styles.toolCard}>
        <View style={styles.toolHead}>
          <View style={styles.toolIcon}><Megaphone size={20} color={colors.pink} /></View>
          <View style={styles.toolHeadCopy}>
            <Text style={styles.toolTitle}>{copy.tabs.campaign}</Text>
            <Text style={styles.toolSubtitle}>{copy.campaign.intro}</Text>
          </View>
        </View>
        {renderPrimaryButton(copy.campaign.action, loadCampaignPlan, campaignLoading, Sparkles)}
      </View>

      {campaignError ? renderError(campaignError, loadCampaignPlan) : null}

      {campaignIdeas ? (
        !campaignIdeas.length ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}><Megaphone size={22} color={colors.pink} /></View>
            <Text style={styles.emptyTitle}>{copy.campaign.emptyTitle}</Text>
            <Text style={styles.emptyText}>{copy.campaign.empty}</Text>
          </View>
        ) : (
          campaignIdeas.map((idea, index) => {
            const ChannelIcon = CHANNEL_ICONS[idea.channel] || MessageCircle;
            const key = `campaign:${index}`;
            const isCopied = copiedKey === key;
            const copyValue = [idea.headline, idea.audience, idea.objective, idea.note].filter(Boolean).join('\n');
            return (
              <View key={key} style={styles.card}>
                <View style={styles.itemTopRow}>
                  <View style={styles.kindPill}>
                    <ChannelIcon size={13} color={colors.tintText} />
                    <Text style={styles.kindPillText}>{copy.campaign.channels[idea.channel] || idea.channel}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.copyButton}
                    onPress={() => copyToClipboard(key, copyValue)}
                    accessibilityRole="button"
                  >
                    {isCopied ? <Check size={14} color={colors.green} /> : <Copy size={14} color={colors.tintText} />}
                    <Text style={[styles.copyButtonText, isCopied && { color: colors.green }]}>
                      {isCopied ? copy.copied : copy.copy}
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.itemTitle}>{idea.headline}</Text>
                <View style={styles.metaRow}>
                  <Text style={styles.metaLabel}>{copy.campaign.audience}</Text>
                  <Text style={styles.metaValue}>{idea.audience}</Text>
                </View>
                <View style={styles.metaRow}>
                  <Text style={styles.metaLabel}>{copy.campaign.objective}</Text>
                  <Text style={styles.metaValue}>{idea.objective}</Text>
                </View>
                {idea.note ? <Text style={styles.mutedText}>{idea.note}</Text> : null}
              </View>
            );
          })
        )
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />

      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel={copy.back}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <ChevronLeft size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1}>{copy.title}</Text>
            <Sparkles size={17} color={colors.pink} />
          </View>
          <Text style={styles.subtitle} numberOfLines={2}>{copy.subtitle}</Text>
        </View>
        <View style={styles.privatePill}>
          <Lock size={11} color={colors.tintText} />
          <Text style={styles.privatePillText}>{copy.privateLabel}</Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsRow}
        style={styles.tabsScroll}
      >
        {TABS.map(({ key, Icon }) => {
          const active = activeTab === key;
          return (
            <TouchableOpacity
              key={key}
              style={[styles.tabPill, active && styles.tabPillActive]}
              onPress={() => setActiveTab(key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Icon size={15} color={active ? '#FFFFFF' : colors.muted} />
              <Text style={[styles.tabPillText, active && styles.tabPillTextActive]}>
                {copy.tabs[key]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.draftBanner}>
          <Info size={15} color={colors.tintText} />
          <Text style={styles.draftBannerText}>{copy.draftNote}</Text>
        </View>

        {activeTab === 'reviews' ? renderReviewsTab() : null}
        {activeTab === 'requests' ? renderRequestsTab() : null}
        {activeTab === 'pricing' ? renderPricingTab() : null}
        {activeTab === 'translate' ? renderTranslateTab() : null}
        {activeTab === 'campaign' ? renderCampaignTab() : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors, isDark) {
  const T = GOON_DESIGN_TOKENS;
  const danger = isDark ? '#F87171' : T.color.danger;
  const dangerSoft = isDark ? '#2A171D' : '#FDECEC';
  const warning = isDark ? '#F2BE6E' : T.color.warning;
  const warningSoft = isDark ? '#3A2A12' : '#FFF4DF';

  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    dangerColor: danger,

    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 12,
    },
    backButton: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: T.radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    headerCopy: { flex: 1 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    title: {
      color: colors.text,
      fontSize: 26,
      fontWeight: '800',
      letterSpacing: -0.5,
    },
    subtitle: {
      color: colors.muted,
      fontSize: 12.5,
      lineHeight: 17,
      marginTop: 3,
    },
    privatePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: T.radius.pill,
      backgroundColor: colors.tint,
    },
    privatePillText: { color: colors.tintText, fontSize: 10.5, fontWeight: '700' },

    tabsScroll: { flexGrow: 0 },
    tabsRow: {
      paddingHorizontal: 16,
      paddingBottom: 10,
      gap: 8,
    },
    tabPill: {
      minHeight: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 13,
      borderRadius: T.radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    tabPillActive: { borderColor: colors.pink, backgroundColor: colors.pink },
    tabPillText: { color: colors.muted, fontSize: 12.5, fontWeight: '700' },
    tabPillTextActive: { color: '#FFFFFF' },

    scroll: { flex: 1 },
    content: {
      width: '100%',
      maxWidth: 680,
      alignSelf: 'center',
      paddingHorizontal: 16,
      paddingTop: 4,
      paddingBottom: 120,
      gap: 12,
    },
    tabContent: { gap: 12 },

    draftBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: 12,
      borderRadius: T.radius.card,
      backgroundColor: colors.tint,
    },
    draftBannerText: { flex: 1, color: colors.tintText, fontSize: 12, lineHeight: 17, fontWeight: '600' },

    toolCard: {
      padding: 16,
      gap: 13,
      borderRadius: T.radius.panel,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      shadowColor: '#100D13',
      shadowOpacity: 0.06,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    toolHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    toolIcon: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: T.radius.card,
      backgroundColor: colors.tint,
    },
    toolHeadCopy: { flex: 1 },
    toolTitle: { color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
    toolSubtitle: { color: colors.muted, fontSize: 12.5, lineHeight: 17, marginTop: 3 },

    infoBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: 12,
      borderRadius: T.radius.card,
      backgroundColor: colors.tint,
    },
    infoBannerText: { flex: 1, color: colors.tintText, fontSize: 12.5, lineHeight: 18 },

    primaryButton: {
      minHeight: 50,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: T.radius.card,
      backgroundColor: colors.pink,
      shadowColor: colors.pink,
      shadowOpacity: 0.25,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
      elevation: 3,
    },
    primaryButtonText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
    secondaryButton: {
      minHeight: 42,
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 13,
      borderRadius: T.radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceRaised,
    },
    secondaryButtonText: { color: colors.tintText, fontSize: 12.5, fontWeight: '700' },
    disabled: { opacity: 0.5 },

    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 12,
      borderRadius: T.radius.card,
      backgroundColor: dangerSoft,
      borderWidth: 1,
      borderColor: isDark ? '#4A2630' : '#F7C9C9',
    },
    errorText: { flex: 1, color: danger, fontSize: 12.5, lineHeight: 18 },
    errorRetry: {
      minHeight: 36,
      justifyContent: 'center',
      paddingHorizontal: 12,
      borderRadius: T.radius.control,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    errorRetryText: { color: colors.text, fontSize: 12, fontWeight: '700' },
    inlineError: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: 12,
      borderRadius: T.radius.control,
      backgroundColor: dangerSoft,
    },

    loadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 22 },
    loadingText: { color: colors.muted, fontSize: 13 },

    emptyCard: {
      alignItems: 'center',
      gap: 10,
      paddingVertical: 26,
      paddingHorizontal: 20,
      borderRadius: T.radius.panel,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    emptyIcon: {
      width: 48,
      height: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 14,
      backgroundColor: colors.tint,
    },
    emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
    emptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },

    card: {
      padding: 15,
      gap: 10,
      borderRadius: T.radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      shadowColor: '#100D13',
      shadowOpacity: 0.05,
      shadowRadius: 2,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },

    reviewTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    reviewerName: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' },
    reviewDate: { color: colors.muted, fontSize: 11 },
    starsRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    reviewComment: { color: colors.text, fontSize: 14, lineHeight: 21 },
    mutedText: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
    existingReply: {
      padding: 12,
      gap: 4,
      borderRadius: T.radius.control,
      backgroundColor: colors.surfaceRaised,
      borderLeftWidth: 3,
      borderLeftColor: colors.pink,
    },
    existingReplyLabel: { color: colors.muted, fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
    existingReplyText: { color: colors.text, fontSize: 13, lineHeight: 19 },

    draftBox: {
      gap: 8,
      padding: 12,
      borderRadius: T.radius.card,
      borderWidth: 1,
      borderColor: colors.pink,
      backgroundColor: colors.surfaceRaised,
    },
    draftLabel: { color: colors.tintText, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
    draftInput: {
      minHeight: 84,
      padding: 10,
      borderRadius: T.radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 14,
      lineHeight: 20,
    },
    draftActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    draftNote: { flex: 1, color: colors.muted, fontSize: 11.5, lineHeight: 16 },
    copyButton: {
      minHeight: 36,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 11,
      borderRadius: T.radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceRaised,
    },
    copyButtonText: { color: colors.tintText, fontSize: 12, fontWeight: '700' },

    metricsRow: { flexDirection: 'row', gap: 10 },
    metricCard: {
      flex: 1,
      padding: 14,
      gap: 4,
      borderRadius: T.radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    metricValue: { color: colors.pink, fontSize: 26, fontWeight: '900', letterSpacing: -0.5 },
    metricLabel: { color: colors.muted, fontSize: 11.5, lineHeight: 16, fontWeight: '600' },

    itemTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    kindPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: T.radius.pill,
      backgroundColor: colors.tint,
    },
    kindPillText: { color: colors.tintText, fontSize: 11, fontWeight: '800' },
    priorityPill: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: T.radius.pill,
      backgroundColor: colors.surfaceRaised,
    },
    priorityPillHigh: { backgroundColor: warningSoft },
    priorityPillText: { color: colors.muted, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.3 },
    priorityPillTextHigh: { color: warning },
    itemTitle: { color: colors.text, fontSize: 15, fontWeight: '800', letterSpacing: -0.1 },
    itemSummary: { color: colors.text, fontSize: 13.5, lineHeight: 20 },
    nextActionRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: 10,
      borderRadius: T.radius.control,
      backgroundColor: colors.tint,
    },
    nextActionLabel: { color: colors.tintText, fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
    nextActionText: { color: colors.text, fontSize: 13, lineHeight: 18, marginTop: 2 },

    sectionHeading: { color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.2, marginTop: 4 },
    sectionHeadingSmall: { color: colors.text, fontSize: 13.5, fontWeight: '800' },
    serviceTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
    servicePrice: { color: colors.pink, fontSize: 14, fontWeight: '900' },
    serviceMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    serviceMetaText: { color: colors.muted, fontSize: 12, fontWeight: '600' },

    hoursRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 9,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    hoursRowLast: { borderBottomWidth: 0 },
    hoursDay: { flex: 1, color: colors.text, fontSize: 13.5, fontWeight: '700' },
    hoursStatus: { color: colors.muted, fontSize: 11, fontWeight: '700', minWidth: 54 },
    hoursStatusOpen: { color: colors.green },
    hoursValue: { color: colors.text, fontSize: 12.5, fontWeight: '600', fontVariant: ['tabular-nums'] },

    tipRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
    tipDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.pink, marginTop: 7 },
    tipText: { flex: 1, color: colors.text, fontSize: 13.5, lineHeight: 20 },

    label: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
    textArea: {
      minHeight: 104,
      padding: 12,
      borderRadius: T.radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 14.5,
      lineHeight: 21,
    },
    charCount: { alignSelf: 'flex-end', color: colors.muted, fontSize: 11 },
    chipRow: { flexDirection: 'row', gap: 8, paddingRight: 4 },
    chip: {
      minHeight: 38,
      justifyContent: 'center',
      paddingHorizontal: 14,
      borderRadius: T.radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    chipActive: { borderColor: colors.pink, backgroundColor: colors.pink },
    chipText: { color: colors.muted, fontSize: 12.5, fontWeight: '700' },
    chipTextActive: { color: '#FFFFFF' },
    translationText: { color: colors.text, fontSize: 15, lineHeight: 22 },

    metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    metaLabel: { color: colors.muted, fontSize: 11.5, fontWeight: '700', minWidth: 70 },
    metaValue: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 18 },
  });
}
