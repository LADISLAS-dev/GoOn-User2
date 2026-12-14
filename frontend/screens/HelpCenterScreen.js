import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowRight, Bug, ChevronDown, ChevronLeft, ChevronUp, HelpCircle, Lightbulb, MessageCircle,
  PlayCircle, Search, Send, Star, ThumbsUp,
} from 'lucide-react-native';
import TopStrip from '../components/TopStrip';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';
import {
  getGrowthAnnouncements, getGrowthHelp, submitGrowthFeedback,
} from '../services/api';
import {
  articleSteps, filterHelpArticles, helpCategoryLabel, HELP_CATEGORY_ORDER, safeArticleSummary,
} from '../utils/growthFormat';

const ACCENT = '#8F2AC3';
const FALLBACK_ARTICLES = [
  {
    slug: 'bienvenue-sur-goon', category: 'getting_started', title: 'Bienvenue sur GoOn',
    summary: 'Découvrez les bases de l’application en quelques minutes.',
    body: 'GoOn rassemble les commerces, les rendez-vous, les commandes, les récompenses et les offres près de vous.',
    steps: ['Créez votre compte.', 'Choisissez vos catégories favorites.', 'Ouvrez l’onglet Pour vous.'],
  },
  {
    slug: 'personnaliser-pour-vous', category: 'getting_started', title: 'Personnaliser la page Pour vous',
    summary: 'Choisissez vos centres d’intérêt et masquez les suggestions inutiles.',
    body: 'Vous pouvez masquer une suggestion à tout moment depuis la page Pour vous.',
    steps: ['Ouvrez Mon profil.', 'Choisissez Personnaliser mon accueil.', 'Sélectionnez vos catégories.'],
  },
  {
    slug: 'comprendre-les-recompenses', category: 'rewards', title: 'Comprendre GoOn Rewards',
    summary: 'Gagner et utiliser des points.',
    body: 'Les points sont crédités après une commande payée, un rendez-vous honoré ou un parrainage.',
    steps: ['Consulter son solde.', 'Choisir une récompense.', 'La présenter au commerce.'],
  },
];

const FEEDBACK_TYPES = [
  { key: 'suggestion', icon: Lightbulb, fr: 'Suggestion', en: 'Suggestion' },
  { key: 'bug', icon: Bug, fr: 'Bug', en: 'Bug' },
  { key: 'nps', icon: Star, fr: 'Note NPS', en: 'NPS score' },
  { key: 'feature_vote', icon: ThumbsUp, fr: 'Idée à voter', en: 'Vote an idea' },
];

export default function HelpCenterScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const { colors, isDark } = useTheme();
  const { user, isGuest } = useUser();
  const isFrench = activeLanguage === 'fr';
  const [articles, setArticles] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [expanded, setExpanded] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedbackType, setFeedbackType] = useState('suggestion');
  const [score, setScore] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [feedbackState, setFeedbackState] = useState('');
  const palette = useMemo(() => ({
    background: isDark ? '#100D13' : '#F8F0FF',
    surface: isDark ? '#19151D' : '#FFFFFF',
    border: isDark ? '#30283B' : '#E9DDF5',
    text: isDark ? '#F6F2FA' : '#1A1A2E',
    muted: isDark ? '#A9A1B3' : '#6B6B8A',
    accent: ACCENT,
  }), [isDark]);
  const copy = isFrench ? {
    title: 'Centre d’aide', subtitle: 'FAQ, guides, tutoriels et support GoOn.',
    search: 'Rechercher une réponse…', all: 'Tout', noResult: 'Aucun article ne correspond. Essayez un autre mot ou contactez le support.',
    loading: 'Chargement du centre d’aide…', error: 'Le centre d’aide est momentanément indisponible. Les articles essentiels restent affichés.',
    steps: 'Étapes', watch: 'Regarder le tutoriel', support: 'Contacter le support', supportHint: 'Une question qui n’est pas dans la FAQ ?',
    feedbackTitle: 'Votre avis compte', feedbackHint: 'Signalez un bug, proposez une idée ou notez GoOn.',
    placeholder: 'Décrivez votre retour…', send: 'Envoyer', sent: 'Merci, votre retour est enregistré.', login: 'Connectez-vous pour envoyer un retour.',
    score: 'Note sur 10', back: 'Retour', announcement: 'Annonce GoOn',
  } : {
    title: 'Help center', subtitle: 'FAQ, guides, tutorials and GoOn support.',
    search: 'Search for an answer…', all: 'All', noResult: 'No article matches. Try another word or contact support.',
    loading: 'Loading the help center…', error: 'The help center is temporarily unavailable. Essential articles remain available.',
    steps: 'Steps', watch: 'Watch tutorial', support: 'Contact support', supportHint: 'A question not covered by the FAQ?',
    feedbackTitle: 'Your feedback matters', feedbackHint: 'Report a bug, suggest an idea or rate GoOn.',
    placeholder: 'Describe your feedback…', send: 'Send', sent: 'Thank you, your feedback is saved.', login: 'Sign in to send feedback.',
    score: 'Score out of 10', back: 'Back', announcement: 'GoOn announcement',
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    getGrowthHelp({ audience: 'user', limit: 100 })
      .then((rows) => { if (active) { setArticles(rows.length ? rows : FALLBACK_ARTICLES); setError(''); } })
      .catch(() => { if (active) { setArticles(FALLBACK_ARTICLES); setError(copy.error); } })
      .finally(() => { if (active) setLoading(false); });
    getGrowthAnnouncements().then((rows) => { if (active) setAnnouncements(Array.isArray(rows) ? rows : []); }).catch(() => {});
    return () => { active = false; };
  }, [copy.error]);

  const visible = useMemo(() => filterHelpArticles(articles, query).filter((article) => category === 'all' || article.category === category), [articles, query, category]);
  const categories = useMemo(() => ['all', ...HELP_CATEGORY_ORDER.filter((key) => articles.some((article) => article.category === key))], [articles]);

  const sendFeedback = async () => {
    if (isGuest || !user) { setFeedbackState(copy.login); return; }
    if (!message.trim()) return;
    setSending(true);
    setFeedbackState('');
    try {
      await submitGrowthFeedback({
        type: feedbackType,
        score: feedbackType === 'nps' ? Number(score || 0) : undefined,
        message: message.trim(),
        title: feedbackType === 'bug' ? 'Bug signalé depuis le centre d’aide' : 'Retour centre d’aide',
      });
      setMessage('');
      setScore('');
      setFeedbackState(copy.sent);
    } catch (submitError) {
      setFeedbackState(submitError?.response?.data?.error || copy.error);
    } finally {
      setSending(false);
    }
  };

  const styles = useMemo(() => createStyles(palette), [palette]);

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <TopStrip color={palette.surface} />
      <View style={styles.header}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={copy.back}>
          <ChevronLeft size={21} color={palette.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
        </View>
        <HelpCircle size={23} color={ACCENT} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {announcements[0] ? (
          <View style={styles.announcement}>
            <Text style={styles.announcementLabel}>{copy.announcement}</Text>
            <Text style={styles.announcementTitle}>{announcements[0].title}</Text>
            <Text style={styles.announcementBody} numberOfLines={2}>{announcements[0].body}</Text>
          </View>
        ) : null}

        <View style={styles.searchBox}>
          <Search size={18} color={palette.muted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder={copy.search}
            placeholderTextColor={palette.muted}
            returnKeyType="search"
            accessibilityLabel={copy.search}
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {categories.map((key) => (
            <TouchableOpacity key={key} style={[styles.chip, category === key && styles.chipActive]} onPress={() => setCategory(key)} accessibilityRole="button">
              <Text style={[styles.chipText, category === key && styles.chipTextActive]}>{key === 'all' ? copy.all : helpCategoryLabel(key, isFrench)}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {loading && !articles.length ? <ActivityIndicator color={ACCENT} style={{ marginTop: 26 }} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!loading && !visible.length ? <Text style={styles.empty}>{copy.noResult}</Text> : null}

        {visible.map((article) => {
          const isOpen = expanded === article.slug;
          const steps = articleSteps(article);
          return (
            <View key={article.slug} style={styles.article}>
              <TouchableOpacity style={styles.articleHead} activeOpacity={0.82} onPress={() => setExpanded(isOpen ? '' : article.slug)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.category}>{helpCategoryLabel(article.category, isFrench)}</Text>
                  <Text style={styles.articleTitle}>{article.title}</Text>
                  <Text style={styles.articleSummary} numberOfLines={isOpen ? undefined : 2}>{safeArticleSummary(article, isFrench)}</Text>
                </View>
                {isOpen ? <ChevronUp size={18} color={palette.muted} /> : <ChevronDown size={18} color={palette.muted} />}
              </TouchableOpacity>
              {isOpen ? (
                <View style={styles.articleBody}>
                  {article.body ? <Text style={styles.bodyText}>{article.body}</Text> : null}
                  {steps.length ? <Text style={styles.stepsTitle}>{copy.steps}</Text> : null}
                  {steps.map((step, stepIndex) => (
                    <View key={`${article.slug}-${stepIndex}`} style={styles.stepRow}>
                      <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{stepIndex + 1}</Text></View>
                      <Text style={styles.stepText}>{step}</Text>
                    </View>
                  ))}
                  {article.videoUrl ? (
                    <TouchableOpacity style={styles.videoButton} onPress={() => Linking.openURL(article.videoUrl).catch(() => {})} accessibilityRole="button">
                      <PlayCircle size={18} color={ACCENT} />
                      <Text style={styles.videoText}>{copy.watch}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}

        <View style={styles.supportCard}>
          <MessageCircle size={22} color={ACCENT} />
          <View style={{ flex: 1 }}>
            <Text style={styles.supportTitle}>{copy.supportHint}</Text>
            <Text style={styles.supportBody}>{copy.subtitle}</Text>
          </View>
          <TouchableOpacity style={styles.supportButton} onPress={() => navigation.navigate('SupportCenter', { audience: route?.params?.audience || 'client' })} accessibilityRole="button">
            <Text style={styles.supportButtonText}>{copy.support}</Text>
            <ArrowRight size={15} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        <View style={styles.feedbackCard}>
          <Text style={styles.feedbackTitle}>{copy.feedbackTitle}</Text>
          <Text style={styles.feedbackHint}>{copy.feedbackHint}</Text>
          <View style={styles.feedbackTypes}>
            {FEEDBACK_TYPES.map((item) => {
              const Icon = item.icon;
              const active = feedbackType === item.key;
              return (
                <TouchableOpacity key={item.key} style={[styles.feedbackType, active && styles.feedbackTypeActive]} onPress={() => setFeedbackType(item.key)} accessibilityRole="button" accessibilityState={{ selected: active }}>
                  <Icon size={15} color={active ? ACCENT : palette.muted} />
                  <Text style={[styles.feedbackTypeText, active && { color: ACCENT }]}>{isFrench ? item.fr : item.en}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {feedbackType === 'nps' ? (
            <>
              <Text style={styles.inputLabel}>{copy.score}</Text>
              <TextInput style={styles.scoreInput} value={score} onChangeText={setScore} keyboardType="number-pad" maxLength={2} placeholder="0–10" placeholderTextColor={palette.muted} />
            </>
          ) : null}
          <TextInput
            style={styles.feedbackInput}
            value={message}
            onChangeText={setMessage}
            placeholder={copy.placeholder}
            placeholderTextColor={palette.muted}
            multiline
            maxLength={4000}
          />
          {feedbackState ? <Text style={styles.feedbackState}>{feedbackState}</Text> : null}
          <TouchableOpacity style={[styles.sendButton, (sending || !message.trim()) && { opacity: 0.55 }]} onPress={sendFeedback} disabled={sending || !message.trim()} accessibilityRole="button">
            {sending ? <ActivityIndicator color="#FFFFFF" /> : <><Send size={16} color="#FFFFFF" /><Text style={styles.sendText}>{copy.send}</Text></>}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: palette.background },
    header: {
      flexDirection: 'row', alignItems: 'flex-start', gap: 12,
      paddingHorizontal: 18, paddingTop: 10, paddingBottom: 14,
      backgroundColor: palette.surface,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border,
    },
    back: { width: 38, height: 38, borderRadius: 19, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: 'center', justifyContent: 'center' },
    title: { color: palette.text, fontSize: 23, fontWeight: '800' },
    subtitle: { color: palette.muted, fontSize: 12, marginTop: 4, lineHeight: 17 },
    content: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 30 },
    announcement: { backgroundColor: '#EFE2FF', borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: '#D9BDF5' },
    announcementLabel: { color: ACCENT, fontSize: 10, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
    announcementTitle: { color: '#251A34', fontSize: 15, fontWeight: '800', marginTop: 4 },
    announcementBody: { color: '#5D4A73', fontSize: 12, lineHeight: 18, marginTop: 3 },
    searchBox: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: 15, paddingHorizontal: 13, minHeight: 48 },
    searchInput: { flex: 1, color: palette.text, fontSize: 14, paddingVertical: 8 },
    chips: { gap: 8, paddingVertical: 14 },
    chip: { borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
    chipActive: { backgroundColor: ACCENT, borderColor: ACCENT },
    chipText: { color: palette.muted, fontSize: 12, fontWeight: '600' },
    chipTextActive: { color: '#FFFFFF' },
    error: { color: '#8B2B24', backgroundColor: '#FDE8E7', borderRadius: 10, padding: 10, fontSize: 12, marginBottom: 10 },
    empty: { color: palette.muted, fontSize: 13, textAlign: 'center', marginVertical: 28 },
    article: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.border, marginBottom: 10, overflow: 'hidden' },
    articleHead: { flexDirection: 'row', gap: 10, padding: 14 },
    category: { color: ACCENT, fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
    articleTitle: { color: palette.text, fontSize: 15, fontWeight: '800', marginTop: 4 },
    articleSummary: { color: palette.muted, fontSize: 12, lineHeight: 18, marginTop: 5 },
    articleBody: { paddingHorizontal: 14, paddingBottom: 15, borderTopWidth: 1, borderTopColor: palette.border, paddingTop: 12 },
    bodyText: { color: palette.text, fontSize: 13, lineHeight: 20 },
    stepsTitle: { color: palette.text, fontSize: 12, fontWeight: '800', marginTop: 14, marginBottom: 7 },
    stepRow: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', marginTop: 7 },
    stepNumber: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#EFE2FF', alignItems: 'center', justifyContent: 'center' },
    stepNumberText: { color: ACCENT, fontSize: 10, fontWeight: '800' },
    stepText: { flex: 1, color: palette.muted, fontSize: 12, lineHeight: 18 },
    videoButton: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 14, alignSelf: 'flex-start', backgroundColor: '#F5EAFF', borderRadius: 10, paddingHorizontal: 11, paddingVertical: 8 },
    videoText: { color: ACCENT, fontSize: 12, fontWeight: '700' },
    supportCard: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.border, padding: 14, marginTop: 8 },
    supportTitle: { color: palette.text, fontSize: 13, fontWeight: '800' },
    supportBody: { color: palette.muted, fontSize: 11, marginTop: 2 },
    supportButton: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: ACCENT, borderRadius: 11, paddingHorizontal: 10, paddingVertical: 9 },
    supportButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
    feedbackCard: { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.border, padding: 15, marginTop: 14 },
    feedbackTitle: { color: palette.text, fontSize: 17, fontWeight: '800' },
    feedbackHint: { color: palette.muted, fontSize: 12, lineHeight: 18, marginTop: 5 },
    feedbackTypes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 13 },
    feedbackType: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 10, paddingVertical: 7 },
    feedbackTypeActive: { borderColor: ACCENT, backgroundColor: '#F5EAFF' },
    feedbackTypeText: { color: palette.muted, fontSize: 11, fontWeight: '600' },
    inputLabel: { color: palette.text, fontSize: 11, fontWeight: '700', marginTop: 12, marginBottom: 5 },
    scoreInput: { borderWidth: 1, borderColor: palette.border, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 8, color: palette.text, width: 90 },
    feedbackInput: { borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 12, minHeight: 88, color: palette.text, fontSize: 13, textAlignVertical: 'top', marginTop: 12 },
    feedbackState: { color: ACCENT, fontSize: 12, marginTop: 9 },
    sendButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: ACCENT, borderRadius: 12, minHeight: 44, marginTop: 12 },
    sendText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  });
}
