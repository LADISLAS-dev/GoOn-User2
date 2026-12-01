import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Check, ChevronLeft, Plus, Sparkles } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLanguage } from '../context/LanguageContext';
import {
  createCompanyMarketingDraft,
  getCompanyAiContentDraft,
  getCompanyMarketingDrafts,
  updateCompanyAiContentDraftReview,
} from '../services/api';

const MARKETING_CHANNELS = ['instagram', 'facebook', 'whatsapp', 'linkedin', 'email'];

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
  const styles = useMemo(() => createStyles(), []);
  const copy = isFrench
    ? { title: 'Brouillons IA', subtitle: 'Suggestions privées à vérifier avant toute publication.', loading: 'Chargement…', empty: 'Aucun brouillon de contenu IA pour cette entreprise.', error: 'Impossible de charger le brouillon IA.', retry: 'Réessayer', markReviewed: 'Marquer comme relu', reviewed: 'Relu par le propriétaire', pending: 'À relire', highlights: 'Atouts suggérés à vérifier', categories: 'Catégories suggérées', products: 'Idées de produits', tags: 'Tags métier', logo: 'Pistes de logo', cover: 'Pistes de couverture', welcome: 'Message d’accueil', notifications: 'Notifications suggérées', policies: 'Politiques proposées', faq: 'FAQ proposée', terms: 'Conditions d’utilisation', privacy: 'Confidentialité', back: 'Retour', draftOnly: 'Les atouts, produits, politiques et FAQ restent des brouillons. Rien n’est publié automatiquement.' }
    : { title: 'AI drafts', subtitle: 'Private suggestions to review before anything is published.', loading: 'Loading…', empty: 'No AI content draft for this company.', error: 'Unable to load the AI draft.', retry: 'Retry', markReviewed: 'Mark as reviewed', reviewed: 'Reviewed by owner', pending: 'Needs review', highlights: 'Suggested strengths to review', categories: 'Suggested categories', products: 'Product ideas', tags: 'Business tags', logo: 'Logo concepts', cover: 'Cover concepts', welcome: 'Welcome message', notifications: 'Suggested notifications', policies: 'Suggested policies', faq: 'Suggested FAQ', terms: 'Terms of service', privacy: 'Privacy policy', back: 'Back', draftOnly: 'Highlights, products, policies, and FAQs remain drafts. Nothing is published automatically.' };
  const marketingCopy = isFrench
    ? {
        title: 'Créer un brouillon marketing', audience: 'Audience', audiencePlaceholder: 'Ex. conducteurs locaux', objective: 'Objectif', objectivePlaceholder: 'Ex. présenter la location longue durée', schedule: 'Date souhaitée (facultative)', schedulePlaceholder: 'AAAA-MM-JJTHH:mm', budget: 'Budget indicatif (facultatif)', currency: 'Devise', create: 'Générer le brouillon', generating: 'Génération…', list: 'Brouillons marketing', empty: 'Aucun brouillon marketing.', draftOnly: 'Le contenu reste un brouillon. Rien n’est publié, programmé ou dépensé automatiquement.', error: 'Impossible de créer le brouillon marketing.', required: 'Choisis une audience et un objectif.', scheduleError: 'Indique une date future valide.', budgetError: 'Indique un budget valide.', channels: { instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', email: 'E-mail' }, draft: 'BROUILLON', audienceLabel: 'Audience', objectiveLabel: 'Objectif', scheduleLabel: 'Date souhaitée', budgetLabel: 'Budget indicatif',
      }
    : {
        title: 'Create a marketing draft', audience: 'Audience', audiencePlaceholder: 'E.g. local drivers', objective: 'Objective', objectivePlaceholder: 'E.g. introduce long-term rentals', schedule: 'Preferred date (optional)', schedulePlaceholder: 'YYYY-MM-DDTHH:mm', budget: 'Indicative budget (optional)', currency: 'Currency', create: 'Generate draft', generating: 'Generating…', list: 'Marketing drafts', empty: 'No marketing drafts yet.', draftOnly: 'Content stays a draft. Nothing is published, scheduled, or spent automatically.', error: 'Unable to create the marketing draft.', required: 'Enter an audience and objective.', scheduleError: 'Enter a valid future date.', budgetError: 'Enter a valid budget.', channels: { instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', email: 'Email' }, draft: 'DRAFT', audienceLabel: 'Audience', objectiveLabel: 'Objective', scheduleLabel: 'Preferred date', budgetLabel: 'Indicative budget',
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

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.header} edges={['top']}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back}><ChevronLeft size={21} color="#202823" /></TouchableOpacity>
        <View style={styles.headerCopy}><Text style={styles.title}>{copy.title}</Text><Text style={styles.subtitle}>{copy.subtitle}</Text></View>
      </SafeAreaView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && !draft ? <ActivityIndicator style={styles.loader} color="#176B55" /> : null}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.marketingComposer}>
            <View style={styles.marketingHeading}>
              <Sparkles size={18} color="#176B55" />
              <Text style={styles.marketingTitle}>{marketingCopy.title}</Text>
            </View>
            <Text style={styles.marketingHint}>{marketingCopy.draftOnly}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.channelRow}>
              {MARKETING_CHANNELS.map((channel) => (
                <TouchableOpacity key={channel} style={[styles.channelChip, marketingChannel === channel && styles.channelChipActive]} onPress={() => setMarketingChannel(channel)} accessibilityRole="button" accessibilityState={{ selected: marketingChannel === channel }}>
                  <Text style={[styles.channelChipText, marketingChannel === channel && styles.channelChipTextActive]}>{marketingCopy.channels[channel]}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <Text style={styles.marketingLabel}>{marketingCopy.audience}</Text>
            <TextInput value={marketingAudience} onChangeText={setMarketingAudience} placeholder={marketingCopy.audiencePlaceholder} placeholderTextColor="#68756B" selectionColor="#176B55" style={[styles.marketingInput, styles.aiInputContrast]} maxLength={120} />
            <Text style={styles.marketingLabel}>{marketingCopy.objective}</Text>
            <TextInput value={marketingObjective} onChangeText={setMarketingObjective} placeholder={marketingCopy.objectivePlaceholder} placeholderTextColor="#68756B" selectionColor="#176B55" style={[styles.marketingInput, styles.aiInputContrast, styles.marketingTextArea]} multiline maxLength={180} textAlignVertical="top" />
            <Text style={styles.marketingLabel}>{marketingCopy.schedule}</Text>
            <TextInput value={marketingSchedule} onChangeText={setMarketingSchedule} placeholder={marketingCopy.schedulePlaceholder} placeholderTextColor="#68756B" selectionColor="#176B55" style={[styles.marketingInput, styles.aiInputContrast]} />
            <Text style={styles.marketingLabel}>{marketingCopy.budget}</Text>
            <View style={styles.budgetRow}>
              <TextInput value={marketingBudget} onChangeText={setMarketingBudget} placeholder="0" placeholderTextColor="#68756B" selectionColor="#176B55" style={[styles.marketingInput, styles.aiInputContrast, styles.budgetInput]} keyboardType="decimal-pad" />
              <TextInput value={marketingCurrency} onChangeText={(value) => setMarketingCurrency(value.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase())} placeholder="USD" placeholderTextColor="#68756B" selectionColor="#176B55" style={[styles.marketingInput, styles.aiInputContrast, styles.currencyInput]} autoCapitalize="characters" maxLength={3} accessibilityLabel={marketingCopy.currency} />
            </View>
            {marketingError ? <Text style={styles.error}>{marketingError}</Text> : null}
            <TouchableOpacity style={[styles.marketingButton, marketingSaving && { opacity: 0.6 }]} onPress={createMarketingDraft} disabled={marketingSaving} accessibilityRole="button">
              {marketingSaving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Plus size={16} color="#FFFFFF" /><Text style={styles.marketingButtonText}>{marketingCopy.create}</Text></>}
            </TouchableOpacity>
          </View>
          <View style={styles.marketingListHeader}><Text style={styles.marketingTitle}>{marketingCopy.list}</Text><Text style={styles.marketingCount}>{marketingDrafts.length}</Text></View>
          {!marketingDrafts.length ? <Text style={styles.marketingEmpty}>{marketingCopy.empty}</Text> : marketingDrafts.map((marketingDraft) => (
            <View key={String(marketingDraft._id)} style={styles.marketingDraftCard}>
              <View style={styles.marketingDraftMeta}><Text style={styles.marketingDraftChannel}>{marketingCopy.channels[marketingDraft.channel] || marketingDraft.channel}</Text><Text style={styles.marketingDraftStatus}>{marketingCopy.draft}</Text></View>
              <Text style={styles.marketingDraftContent}>{marketingDraft.content}</Text>
              <Text style={styles.marketingDraftDetails}>{marketingCopy.audienceLabel}: {marketingDraft.audience} · {marketingCopy.objectiveLabel}: {marketingDraft.objective}</Text>
              {marketingDraft.scheduleAt ? <Text style={styles.marketingDraftDetails}>{marketingCopy.scheduleLabel}: {new Date(marketingDraft.scheduleAt).toLocaleString(isFrench ? 'fr-FR' : 'en-US')}</Text> : null}
              {marketingDraft.budgetMinor != null ? <Text style={styles.marketingDraftDetails}>{marketingCopy.budgetLabel}: {(marketingDraft.budgetMinor / getCurrencyScale(marketingDraft.currency)).toLocaleString(isFrench ? 'fr-FR' : 'en-US')} {marketingDraft.currency}</Text> : null}
            </View>
          ))}
          {loading && draft ? <ActivityIndicator style={styles.loader} color="#176B55" /> : null}
          {draft ? (
            <>
          <View style={styles.notice}><Text style={styles.noticeText}>{copy.draftOnly}</Text></View>
          <View style={styles.reviewStatus}>
            <Text style={[styles.statusText, draft.reviewed && styles.reviewedText]}>{draft.reviewed ? copy.reviewed : copy.pending}</Text>
            {!draft.reviewed ? <TouchableOpacity style={styles.reviewButton} onPress={markReviewed} disabled={saving}>
              {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Check size={15} color="#FFFFFF" /><Text style={styles.reviewButtonText}>{copy.markReviewed}</Text></>}
            </TouchableOpacity> : null}
          </View>
          <DraftSection title={copy.categories} values={draft.suggestedCategories} styles={styles} />
          <DraftSection title={copy.highlights} values={draft.businessHighlights} styles={styles} />
          <DraftSection title={copy.tags} values={draft.businessTags} styles={styles} />
          <DraftSection title={copy.products} values={(draft.suggestedProducts || []).map((product) => `${product.name}${product.category ? ` · ${product.category}` : ''}${product.description ? ` — ${product.description}` : ''}${product.suggestedPrice == null ? '' : ` · ${product.suggestedPrice} ${product.currency || ''}`}`)} styles={styles} />
          <DraftText title={copy.logo} value={(draft.logoIdeas || []).join('\n')} styles={styles} />
          <DraftText title={copy.cover} value={(draft.coverImageIdeas || []).join('\n')} styles={styles} />
          <DraftText title={copy.welcome} value={draft.welcomeMessage} styles={styles} />
          <DraftText title={copy.notifications} value={(draft.defaultNotifications || []).map((item) => `${item.title}: ${item.message}`).join('\n')} styles={styles} />
          <DraftText title={copy.policies} value={(draft.policies || []).map((item) => `${item.title}\n${item.content}`).join('\n\n')} styles={styles} />
          <DraftText title={copy.faq} value={(draft.faqs || []).map((item) => `${item.question}\n${item.answer}`).join('\n\n')} styles={styles} />
          <DraftText title={copy.terms} value={draft.termsOfService} styles={styles} />
          <DraftText title={copy.privacy} value={draft.privacyPolicy} styles={styles} />
            </>
          ) : !loading ? <View style={styles.emptyState}><Sparkles size={24} color="#176B55" /><Text style={styles.emptyText}>{copy.empty}</Text></View> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function DraftSection({ title, values = [], styles }) {
  if (!values.length) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.chips}>{values.map((value, index) => <Text key={`${value}-${index}`} style={styles.chip}>{value}</Text>)}</View>
    </View>
  );
}

function DraftText({ title, value, styles }) {
  if (!value) return null;
  return <View style={styles.section}><Text style={styles.sectionTitle}>{title}</Text><Text style={styles.sectionBody}>{value}</Text></View>;
}

function createStyles() {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: '#F5F7F4' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 15, paddingVertical: 13, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E1E9E2' },
    backButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#EFF3EF' },
    headerCopy: { flex: 1 },
    title: { color: '#202823', fontSize: 18, fontWeight: '800' },
    subtitle: { color: '#68756B', fontSize: 11, marginTop: 3 },
    content: { padding: 14, gap: 10, paddingBottom: 160 },
    marketingComposer: { padding: 14, gap: 8, borderRadius: 10, borderWidth: 1, borderColor: '#D5E4DA', backgroundColor: '#FFFFFF' },
    marketingHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    marketingTitle: { color: '#27342B', fontSize: 14, fontWeight: '800', flex: 1 },
    marketingHint: { color: '#68756B', fontSize: 11, lineHeight: 16, marginBottom: 3 },
    marketingLabel: { color: '#34433A', fontSize: 11, fontWeight: '800', marginTop: 4 },
    channelRow: { flexDirection: 'row', gap: 6, paddingRight: 4 },
    channelChip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#DFE7E1', backgroundColor: '#FFFFFF' },
    channelChipActive: { borderColor: '#176B55', backgroundColor: '#E8F2ED' },
    channelChipText: { color: '#68756B', fontSize: 10, fontWeight: '700' },
    channelChipTextActive: { color: '#176B55' },
    marketingInput: { minHeight: 40, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#DFE7E1', color: '#27342B', backgroundColor: '#FFFFFF', fontSize: 12 },
    aiInputContrast: { color: '#1A1A2E', backgroundColor: '#F7FAF8' },
    marketingTextArea: { minHeight: 68, paddingTop: 9 },
    budgetRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    budgetInput: { flex: 1 },
    currencyInput: { width: 72, textAlign: 'center' },
    marketingCurrencyLabel: { color: '#68756B', fontSize: 10 },
    marketingButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 5, borderRadius: 8, backgroundColor: '#176B55' },
    marketingButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    marketingListHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
    marketingCount: { color: '#68756B', fontSize: 11, fontWeight: '800' },
    marketingEmpty: { color: '#68756B', fontSize: 12, lineHeight: 17, padding: 12, textAlign: 'center' },
    marketingDraftCard: { padding: 13, borderRadius: 10, borderWidth: 1, borderColor: '#DDE6DF', backgroundColor: '#FFFFFF', gap: 7 },
    marketingDraftMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    marketingDraftChannel: { color: '#176B55', fontSize: 11, fontWeight: '800' },
    marketingDraftStatus: { color: '#805A15', fontSize: 9, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 8, backgroundColor: '#FFF4DF' },
    marketingDraftContent: { color: '#27342B', fontSize: 13, lineHeight: 19 },
    marketingDraftDetails: { color: '#68756B', fontSize: 10, lineHeight: 15 },
    notice: { padding: 12, borderRadius: 9, backgroundColor: '#FFF4DF' },
    noticeText: { color: '#805A15', fontSize: 12, lineHeight: 18 },
    reviewStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 5 },
    statusText: { color: '#98631D', fontSize: 12, fontWeight: '800' },
    reviewedText: { color: '#176B55' },
    reviewButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#176B55' },
    reviewButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    section: { padding: 13, borderRadius: 10, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    sectionTitle: { color: '#27342B', fontSize: 13, fontWeight: '800', marginBottom: 7 },
    sectionBody: { color: '#48564C', fontSize: 13, lineHeight: 19 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { color: '#176B55', fontSize: 11, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 6, borderRadius: 14, backgroundColor: '#E8F2ED' },
    error: { color: '#A83232', margin: 14, fontSize: 12 },
    loader: { marginTop: 40 },
    emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 30 },
    emptyText: { color: '#68756B', fontSize: 14, textAlign: 'center' },
  });
}
