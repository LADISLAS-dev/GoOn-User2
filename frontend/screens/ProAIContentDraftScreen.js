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
import DateTimePickerModal from 'react-native-modal-datetime-picker';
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
  Lock,
  Mail,
  MessageCircle,
  Plus,
  Sparkles,
  Target,
  ThumbsUp,
  Users,
  Wallet,
  X,
} from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import {
  createCompanyMarketingDraft,
  getCompanyAiContentDraft,
  getCompanyMarketingDrafts,
  updateCompanyAiContentDraftReview,
} from '../services/api';

const MARKETING_CHANNELS = ['instagram', 'facebook', 'whatsapp', 'linkedin', 'email'];
const CHANNEL_ICONS = {
  instagram: Camera,
  facebook: ThumbsUp,
  whatsapp: MessageCircle,
  linkedin: Briefcase,
  email: Mail,
};

function getCurrencyScale(currency) {
  try {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
    return 10 ** digits;
  } catch {
    return 100;
  }
}

export default function ProAIContentDraftScreen({ route, navigation }) {
  const companyId = String(route?.params?.companyId || '').trim();
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const isFrench = activeLanguage === 'fr';
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [marketingDrafts, setMarketingDrafts] = useState([]);
  const [marketingChannel, setMarketingChannel] = useState('instagram');
  const [marketingAudience, setMarketingAudience] = useState('');
  const [marketingObjective, setMarketingObjective] = useState('');
  const [marketingSchedule, setMarketingSchedule] = useState('');
  const [marketingBudget, setMarketingBudget] = useState('');
  const [marketingCurrency, setMarketingCurrency] = useState('USD');
  const [marketingSaving, setMarketingSaving] = useState(false);
  const [marketingError, setMarketingError] = useState('');
  const [focusedField, setFocusedField] = useState('');
  const [schedulePicker, setSchedulePicker] = useState('');
  const [scheduleDateDraft, setScheduleDateDraft] = useState(null);
  const [copiedId, setCopiedId] = useState('');
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const dangerColor = isDark ? '#F87171' : GOON_DESIGN_TOKENS.color.danger;

  const copy = isFrench
    ? {
        title: 'Brouillons IA',
        subtitle: 'Suggestions privées à vérifier avant toute publication.',
        privateLabel: 'Privé',
        loading: 'Chargement…',
        emptyTitle: 'Aucun brouillon IA',
        empty: 'Aucun brouillon de contenu IA pour cette entreprise.',
        error: 'Impossible de charger le brouillon IA.',
        retry: 'Réessayer',
        markReviewed: 'Marquer comme relu',
        reviewed: 'Relu par le propriétaire',
        pending: 'À relire',
        highlights: 'Atouts suggérés à vérifier',
        categories: 'Catégories suggérées',
        products: 'Idées de produits',
        tags: 'Tags métier',
        logo: 'Pistes de logo',
        cover: 'Pistes de couverture',
        welcome: 'Message d’accueil',
        notifications: 'Notifications suggérées',
        policies: 'Politiques proposées',
        faq: 'FAQ proposée',
        terms: 'Conditions d’utilisation',
        privacy: 'Confidentialité',
        back: 'Retour',
        draftOnly: 'Les atouts, produits, politiques et FAQ restent des brouillons. Rien n’est publié automatiquement.',
      }
    : {
        title: 'AI drafts',
        subtitle: 'Private suggestions to review before anything is published.',
        privateLabel: 'Private',
        loading: 'Loading…',
        emptyTitle: 'No AI draft yet',
        empty: 'No AI content draft for this company.',
        error: 'Unable to load the AI draft.',
        retry: 'Retry',
        markReviewed: 'Mark as reviewed',
        reviewed: 'Reviewed by owner',
        pending: 'Needs review',
        highlights: 'Suggested strengths to review',
        categories: 'Suggested categories',
        products: 'Product ideas',
        tags: 'Business tags',
        logo: 'Logo concepts',
        cover: 'Cover concepts',
        welcome: 'Welcome message',
        notifications: 'Suggested notifications',
        policies: 'Suggested policies',
        faq: 'Suggested FAQ',
        terms: 'Terms of service',
        privacy: 'Privacy policy',
        back: 'Back',
        draftOnly: 'Highlights, products, policies, and FAQs remain drafts. Nothing is published automatically.',
      };

  const marketingCopy = isFrench
    ? {
        title: 'Créer un brouillon marketing',
        subtitle: 'Décris ton audience et ton objectif. GoOn prépare une proposition à relire.',
        channelLabel: 'Canal',
        audience: 'Audience',
        audiencePlaceholder: 'Ex. conducteurs locaux',
        objective: 'Objectif',
        objectivePlaceholder: 'Ex. présenter la location longue durée',
        schedule: 'Date souhaitée (facultative)',
        schedulePlaceholder: 'Choisir une date et une heure',
        scheduleClear: 'Effacer la date',
        budget: 'Budget indicatif (facultatif)',
        currency: 'Devise',
        create: 'Générer le brouillon',
        generating: 'Génération…',
        list: 'Brouillons marketing',
        emptyTitle: 'Aucun brouillon marketing',
        empty: 'Décris ton audience et ton objectif pour générer ton premier brouillon.',
        draftOnly: 'Le contenu reste un brouillon. Rien n’est publié, programmé ou dépensé automatiquement.',
        error: 'Impossible de créer le brouillon marketing.',
        required: 'Choisis une audience et un objectif.',
        scheduleError: 'Indique une date future valide.',
        budgetError: 'Indique un budget valide.',
        channels: { instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', email: 'E-mail' },
        draft: 'BROUILLON',
        audienceLabel: 'Audience',
        objectiveLabel: 'Objectif',
        scheduleLabel: 'Date souhaitée',
        budgetLabel: 'Budget indicatif',
        copyDraft: 'Copier',
        copied: 'Copié',
        confirmDate: 'Confirmer',
        cancelDate: 'Annuler',
      }
    : {
        title: 'Create a marketing draft',
        subtitle: 'Describe your audience and goal. GoOn prepares a proposal to review.',
        channelLabel: 'Channel',
        audience: 'Audience',
        audiencePlaceholder: 'E.g. local drivers',
        objective: 'Objective',
        objectivePlaceholder: 'E.g. introduce long-term rentals',
        schedule: 'Preferred date (optional)',
        schedulePlaceholder: 'Choose a date and time',
        scheduleClear: 'Clear date',
        budget: 'Indicative budget (optional)',
        currency: 'Currency',
        create: 'Generate draft',
        generating: 'Generating…',
        list: 'Marketing drafts',
        emptyTitle: 'No marketing draft yet',
        empty: 'Describe your audience and goal to generate your first draft.',
        draftOnly: 'Content stays a draft. Nothing is published, scheduled, or spent automatically.',
        error: 'Unable to create the marketing draft.',
        required: 'Enter an audience and objective.',
        scheduleError: 'Enter a valid future date.',
        budgetError: 'Enter a valid budget.',
        channels: { instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', email: 'Email' },
        draft: 'DRAFT',
        audienceLabel: 'Audience',
        objectiveLabel: 'Objective',
        scheduleLabel: 'Preferred date',
        budgetLabel: 'Indicative budget',
        copyDraft: 'Copy',
        copied: 'Copied',
        confirmDate: 'Confirm',
        cancelDate: 'Cancel',
      };

  const load = useCallback(async () => {
    if (!companyId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      setDraft(await getCompanyAiContentDraft(companyId));
    } catch (loadError) {
      if (loadError?.response?.status === 404) setDraft(null);
      else setError(loadError?.response?.data?.error || copy.error);
    } finally {
      setLoading(false);
    }
  }, [companyId, copy.error]);

  useEffect(() => { load(); }, [load]);

  const loadMarketingDrafts = useCallback(async () => {
    if (!companyId) return;
    try {
      setMarketingDrafts(await getCompanyMarketingDrafts(companyId));
      setMarketingError('');
    } catch (loadError) {
      setMarketingError(loadError?.response?.data?.error || marketingCopy.error);
    }
  }, [companyId, marketingCopy.error]);

  useEffect(() => { loadMarketingDrafts(); }, [loadMarketingDrafts]);

  const createMarketingDraft = async () => {
    const audience = marketingAudience.trim();
    const objective = marketingObjective.trim();
    if (!audience || !objective) {
      setMarketingError(marketingCopy.required);
      return;
    }
    const budget = marketingBudget.trim() ? Number(marketingBudget) : null;
    if (budget !== null && (!Number.isFinite(budget) || budget < 0)) {
      setMarketingError(marketingCopy.budgetError);
      return;
    }
    let scheduleAt = null;
    if (marketingSchedule.trim()) {
      const parsedSchedule = new Date(marketingSchedule.trim());
      if (Number.isNaN(parsedSchedule.getTime()) || parsedSchedule <= new Date()) {
        setMarketingError(marketingCopy.scheduleError);
        return;
      }
      scheduleAt = parsedSchedule.toISOString();
    }

    setMarketingSaving(true);
    setMarketingError('');
    try {
      const created = await createCompanyMarketingDraft(companyId, {
        channel: marketingChannel,
        audience,
        objective,
        scheduleAt,
        budgetMinor: budget === null ? null : Math.round(budget * getCurrencyScale(marketingCurrency)),
        currency: marketingCurrency.toUpperCase(),
        language: activeLanguage,
      });
      if (created) setMarketingDrafts((current) => [created, ...current]);
    } catch (createError) {
      setMarketingError(createError?.response?.data?.error || marketingCopy.error);
    } finally {
      setMarketingSaving(false);
    }
  };

  const markReviewed = async () => {
    if (saving || !draft) return;
    setSaving(true);
    setError('');
    try {
      await updateCompanyAiContentDraftReview(companyId, true);
      setDraft((current) => ({ ...current, reviewed: true }));
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.error);
    } finally {
      setSaving(false);
    }
  };

  const copyDraftContent = async (item) => {
    if (!item?.content) return;
    try {
      await Clipboard.setStringAsync(String(item.content));
      setCopiedId(String(item._id));
      setTimeout(() => setCopiedId((current) => (current === String(item._id) ? '' : current)), 1600);
    } catch (_) {}
  };

  const handleScheduleDate = (selectedDate) => {
    setSchedulePicker('');
    if (!selectedDate) return;
    const nextDate = new Date(selectedDate);
    nextDate.setHours(9, 0, 0, 0);
    setScheduleDateDraft(nextDate);
    setSchedulePicker('time');
  };

  const handleScheduleTime = (selectedTime) => {
    setSchedulePicker('');
    if (!selectedTime) return;
    const base = scheduleDateDraft ? new Date(scheduleDateDraft) : new Date();
    base.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
    setMarketingSchedule(base.toISOString());
    setScheduleDateDraft(null);
  };

  const scheduleLabel = useMemo(() => {
    if (!marketingSchedule) return '';
    const parsed = new Date(marketingSchedule);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toLocaleString(isFrench ? 'fr-FR' : 'en-US', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [marketingSchedule, isFrench]);

  const inputStyle = (field, extra) => [
    styles.input,
    focusedField === field && styles.inputFocused,
    extra,
  ];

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
          <Text style={styles.title} numberOfLines={1}>{copy.title}</Text>
          <Text style={styles.subtitle} numberOfLines={2}>{copy.subtitle}</Text>
        </View>
        <View style={styles.privatePill}>
          <Lock size={11} color={colors.tintText} />
          <Text style={styles.privatePillText}>{copy.privateLabel}</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <View style={styles.errorBanner}>
            <Info size={16} color={dangerColor} />
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.errorRetry} onPress={load} accessibilityRole="button">
              <Text style={styles.errorRetryText}>{copy.retry}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* ── Composer marketing ── */}
        <View style={styles.composer}>
          <View style={styles.composerHead}>
            <View style={styles.composerIcon}>
              <Sparkles size={20} color={colors.pink} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.composerTitle}>{marketingCopy.title}</Text>
              <Text style={styles.composerSubtitle}>{marketingCopy.subtitle}</Text>
            </View>
          </View>

          <View style={styles.infoBanner}>
            <Info size={15} color={colors.tintText} />
            <Text style={styles.infoBannerText}>{marketingCopy.draftOnly}</Text>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{marketingCopy.channelLabel}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.channelRow}>
              {MARKETING_CHANNELS.map((channel) => {
                const Icon = CHANNEL_ICONS[channel] || MessageCircle;
                const active = marketingChannel === channel;
                return (
                  <TouchableOpacity
                    key={channel}
                    style={[styles.channelChip, active && styles.channelChipActive]}
                    onPress={() => setMarketingChannel(channel)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Icon size={15} color={active ? '#FFFFFF' : colors.muted} />
                    <Text style={[styles.channelChipText, active && styles.channelChipTextActive]}>
                      {marketingCopy.channels[channel]}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{marketingCopy.audience}</Text>
            <TextInput
              value={marketingAudience}
              onChangeText={setMarketingAudience}
              onFocus={() => setFocusedField('audience')}
              onBlur={() => setFocusedField('')}
              placeholder={marketingCopy.audiencePlaceholder}
              placeholderTextColor={colors.muted}
              selectionColor={colors.pink}
              style={inputStyle('audience')}
              maxLength={120}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{marketingCopy.objective}</Text>
            <TextInput
              value={marketingObjective}
              onChangeText={setMarketingObjective}
              onFocus={() => setFocusedField('objective')}
              onBlur={() => setFocusedField('')}
              placeholder={marketingCopy.objectivePlaceholder}
              placeholderTextColor={colors.muted}
              selectionColor={colors.pink}
              style={inputStyle('objective', styles.textArea)}
              multiline
              maxLength={180}
              textAlignVertical="top"
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{marketingCopy.schedule}</Text>
            <View style={styles.scheduleRow}>
              <TouchableOpacity
                style={[styles.input, styles.scheduleField, focusedField === 'schedule' && styles.inputFocused]}
                onPress={() => setSchedulePicker('date')}
                accessibilityRole="button"
                accessibilityLabel={marketingCopy.schedule}
              >
                <CalendarDays size={17} color={colors.muted} />
                <Text style={[styles.scheduleText, !scheduleLabel && styles.schedulePlaceholder]} numberOfLines={1}>
                  {scheduleLabel || marketingCopy.schedulePlaceholder}
                </Text>
              </TouchableOpacity>
              {marketingSchedule ? (
                <TouchableOpacity
                  style={styles.clearButton}
                  onPress={() => { setMarketingSchedule(''); setScheduleDateDraft(null); }}
                  accessibilityRole="button"
                  accessibilityLabel={marketingCopy.scheduleClear}
                >
                  <X size={17} color={colors.muted} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{marketingCopy.budget}</Text>
            <View style={styles.budgetRow}>
              <TextInput
                value={marketingBudget}
                onChangeText={setMarketingBudget}
                onFocus={() => setFocusedField('budget')}
                onBlur={() => setFocusedField('')}
                placeholder="0"
                placeholderTextColor={colors.muted}
                selectionColor={colors.pink}
                style={inputStyle('budget', styles.budgetInput)}
                keyboardType="decimal-pad"
              />
              <TextInput
                value={marketingCurrency}
                onChangeText={(value) => setMarketingCurrency(value.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase())}
                onFocus={() => setFocusedField('currency')}
                onBlur={() => setFocusedField('')}
                placeholder="USD"
                placeholderTextColor={colors.muted}
                selectionColor={colors.pink}
                style={inputStyle('currency', styles.currencyInput)}
                autoCapitalize="characters"
                maxLength={3}
                accessibilityLabel={marketingCopy.currency}
              />
            </View>
          </View>

          {marketingError ? (
            <View style={styles.inlineError}>
              <Info size={14} color={dangerColor} />
              <Text style={styles.errorText}>{marketingError}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.primaryButton, marketingSaving && styles.disabled]}
            onPress={createMarketingDraft}
            disabled={marketingSaving}
            accessibilityRole="button"
            activeOpacity={0.85}
          >
            {marketingSaving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Sparkles size={17} color="#FFFFFF" />
                <Text style={styles.primaryButtonText}>{marketingCopy.create}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* ── Liste des brouillons marketing ── */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionHeading}>{marketingCopy.list}</Text>
          <View style={styles.countPill}>
            <Text style={styles.countPillText}>{marketingDrafts.length}</Text>
          </View>
        </View>

        {!marketingDrafts.length ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Sparkles size={22} color={colors.pink} />
            </View>
            <Text style={styles.emptyTitle}>{marketingCopy.emptyTitle}</Text>
            <Text style={styles.emptyText}>{marketingCopy.empty}</Text>
          </View>
        ) : marketingDrafts.map((marketingDraft) => {
          const ChannelIcon = CHANNEL_ICONS[marketingDraft.channel] || MessageCircle;
          const isCopied = copiedId === String(marketingDraft._id);
          return (
            <View key={String(marketingDraft._id)} style={styles.draftCard}>
              <View style={styles.draftTopRow}>
                <View style={styles.channelPill}>
                  <ChannelIcon size={13} color={colors.tintText} />
                  <Text style={styles.channelPillText}>
                    {marketingCopy.channels[marketingDraft.channel] || marketingDraft.channel}
                  </Text>
                </View>
                <View style={styles.statusPill}>
                  <View style={styles.statusDot} />
                  <Text style={styles.statusPillText}>{marketingCopy.draft}</Text>
                </View>
              </View>

              <Text style={styles.draftContent}>{marketingDraft.content}</Text>

              <View style={styles.metaList}>
                <View style={styles.metaRow}>
                  <Users size={14} color={colors.muted} />
                  <Text style={styles.metaLabel}>{marketingCopy.audienceLabel}</Text>
                  <Text style={styles.metaValue} numberOfLines={2}>{marketingDraft.audience}</Text>
                </View>
                <View style={styles.metaRow}>
                  <Target size={14} color={colors.muted} />
                  <Text style={styles.metaLabel}>{marketingCopy.objectiveLabel}</Text>
                  <Text style={styles.metaValue} numberOfLines={2}>{marketingDraft.objective}</Text>
                </View>
                {marketingDraft.scheduleAt ? (
                  <View style={styles.metaRow}>
                    <Clock size={14} color={colors.muted} />
                    <Text style={styles.metaLabel}>{marketingCopy.scheduleLabel}</Text>
                    <Text style={styles.metaValue}>
                      {new Date(marketingDraft.scheduleAt).toLocaleString(isFrench ? 'fr-FR' : 'en-US')}
                    </Text>
                  </View>
                ) : null}
                {marketingDraft.budgetMinor != null ? (
                  <View style={styles.metaRow}>
                    <Wallet size={14} color={colors.muted} />
                    <Text style={styles.metaLabel}>{marketingCopy.budgetLabel}</Text>
                    <Text style={styles.metaValue}>
                      {(marketingDraft.budgetMinor / getCurrencyScale(marketingDraft.currency)).toLocaleString(isFrench ? 'fr-FR' : 'en-US')} {marketingDraft.currency}
                    </Text>
                  </View>
                ) : null}
              </View>

              <TouchableOpacity
                style={styles.copyButton}
                onPress={() => copyDraftContent(marketingDraft)}
                accessibilityRole="button"
                accessibilityLabel={isCopied ? marketingCopy.copied : marketingCopy.copyDraft}
              >
                {isCopied ? <Check size={15} color={colors.green} /> : <Copy size={15} color={colors.tintText} />}
                <Text style={[styles.copyButtonText, isCopied && { color: colors.green }]}>
                  {isCopied ? marketingCopy.copied : marketingCopy.copyDraft}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}

        {/* ── Brouillon IA de contenu ── */}
        {loading && !draft ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.pink} />
            <Text style={styles.loadingText}>{copy.loading}</Text>
          </View>
        ) : null}

        {draft ? (
          <>
            <View style={styles.infoBanner}>
              <Info size={15} color={colors.tintText} />
              <Text style={styles.infoBannerText}>{copy.draftOnly}</Text>
            </View>

            <View style={styles.reviewCard}>
              <View style={styles.reviewStatus}>
                <View style={[styles.reviewDot, draft.reviewed && styles.reviewDotDone]} />
                <Text style={[styles.reviewText, draft.reviewed && { color: colors.green }]}>
                  {draft.reviewed ? copy.reviewed : copy.pending}
                </Text>
              </View>
              {!draft.reviewed ? (
                <TouchableOpacity
                  style={[styles.reviewButton, saving && styles.disabled]}
                  onPress={markReviewed}
                  disabled={saving}
                  accessibilityRole="button"
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Check size={15} color="#FFFFFF" />
                      <Text style={styles.reviewButtonText}>{copy.markReviewed}</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : null}
            </View>

            <DraftSection title={copy.categories} values={draft.suggestedCategories} styles={styles} />
            <DraftSection title={copy.highlights} values={draft.businessHighlights} styles={styles} />
            <DraftSection title={copy.tags} values={draft.businessTags} styles={styles} />
            <DraftSection
              title={copy.products}
              values={(draft.suggestedProducts || []).map((product) => `${product.name}${product.category ? ` · ${product.category}` : ''}${product.description ? ` — ${product.description}` : ''}${product.suggestedPrice == null ? '' : ` · ${product.suggestedPrice} ${product.currency || ''}`}`)}
              styles={styles}
            />
            <DraftText title={copy.logo} value={(draft.logoIdeas || []).join('\n')} styles={styles} />
            <DraftText title={copy.cover} value={(draft.coverImageIdeas || []).join('\n')} styles={styles} />
            <DraftText title={copy.welcome} value={draft.welcomeMessage} styles={styles} />
            <DraftText title={copy.notifications} value={(draft.defaultNotifications || []).map((item) => `${item.title}: ${item.message}`).join('\n')} styles={styles} />
            <DraftText title={copy.policies} value={(draft.policies || []).map((item) => `${item.title}\n${item.content}`).join('\n\n')} styles={styles} />
            <DraftText title={copy.faq} value={(draft.faqs || []).map((item) => `${item.question}\n${item.answer}`).join('\n\n')} styles={styles} />
            <DraftText title={copy.terms} value={draft.termsOfService} styles={styles} />
            <DraftText title={copy.privacy} value={draft.privacyPolicy} styles={styles} />
          </>
        ) : !loading ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Sparkles size={22} color={colors.pink} />
            </View>
            <Text style={styles.emptyTitle}>{copy.emptyTitle}</Text>
            <Text style={styles.emptyText}>{copy.empty}</Text>
          </View>
        ) : null}
      </ScrollView>

      <DateTimePickerModal
        isVisible={schedulePicker === 'date'}
        mode="date"
        date={scheduleDateDraft || new Date()}
        minimumDate={new Date()}
        confirmTextIOS={marketingCopy.confirmDate}
        cancelTextIOS={marketingCopy.cancelDate}
        onConfirm={handleScheduleDate}
        onCancel={() => setSchedulePicker('')}
      />
      <DateTimePickerModal
        isVisible={schedulePicker === 'time'}
        mode="time"
        date={scheduleDateDraft || new Date()}
        is24Hour
        confirmTextIOS={marketingCopy.confirmDate}
        cancelTextIOS={marketingCopy.cancelDate}
        onConfirm={handleScheduleTime}
        onCancel={() => setSchedulePicker('')}
      />
    </SafeAreaView>
  );
}

function DraftSection({ title, values = [], styles }) {
  if (!values.length) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.chips}>
        {values.map((value, index) => (
          <Text key={`${value}-${index}`} style={styles.chip}>{value}</Text>
        ))}
      </View>
    </View>
  );
}

function DraftText({ title, value, styles }) {
  if (!value) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionBody}>{value}</Text>
    </View>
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
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 14,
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

    scroll: { flex: 1 },
    content: {
      width: '100%',
      maxWidth: 680,
      alignSelf: 'center',
      paddingHorizontal: 16,
      paddingTop: 4,
      paddingBottom: 200,
      gap: 14,
    },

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

    composer: {
      padding: 16,
      gap: 14,
      borderRadius: T.radius.panel,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      shadowColor: '#100D13',
      shadowOpacity: 0.05,
      shadowRadius: 2,
      shadowOffset: { width: 0, height: 1 },
      elevation: 1,
    },
    composerHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    composerIcon: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: T.radius.card,
      backgroundColor: colors.tint,
    },
    composerTitle: { color: colors.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
    composerSubtitle: { color: colors.muted, fontSize: 12.5, lineHeight: 17, marginTop: 3 },

    infoBanner: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: 12,
      borderRadius: T.radius.card,
      backgroundColor: colors.tint,
    },
    infoBannerText: { flex: 1, color: colors.tintText, fontSize: 12.5, lineHeight: 18 },

    fieldGroup: { gap: 6 },
    label: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
    input: {
      minHeight: 48,
      paddingHorizontal: 14,
      borderRadius: T.radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 15,
    },
    inputFocused: {
      borderColor: colors.pink,
      shadowColor: colors.pink,
      shadowOpacity: 0.16,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 0 },
    },
    textArea: { minHeight: 96, paddingTop: 12, paddingBottom: 12, lineHeight: 21 },

    channelRow: { flexDirection: 'row', gap: 8, paddingRight: 4 },
    channelChip: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 14,
      borderRadius: T.radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    channelChipActive: { borderColor: colors.pink, backgroundColor: colors.pink },
    channelChipText: { color: colors.muted, fontSize: 12.5, fontWeight: '700' },
    channelChipTextActive: { color: '#FFFFFF' },

    scheduleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    scheduleField: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
    scheduleText: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: '600' },
    schedulePlaceholder: { color: colors.muted, fontWeight: '400' },
    clearButton: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: T.radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },

    budgetRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    budgetInput: { flex: 1 },
    currencyInput: { width: 78, textAlign: 'center', fontWeight: '800', letterSpacing: 0.5 },

    inlineError: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: 12,
      borderRadius: T.radius.control,
      backgroundColor: dangerSoft,
    },

    primaryButton: {
      minHeight: 52,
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
    primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
    disabled: { opacity: 0.5 },

    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 6,
    },
    sectionHeading: { color: colors.text, fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
    countPill: {
      minWidth: 28,
      height: 26,
      paddingHorizontal: 9,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: T.radius.pill,
      backgroundColor: colors.tint,
    },
    countPillText: { color: colors.tintText, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },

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

    draftCard: {
      padding: 16,
      gap: 12,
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
    draftTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    channelPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: T.radius.pill,
      backgroundColor: colors.tint,
    },
    channelPillText: { color: colors.tintText, fontSize: 11, fontWeight: '800' },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: T.radius.pill,
      backgroundColor: warningSoft,
    },
    statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: warning },
    statusPillText: { color: warning, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
    draftContent: { color: colors.text, fontSize: 15, lineHeight: 22 },
    metaList: { gap: 7 },
    metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    metaLabel: { color: colors.muted, fontSize: 12, minWidth: 74 },
    metaValue: { flex: 1, color: colors.text, fontSize: 12.5, lineHeight: 18 },
    copyButton: {
      alignSelf: 'flex-start',
      minHeight: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 12,
      borderRadius: T.radius.control,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceRaised,
    },
    copyButtonText: { color: colors.tintText, fontSize: 12.5, fontWeight: '700' },

    loadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 24 },
    loadingText: { color: colors.muted, fontSize: 13 },

    reviewCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      padding: 14,
      borderRadius: T.radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    reviewStatus: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
    reviewDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: warning },
    reviewDotDone: { backgroundColor: colors.green },
    reviewText: { color: warning, fontSize: 13, fontWeight: '700', flex: 1 },
    reviewButton: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 14,
      borderRadius: T.radius.control,
      backgroundColor: colors.pink,
    },
    reviewButtonText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },

    section: {
      padding: 16,
      gap: 10,
      borderRadius: T.radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '800', letterSpacing: -0.1 },
    sectionBody: { color: colors.text, fontSize: 14.5, lineHeight: 22 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      color: colors.tintText,
      fontSize: 12,
      fontWeight: '700',
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: T.radius.pill,
      backgroundColor: colors.tint,
      overflow: 'hidden',
    },
  });
}
