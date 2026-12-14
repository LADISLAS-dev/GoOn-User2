import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { ArrowLeft, Bell, Building2, ClipboardList, Compass, CreditCard, LifeBuoy, MessageCircle, Minus, PackageCheck, Paperclip, Plus, Search, SearchX, Send, UserRound, X } from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useUser } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { auth } from '../services/firebase';
import { API_URL } from '../env';
import {
  createSupportTicket,
  getMyCompany,
  getSupportTicket,
  getSupportTicketAttachmentDownload,
  getSupportTickets,
  replyToSupportTicket,
  uploadSupportTicketAttachment,
} from '../services/api';

const CATEGORY_KEYS = {
  client: ['account', 'order', 'payment', 'refund', 'store', 'general'],
  professional: ['store', 'products', 'services', 'payment', 'business_profile', 'technical', 'general'],
};

const HELP_TOPICS = [
  { key: 'all', icon: LifeBuoy, fr: 'Tout', en: 'All topics' },
  { key: 'account', icon: UserRound, fr: 'Compte', en: 'Account' },
  { key: 'discover', icon: Compass, fr: 'Découverte', en: 'Discover' },
  { key: 'orders', icon: PackageCheck, fr: 'Commandes', en: 'Orders' },
  { key: 'payments', icon: CreditCard, fr: 'Paiements', en: 'Payments' },
  { key: 'professional', icon: Building2, fr: 'GoOn Pro', en: 'GoOn Pro' },
  { key: 'notifications', icon: Bell, fr: 'Notifications', en: 'Notifications' },
];

const HELP_ARTICLES = [
  {
    id: 'edit-profile', topic: 'account', terms: 'profile name photo avatar settings',
    fr: { title: 'Modifier mon profil', body: 'Ouvrez le menu, puis Paramètres > Profil pour modifier votre nom, votre photo et les informations de votre compte.' },
    en: { title: 'Update my profile', body: 'Open the menu, then Settings > Profile to update your name, photo, and account details.' },
  },
  {
    id: 'find-business', topic: 'discover', terms: 'search nearby location city store business',
    fr: { title: 'Trouver un commerce près de moi', body: 'Sur l’accueil, ouvrez Découvrir les entreprises pour parcourir les commerces. Vous pouvez choisir une ville ou une zone depuis votre profil ou l’écran Découvrir.' },
    en: { title: 'Find a business near me', body: 'On Home, open Discover businesses to browse businesses. You can choose a city or area from your profile or the Discover screen.' },
  },
  {
    id: 'track-order', topic: 'orders', terms: 'track delivery purchase status',
    fr: { title: 'Suivre une commande', body: 'Ouvrez le menu puis Mes commandes. Sélectionnez une commande pour consulter les informations disponibles. Pour un problème précis, contactez le support avec sa référence.' },
    en: { title: 'Track an order', body: 'Open the menu and choose My orders. Select an order to view its available details. For a specific issue, contact support and include the order reference.' },
  },
  {
    id: 'payment-question', topic: 'payments', terms: 'charge refund card payment transaction',
    fr: { title: 'Question sur un paiement ou un remboursement', body: 'Envoyez une demande au support depuis cette page. Choisissez Paiement ou Remboursement et ajoutez la référence de la commande ou du paiement si vous l’avez.' },
    en: { title: 'Question about a payment or refund', body: 'Send a support request from this page. Choose Payment or Refund and include the order or payment reference if available.' },
  },
  {
    id: 'manage-pro', topic: 'professional', terms: 'subscription billing cancel renewal plan',
    fr: { title: 'Gérer mon abonnement GoOn Pro', body: 'Dans l’espace Pro, ouvrez Abonnement GoOn pour consulter votre formule. L’arrêt est programmé à la fin de la période en cours ; vous pouvez reprendre l’abonnement avant cette date.' },
    en: { title: 'Manage my GoOn Pro subscription', body: 'In Pro, open GoOn Subscription to review your plan. Cancellation is scheduled for the end of the current period; you can resume before that date.' },
  },
  {
    id: 'notifications', topic: 'notifications', terms: 'push alert notification settings',
    fr: { title: 'Je ne reçois pas les notifications', body: 'Vérifiez que les notifications GoOn sont autorisées dans les réglages de votre appareil. Vous pouvez aussi ouvrir Notification Labs depuis le menu pour consulter le diagnostic.' },
    en: { title: 'I am not receiving notifications', body: 'Check that GoOn notifications are allowed in your device settings. You can also open Notification Labs from the menu to review diagnostics.' },
  },
];

const COPY = {
  fr: {
    title: 'Centre d’aide', subtitle: 'GoOn Support', newTicket: 'Nouvelle demande', subject: 'Sujet',
    searchPlaceholder: 'Rechercher dans l’aide', welcome: 'Comment pouvons-nous vous aider ?', intro: 'Parcourez les réponses et contactez notre équipe si besoin.',
    topics: 'Rubriques', popular: 'Questions fréquentes', searchResults: 'Résultats de recherche', noResults: 'Aucun article ne correspond. Essayez d’autres mots ou contactez le support.',
    contactTitle: 'Besoin d’aide supplémentaire ?', contactDetail: 'Écrivez au support GoOn et suivez la réponse ici.', contactAction: 'Contacter le support', ticketsAction: 'Mes demandes',
    message: 'Décrivez votre problème', reference: 'Référence de commande ou paiement (facultatif)',
    send: 'Envoyer la demande', myTickets: 'Mes demandes', empty: 'Aucune demande pour le moment.',
    loading: 'Chargement…', loadError: 'Impossible de charger le Centre d’aide.', sendError: 'Impossible d’envoyer la demande.',
    reply: 'Votre réponse', replyAction: 'Répondre', noCompany: 'Aucune entreprise accessible pour cet espace.',
    login: 'Connectez-vous pour contacter le support.', attachment: 'Joindre un fichier', remove: 'Retirer',
    attachmentError: 'Impossible de joindre le fichier à la demande.', openAttachment: 'Ouvrir', status: {
      new: 'Nouvelle', open: 'Ouverte', awaiting_support: 'En attente du support',
      awaiting_requester: 'Votre réponse attendue', resolved: 'Résolue', closed: 'Fermée',
    }, category: {
      account: 'Compte', order: 'Commande', payment: 'Paiement', refund: 'Remboursement',
      store: 'Boutique', products: 'Produits', services: 'Services', business_profile: 'Fiche entreprise',
      technical: 'Problème technique', general: 'Question générale',
    },
  },
  en: {
    title: 'Help center', subtitle: 'GoOn Support', newTicket: 'New request', subject: 'Subject',
    searchPlaceholder: 'Search help articles', welcome: 'How can we help?', intro: 'Browse answers or contact our team if you need more help.',
    topics: 'Browse topics', popular: 'Popular questions', searchResults: 'Search results', noResults: 'No articles found. Try different words or contact support.',
    contactTitle: 'Still need help?', contactDetail: 'Message GoOn Support and follow the reply here.', contactAction: 'Contact support', ticketsAction: 'My requests',
    message: 'Describe your issue', reference: 'Order or payment reference (optional)',
    send: 'Send request', myTickets: 'My requests', empty: 'No requests yet.', loading: 'Loading…',
    loadError: 'Unable to load the help center.', sendError: 'Unable to send your request.',
    reply: 'Your reply', replyAction: 'Reply', noCompany: 'No business is available in this workspace.',
    login: 'Sign in to contact support.', attachment: 'Attach a file', remove: 'Remove',
    attachmentError: 'Unable to attach the file to your request.', openAttachment: 'Open', status: {
      new: 'New', open: 'Open', awaiting_support: 'Waiting for support', awaiting_requester: 'Your reply needed',
      resolved: 'Resolved', closed: 'Closed',
    }, category: {
      account: 'Account', order: 'Order', payment: 'Payment', refund: 'Refund', store: 'Store',
      products: 'Products', services: 'Services', business_profile: 'Business profile', technical: 'Technical issue', general: 'General question',
    },
  },
};

export default function SupportCenterScreen({ navigation, route }) {
  const { user, isGuest } = useUser();
  const { activeLanguage } = useLanguage();
  const { colors: themeColors, isDark } = useTheme();
  const tokens = GOON_DESIGN_TOKENS.color[isDark ? 'dark' : 'light'];
  const COLORS = {
    background: themeColors.background || tokens.background,
    surface: themeColors.surface || tokens.surface,
    surfaceRaised: themeColors.surfaceRaised || tokens.surfaceRaised,
    border: themeColors.border || tokens.border,
    ink: themeColors.text || tokens.text,
    inkSoft: themeColors.muted || tokens.textMuted,
    muted: themeColors.muted || tokens.textMuted,
    accent: themeColors.pink || GOON_DESIGN_TOKENS.color.brand,
    accentSoft: themeColors.tint || tokens.surfaceRaised,
    accentText: themeColors.tintText || (isDark ? tokens.text : GOON_DESIGN_TOKENS.color.brandPressed),
    onAccent: GOON_DESIGN_TOKENS.color.light.surface,
    danger: isDark ? tokens.text : GOON_DESIGN_TOKENS.color.danger,
  };
  const styles = createStyles(COLORS);
  const audience = route?.params?.audience === 'professional' ? 'professional' : 'client';
  const copy = COPY[activeLanguage === 'fr' ? 'fr' : 'en'];
  const [activeView, setActiveView] = useState(audience === 'professional' ? 'new-ticket' : 'home');
  const [companyId, setCompanyId] = useState(String(route?.params?.companyId || ''));
  const [tickets, setTickets] = useState([]);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [category, setCategory] = useState(audience === 'professional' ? 'technical' : 'general');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [reply, setReply] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [helpSearch, setHelpSearch] = useState('');
  const [activeHelpTopic, setActiveHelpTopic] = useState('all');
  const [expandedHelpArticle, setExpandedHelpArticle] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const loadTicketList = useCallback(async () => {
    if (isGuest) {
      setTickets([]);
      setLoading(false);
      setError('');
      return;
    }
    if (audience === 'professional' && !companyId) {
      setLoading(false);
      setError(copy.noCompany);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await getSupportTickets({
        requesterType: audience,
        ...(audience === 'professional' ? { companyId } : {}),
        page: 1,
        limit: 30,
      });
      setTickets(result?.data || []);
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [audience, companyId, copy.loadError, copy.login, copy.noCompany, isGuest]);

  useEffect(() => {
    if (audience !== 'professional' || companyId || isGuest) return undefined;
    let active = true;
    getMyCompany()
      .then((company) => {
        if (active) setCompanyId(String(company?._id || company?.id || '').trim());
      })
      .catch(() => {
        if (active) setError(copy.noCompany);
      });
    return () => { active = false; };
  }, [audience, companyId, copy.noCompany, isGuest]);

  useEffect(() => {
    if (activeView === 'tickets') loadTicketList();
  }, [activeView, loadTicketList]);

  useEffect(() => {
    const ticketId = String(route?.params?.ticketId || '').trim();
    if (!ticketId || isGuest) return;
    let active = true;
    getSupportTicket(ticketId)
      .then((ticket) => { if (active) setSelectedTicket(ticket); })
      .catch((loadError) => { if (active) setError(loadError?.response?.data?.error || copy.loadError); });
    return () => { active = false; };
  }, [copy.loadError, isGuest, route?.params?.ticketId]);

  useFocusEffect(useCallback(() => {
    const ticketId = selectedTicket?._id;
    if (!ticketId || isGuest || working) return undefined;
    let active = true;
    const refreshTicket = async () => {
      try {
        const latestTicket = await getSupportTicket(ticketId);
        if (active) setSelectedTicket(latestTicket);
      } catch (_) {}
    };
    refreshTicket();
    const interval = setInterval(refreshTicket, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isGuest, selectedTicket?._id, working]));

  const categories = useMemo(() => CATEGORY_KEYS[audience], [audience]);
  const ticketSubmitDisabled = isGuest || working || subject.trim().length < 4 || description.trim().length < 10 || loading || (audience === 'professional' && !companyId);
  const visibleHelpArticles = useMemo(() => {
    const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const query = normalize(helpSearch).trim();
    return HELP_ARTICLES.filter((article) => {
      if (activeHelpTopic !== 'all' && article.topic !== activeHelpTopic) return false;
      if (!query) return true;
      const localizedArticle = article[activeLanguage === 'fr' ? 'fr' : 'en'];
      return normalize(`${localizedArticle.title} ${localizedArticle.body} ${article.terms}`).includes(query);
    });
  }, [activeHelpTopic, activeLanguage, helpSearch]);

  const openSupportView = (view) => {
    if (isGuest) {
      navigation.navigate('Login');
      return;
    }
    setError('');
    setActiveView(view);
  };

  const chooseAttachment = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf', 'text/plain'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (!result?.canceled && result?.assets?.[0]) setAttachment(result.assets[0]);
    } catch (_) {
      Alert.alert(copy.title, copy.attachmentError);
    }
  };

  const attachToMessage = async (ticketId, messageId, file) => {
    if (!file) return;
    await uploadSupportTicketAttachment(ticketId, messageId, file);
  };

  const submitTicket = async () => {
    if (working) return;
    setWorking(true);
    setError('');
    try {
      const ticket = await createSupportTicket({
        requesterType: audience,
        ...(audience === 'professional' ? { companyId } : {}),
        subject,
        body: description,
        category,
        ...(reference.trim() ? {
          relatedEntityType: category === 'order' ? 'order' : category === 'payment' || category === 'refund' ? 'payment' : 'store',
          relatedEntityId: reference.trim(),
        } : {}),
      });
      setSubject('');
      setDescription('');
      setReference('');
      const selectedAttachment = attachment;
      setAttachment(null);
      let ticketForView = ticket;
      let attachmentErrorMessage = '';
      if (selectedAttachment && ticket?.messages?.[0]?._id) {
        try {
          await attachToMessage(ticket._id, ticket.messages[0]._id, selectedAttachment);
          ticketForView = await getSupportTicket(ticket._id).catch(() => ticket);
        } catch (attachmentError) {
          attachmentErrorMessage = attachmentError?.response?.data?.error || attachmentError?.message || copy.attachmentError;
        }
      }
      await loadTicketList();
      setSelectedTicket(ticketForView);
      if (attachmentErrorMessage) setError(attachmentErrorMessage);
    } catch (submitError) {
      setError(submitError?.response?.data?.error || submitError?.message || (attachment ? copy.attachmentError : copy.sendError));
    } finally {
      setWorking(false);
    }
  };

  const submitReply = async () => {
    if (!selectedTicket || working) return;
    setWorking(true);
    setError('');
    try {
      const result = await replyToSupportTicket(selectedTicket._id, reply);
      setReply('');
      const selectedAttachment = attachment;
      setAttachment(null);
      let attachmentErrorMessage = '';
      if (selectedAttachment && result?.messageId) {
        try {
          await attachToMessage(selectedTicket._id, result.messageId, selectedAttachment);
        } catch (attachmentError) {
          attachmentErrorMessage = attachmentError?.response?.data?.error || attachmentError?.message || copy.attachmentError;
        }
      }
      setSelectedTicket(await getSupportTicket(selectedTicket._id));
      await loadTicketList();
      if (attachmentErrorMessage) setError(attachmentErrorMessage);
    } catch (replyError) {
      setError(replyError?.response?.data?.error || replyError?.message || copy.attachmentError);
    } finally {
      setWorking(false);
    }
  };

  const openAttachment = async (message, file) => {
    try {
      const path = `/support/tickets/${encodeURIComponent(selectedTicket._id)}/messages/${encodeURIComponent(message._id)}/attachments/${encodeURIComponent(file._id)}/download`;
      const filename = String(file.name || `piece-jointe.${file.format || 'bin'}`).replace(/[\\/:*?"<>|\r\n]/g, '_');

      if (Platform.OS === 'web') {
        const result = await getSupportTicketAttachmentDownload(selectedTicket._id, message._id, file._id);
        const objectUrl = URL.createObjectURL(result.data);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
        return;
      }

      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error(copy.loadError);
      const baseDirectory = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!baseDirectory) throw new Error(copy.loadError);
      const destination = `${baseDirectory}support-${Date.now()}-${filename}`;
      const result = await FileSystem.downloadAsync(`${API_URL.replace(/\/$/, '')}${path}`, destination, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (result.status < 200 || result.status >= 300) {
        await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
        throw new Error(copy.loadError);
      }

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(result.uri, { dialogTitle: filename, mimeType: file.mimeType });
      } else {
        await Linking.openURL(result.uri);
      }
    } catch (downloadError) {
      setError(downloadError?.response?.data?.error || downloadError?.message || copy.loadError);
    }
  };

  const handleBack = () => {
    if (selectedTicket) {
      setSelectedTicket(null);
      if (route?.params?.ticketId) navigation.setParams({ ticketId: undefined });
      return;
    }
    if (activeView === 'tickets') {
      setActiveView(audience === 'professional' ? 'new-ticket' : 'home');
      setError('');
      return;
    }
    if (audience === 'client' && activeView === 'new-ticket') {
      setActiveView('home');
      setError('');
      return;
    }
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate(audience === 'professional' ? 'ProHome' : 'UserHome');
  };

  const ticketListSection = (
    <View style={styles.listSection}>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>{copy.myTickets}</Text>
        <Pressable onPress={loadTicketList} accessibilityRole="button">
          <Text style={styles.refreshText}>{activeLanguage === 'fr' ? 'Actualiser' : 'Refresh'}</Text>
        </Pressable>
      </View>
      {loading ? <ActivityIndicator color={COLORS.accent} style={styles.loader} /> : null}
      {!loading && !tickets.length ? <Text style={styles.emptyText}>{copy.empty}</Text> : null}
      {tickets.map((ticket) => (
        <Pressable key={String(ticket._id)} style={styles.ticketRow} onPress={async () => {
          try { setSelectedTicket(await getSupportTicket(ticket._id)); }
          catch (loadError) { setError(loadError?.response?.data?.error || copy.loadError); }
        }}>
          <View style={styles.ticketRowCopy}>
            <Text style={styles.ticketRowSubject} numberOfLines={1}>{ticket.subject}</Text>
            <Text style={styles.ticketMeta}>{copy.category[ticket.category] || ticket.category} · {copy.status[ticket.status] || ticket.status}</Text>
          </View>
          <Text style={styles.ticketDate}>{new Date(ticket.lastActivityAt || ticket.updatedAt).toLocaleDateString(activeLanguage === 'fr' ? 'fr-FR' : 'en-US')}</Text>
        </Pressable>
      ))}
      {error ? <Text style={styles.errorText} accessibilityRole="alert">{error}</Text> : null}
    </View>
  );

  const helpLanding = (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.helpContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.helpIntro}>
        <Text style={styles.helpWelcome}>{copy.welcome}</Text>
        <View style={[styles.helpSearchBox, searchFocused && styles.helpSearchBoxFocused]}>
          <Search size={19} color={COLORS.muted} />
          <TextInput
            style={styles.helpSearchInput}
            value={helpSearch}
            onChangeText={(value) => { setHelpSearch(value); setExpandedHelpArticle(''); }}
            placeholder={copy.searchPlaceholder}
            placeholderTextColor={COLORS.muted}
            accessibilityLabel={copy.searchPlaceholder}
            returnKeyType="search"
            clearButtonMode="never"
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
          />
          {helpSearch ? (
            <Pressable style={styles.helpSearchClear} onPress={() => { setHelpSearch(''); setExpandedHelpArticle(''); }} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Effacer la recherche' : 'Clear search'}>
              <X size={17} color={COLORS.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.helpQuickActions}>
        <Pressable style={styles.helpContactAction} onPress={() => openSupportView('new-ticket')} accessibilityRole="button" accessibilityLabel={copy.contactAction}>
          <MessageCircle size={20} color={COLORS.onAccent} />
          <Text style={styles.helpContactActionText}>{copy.contactAction}</Text>
        </Pressable>
        <Pressable style={styles.helpTicketsAction} onPress={() => openSupportView('tickets')} accessibilityRole="button" accessibilityLabel={copy.ticketsAction}>
          <ClipboardList size={20} color={COLORS.accentText} />
          <Text style={styles.helpTicketsActionText}>{copy.ticketsAction}</Text>
        </Pressable>
      </View>

      <View style={styles.helpSection}>
        <View style={styles.sectionHeading}>
          <Text style={styles.helpSectionTitle}>{copy.topics}</Text>
          <Pressable style={styles.helpAllTopics} onPress={() => { setActiveHelpTopic('all'); setExpandedHelpArticle(''); }} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Toutes les rubriques' : 'All topics'} accessibilityState={{ selected: activeHelpTopic === 'all' }}>
            <Text style={[styles.helpAllTopicsText, activeHelpTopic === 'all' && styles.helpAllTopicsTextActive]}>{activeLanguage === 'fr' ? 'Tout' : 'All'}</Text>
          </Pressable>
        </View>
        <View style={styles.helpTopicGrid}>
          {HELP_TOPICS.filter((topic) => topic.key !== 'all').map((topic) => {
            const TopicIcon = topic.icon;
            const selected = activeHelpTopic === topic.key;
            return (
              <Pressable
                key={topic.key}
                style={[styles.helpTopicChip, selected && styles.helpTopicChipActive]}
                onPress={() => { setActiveHelpTopic(topic.key); setExpandedHelpArticle(''); }}
                accessibilityRole="button"
                accessibilityLabel={activeLanguage === 'fr' ? topic.fr : topic.en}
                accessibilityState={{ selected }}
              >
                <TopicIcon size={20} color={COLORS.accentText} />
                <Text style={[styles.helpTopicText, selected && styles.helpTopicTextActive]} numberOfLines={2}>{activeLanguage === 'fr' ? topic.fr : topic.en}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.helpSection}>
        <View style={styles.sectionHeading}>
          <Text style={styles.helpSectionTitle}>{helpSearch.trim() ? copy.searchResults : copy.popular}</Text>
          <Text style={styles.helpResultCount}>{visibleHelpArticles.length}</Text>
        </View>
        {visibleHelpArticles.length ? (
          <View style={styles.helpArticleList}>
            {visibleHelpArticles.map((article, index) => {
              const articleCopy = article[activeLanguage === 'fr' ? 'fr' : 'en'];
              const articleTopic = HELP_TOPICS.find((topic) => topic.key === article.topic);
              const ArticleIcon = articleTopic?.icon || LifeBuoy;
              const expanded = expandedHelpArticle === article.id;
              return (
                <View key={article.id} style={[styles.helpArticle, index === visibleHelpArticles.length - 1 && styles.helpArticleLast]}>
                  <Pressable
                    style={styles.helpArticleTrigger}
                    onPress={() => setExpandedHelpArticle(expanded ? '' : article.id)}
                    accessibilityRole="button"
                    accessibilityLabel={articleCopy.title}
                    accessibilityState={{ expanded }}
                  >
                    <View style={styles.helpArticleIcon}><ArticleIcon size={18} color={COLORS.accentText} /></View>
                    <View style={styles.helpArticleCopy}>
                      {activeHelpTopic === 'all' && <Text style={styles.helpArticleTopic}>{activeLanguage === 'fr' ? articleTopic?.fr : articleTopic?.en}</Text>}
                      <Text style={styles.helpArticleTitle}>{articleCopy.title}</Text>
                    </View>
                    {expanded ? <Minus size={18} color={COLORS.accentText} /> : <Plus size={18} color={COLORS.muted} />}
                  </Pressable>
                  {expanded ? <Text style={styles.helpArticleAnswer}>{articleCopy.body}</Text> : null}
                </View>
              );
            })}
          </View>
        ) : <View style={styles.helpEmptyState}>
          <SearchX size={26} color={COLORS.muted} />
          <Text style={styles.helpNoResults}>{copy.noResults}</Text>
          <Pressable style={styles.helpResetSearch} onPress={() => { setHelpSearch(''); setActiveHelpTopic('all'); setExpandedHelpArticle(''); }} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Réinitialiser la recherche' : 'Reset search'}>
            <Text style={styles.helpAllTopicsTextActive}>{activeLanguage === 'fr' ? 'Réinitialiser' : 'Reset search'}</Text>
          </Pressable>
        </View>}
      </View>
    </ScrollView>
  );

  const ticketHeader = (
    <View style={styles.header}>
      <Pressable onPress={handleBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Retour' : 'Back'}>
        <ArrowLeft size={20} color={COLORS.ink} />
      </Pressable>
      <View style={styles.headerCopy}>
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.subtitle}>{copy.subtitle}</Text>
      </View>
      <LifeBuoy size={24} color={COLORS.accentText} />
    </View>
  );

  const attachmentControl = (
    <View style={styles.attachmentRow}>
      <Pressable style={styles.attachmentButton} onPress={chooseAttachment} accessibilityRole="button">
        <Paperclip size={16} color={COLORS.accentText} />
        <Text style={styles.attachmentButtonText}>{copy.attachment}</Text>
      </Pressable>
      {attachment ? (
        <Pressable onPress={() => setAttachment(null)} style={styles.attachmentName}>
          <Text style={styles.attachmentNameText} numberOfLines={1}>{attachment.name} · {copy.remove}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {ticketHeader}
      {selectedTicket ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.ticketHeading}>
            <Text style={styles.ticketSubject}>{selectedTicket.subject}</Text>
            <Text style={styles.ticketMeta}>{copy.category[selectedTicket.category] || selectedTicket.category} · {copy.status[selectedTicket.status] || selectedTicket.status}</Text>
          </View>
          {(selectedTicket.messages || []).map((message) => (
            <View key={String(message._id)} style={[styles.messageBubble, message.authorType === 'support' && styles.supportBubble]}>
              <Text style={styles.messageAuthor}>{message.authorType === 'support' ? 'GoOn Support' : activeLanguage === 'fr' ? 'Vous' : 'You'}</Text>
              {message.body ? <Text style={styles.messageBody}>{message.body}</Text> : null}
              {(message.attachments || []).map((file) => (
                <Pressable key={String(file._id)} style={styles.fileButton} onPress={() => openAttachment(message, file)}>
                  <Paperclip size={14} color={COLORS.accentText} /><Text style={styles.fileButtonText}>{file.name} · {copy.openAttachment}</Text>
                </Pressable>
              ))}
              <Text style={styles.messageDate}>{new Date(message.createdAt).toLocaleString(activeLanguage === 'fr' ? 'fr-FR' : 'en-US')}</Text>
            </View>
          ))}
          {selectedTicket.status !== 'closed' ? (
            <View style={styles.replyBox}>
              <TextInput style={styles.textArea} value={reply} onChangeText={setReply} placeholder={copy.reply} multiline maxLength={5000} />
              {attachmentControl}
              <Pressable style={[styles.primaryButton, (!reply.trim() || working) && styles.disabledButton]} onPress={submitReply} disabled={!reply.trim() || working}>
                {working ? <ActivityIndicator color={COLORS.onAccent} /> : <><Send size={16} color={COLORS.onAccent} /><Text style={styles.primaryButtonText}>{copy.replyAction}</Text></>}
              </Pressable>
            </View>
          ) : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </ScrollView>
      ) : activeView === 'home' ? (
        helpLanding
      ) : isGuest ? (
        <View style={styles.messageState}>
          <Text style={styles.messageStateText}>{copy.login}</Text>
          <Pressable style={styles.primaryButton} onPress={() => navigation.navigate('Login')}><Text style={styles.primaryButtonText}>{activeLanguage === 'fr' ? 'Se connecter' : 'Sign in'}</Text></Pressable>
        </View>
      ) : activeView === 'tickets' ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {ticketListSection}
        </ScrollView>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.formSection}>
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>{copy.newTicket}</Text>
              <Pressable onPress={() => openSupportView('tickets')} accessibilityRole="button">
                <Text style={styles.refreshText}>{copy.myTickets}</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
              {categories.map((key) => (
                <Pressable key={key} style={[styles.categoryChip, category === key && styles.categoryChipActive]} onPress={() => setCategory(key)}>
                  <Text style={[styles.categoryText, category === key && styles.categoryTextActive]}>{copy.category[key]}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <TextInput style={styles.input} value={subject} onChangeText={setSubject} placeholder={copy.subject} maxLength={120} />
            <TextInput style={[styles.input, styles.textArea]} value={description} onChangeText={setDescription} placeholder={copy.message} multiline maxLength={5000} />
            {['order', 'payment', 'refund', 'store'].includes(category) ? (
              <TextInput style={styles.input} value={reference} onChangeText={setReference} placeholder={copy.reference} maxLength={128} />
            ) : null}
            {attachmentControl}
            <Pressable style={[styles.primaryButton, ticketSubmitDisabled && styles.disabledButton]} onPress={submitTicket} disabled={ticketSubmitDisabled} accessibilityRole="button" accessibilityLabel={copy.send}>
              {working ? <ActivityIndicator color={COLORS.onAccent} /> : <><Send size={16} color={COLORS.onAccent} /><Text style={styles.primaryButtonText}>{copy.send}</Text></>}
            </Pressable>
          </View>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: GOON_DESIGN_TOKENS.spacing.sm, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, paddingVertical: GOON_DESIGN_TOKENS.spacing.sm, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backButton: { width: 44, height: 44, borderRadius: GOON_DESIGN_TOKENS.radius.control, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surfaceRaised },
  headerIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.accentSoft },
  headerCopy: { flex: 1 },
  title: { color: COLORS.ink, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800' },
  subtitle: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 16, maxWidth: 820, width: '100%', alignSelf: 'center' },
  helpContent: { paddingHorizontal: GOON_DESIGN_TOKENS.spacing.md, paddingTop: GOON_DESIGN_TOKENS.spacing.lg, paddingBottom: GOON_DESIGN_TOKENS.spacing.xl, gap: GOON_DESIGN_TOKENS.spacing.lg, maxWidth: 720, width: '100%', alignSelf: 'center' },
  helpIntro: { gap: GOON_DESIGN_TOKENS.spacing.md },
  helpEyebrow: { color: COLORS.accent, fontSize: 11, fontWeight: '900' },
  helpWelcome: { color: COLORS.ink, fontSize: GOON_DESIGN_TOKENS.type.section, lineHeight: 28, fontWeight: '800' },
  helpIntroText: { color: COLORS.muted, fontSize: 14, lineHeight: 20 },
  helpSearchBox: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, backgroundColor: COLORS.surface },
  helpSearchBoxFocused: { borderColor: COLORS.accent },
  helpSearchClear: { width: 36, height: 44, justifyContent: 'center', alignItems: 'center' },
  helpSearchInput: { flex: 1, minWidth: 0, color: COLORS.ink, fontSize: GOON_DESIGN_TOKENS.type.body, paddingVertical: GOON_DESIGN_TOKENS.spacing.sm },
  helpSection: { gap: 11 },
  helpSectionTitle: { color: COLORS.ink, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800' },
  helpResultCount: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  helpTopicRow: { gap: 8, paddingVertical: 2 },
  helpTopicGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  helpAllTopics: { minHeight: 36, paddingHorizontal: 4, justifyContent: 'center' },
  helpAllTopicsText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  helpAllTopicsTextActive: { color: COLORS.accentText, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
  helpTopicChip: { flexBasis: '30%', flexGrow: 1, minHeight: 72, alignItems: 'center', justifyContent: 'center', gap: GOON_DESIGN_TOKENS.spacing.xs, paddingHorizontal: GOON_DESIGN_TOKENS.spacing.xs, paddingVertical: GOON_DESIGN_TOKENS.spacing.sm, borderWidth: 1, borderColor: COLORS.border, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: COLORS.surface },
  helpTopicChipActive: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  helpTopicText: { color: COLORS.inkSoft, fontSize: 12, lineHeight: 16, fontWeight: '600', textAlign: 'center' },
  helpTopicTextActive: { color: COLORS.accentText, fontWeight: '700' },
  helpArticleList: { borderTopWidth: 1, borderTopColor: COLORS.border, backgroundColor: COLORS.surface },
  helpArticle: { borderBottomWidth: 1, borderBottomColor: COLORS.border },
  helpArticleLast: { borderBottomWidth: 1 },
  helpArticleTrigger: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 2, paddingVertical: 14 },
  helpArticleIcon: { width: 36, height: 36, borderRadius: GOON_DESIGN_TOKENS.radius.control, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.accentSoft },
  helpArticleCopy: { flex: 1, gap: 3 },
  helpArticleTopic: { color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  helpArticleTitle: { color: COLORS.ink, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 21, fontWeight: '700' },
  helpArticleAnswer: { color: COLORS.inkSoft, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 24, paddingLeft: GOON_DESIGN_TOKENS.spacing.xxl, paddingRight: GOON_DESIGN_TOKENS.spacing.md, paddingBottom: GOON_DESIGN_TOKENS.spacing.lg },
  helpEmptyState: { alignItems: 'center', paddingVertical: 24, gap: 12 },
  helpResetSearch: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  helpNoResults: { color: COLORS.muted, fontSize: 13, lineHeight: 20, paddingVertical: 16 },
  helpContactSection: { gap: 8, padding: 14, borderRadius: 12, backgroundColor: COLORS.accentSoft },
  helpContactHeading: { color: COLORS.ink, fontSize: 15, fontWeight: '900' },
  helpContactDetail: { color: COLORS.muted, fontSize: 12, lineHeight: 18 },
  helpQuickActions: { flexDirection: 'row', gap: GOON_DESIGN_TOKENS.spacing.sm },
  helpContactAction: { flex: 1, minWidth: 0, minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 8, backgroundColor: COLORS.accent },
  helpContactActionText: { color: COLORS.onAccent, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 20, fontWeight: '700', flex: 1 },
  helpTicketsAction: { flex: 1, minWidth: 0, minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  helpTicketsActionText: { flex: 1, color: COLORS.ink, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 20, fontWeight: '700' },
  formSection: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, padding: 16, gap: 10 },
  sectionTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  categoryRow: { gap: 8, paddingVertical: 2 },
  categoryChip: { borderWidth: 1, borderColor: COLORS.border, borderRadius: GOON_DESIGN_TOKENS.radius.control, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: COLORS.surface },
  categoryChipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  categoryText: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  categoryTextActive: { color: COLORS.onAccent },
  input: { minHeight: 44, borderWidth: 1, borderColor: COLORS.border, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: COLORS.surface, color: COLORS.ink, paddingHorizontal: 12, paddingVertical: 10, fontSize: GOON_DESIGN_TOKENS.type.body },
  textArea: { minHeight: 104, textAlignVertical: 'top' },
  attachmentRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  attachmentButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8 },
  attachmentButtonText: { color: COLORS.accentText, fontSize: 12, fontWeight: '700' },
  attachmentName: { flex: 1, minWidth: 120 },
  attachmentNameText: { color: COLORS.muted, fontSize: 12 },
  primaryButton: { minHeight: 44, borderRadius: 8, backgroundColor: COLORS.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  primaryButtonText: { color: COLORS.onAccent, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '800' },
  disabledButton: { opacity: 0.45 },
  listSection: { gap: 10 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refreshText: { color: COLORS.accentText, fontSize: 12, fontWeight: '700' },
  loader: { padding: 20 },
  emptyText: { color: COLORS.muted, fontSize: 13, paddingVertical: 16 },
  ticketRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8 },
  ticketRowCopy: { flex: 1, gap: 4 },
  ticketRowSubject: { color: COLORS.ink, fontSize: 14, fontWeight: '700' },
  ticketMeta: { color: COLORS.muted, fontSize: 12 },
  ticketDate: { color: COLORS.muted, fontSize: 11 },
  ticketHeading: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, padding: 14, gap: 5 },
  ticketSubject: { color: COLORS.ink, fontSize: 18, fontWeight: '800' },
  messageBubble: { alignSelf: 'flex-start', maxWidth: '90%', backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, padding: 12, gap: 7 },
  supportBubble: { alignSelf: 'flex-end', backgroundColor: COLORS.accentSoft, borderColor: COLORS.border },
  messageAuthor: { color: COLORS.accentText, fontSize: 12, fontWeight: '800' },
  messageBody: { color: COLORS.ink, fontSize: 14, lineHeight: 20 },
  messageDate: { alignSelf: 'flex-end', color: COLORS.muted, fontSize: 10 },
  fileButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  fileButtonText: { color: COLORS.accentText, fontSize: 12, fontWeight: '700' },
  replyBox: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, padding: 12, gap: 10 },
  messageState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  messageStateText: { color: COLORS.ink, fontSize: 15, textAlign: 'center' },
  errorText: { color: COLORS.danger, fontSize: 13, padding: 4 },
});