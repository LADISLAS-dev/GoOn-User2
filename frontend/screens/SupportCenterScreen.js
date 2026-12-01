import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, LifeBuoy, Paperclip, Send } from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useUser } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';
import {
  createSupportTicket,
  getMyCompany,
  getSupportTicket,
  getSupportTicketAttachmentDownload,
  getSupportTickets,
  replyToSupportTicket,
  uploadSupportTicketAttachment,
} from '../services/api';

const COLORS = {
  background: '#F6F5F7', surface: '#FFFFFF', ink: '#19171D', muted: '#77727E',
  border: '#E3E0E7', accent: '#176B55', accentSoft: '#E5F2ED', danger: '#B42318',
};

const CATEGORY_KEYS = {
  client: ['account', 'order', 'payment', 'refund', 'store', 'general'],
  professional: ['store', 'products', 'services', 'payment', 'business_profile', 'technical', 'general'],
};

const COPY = {
  fr: {
    title: 'Centre d’aide', subtitle: 'GoOn Support', newTicket: 'Nouvelle demande', subject: 'Sujet',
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
  const audience = route?.params?.audience === 'professional' ? 'professional' : 'client';
  const copy = COPY[activeLanguage === 'fr' ? 'fr' : 'en'];
  const [companyId, setCompanyId] = useState(String(route?.params?.companyId || ''));
  const [tickets, setTickets] = useState([]);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [category, setCategory] = useState(audience === 'professional' ? 'technical' : 'general');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [reply, setReply] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const loadTicketList = useCallback(async () => {
    if (isGuest) {
      setLoading(false);
      setError(copy.login);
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

  useEffect(() => { loadTicketList(); }, [loadTicketList]);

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
      const result = await getSupportTicketAttachmentDownload(selectedTicket._id, message._id, file._id);
      if (result?.url) await Linking.openURL(result.url);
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
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate(audience === 'professional' ? 'ProHome' : 'UserHome');
  };

  const ticketHeader = (
    <View style={styles.header}>
      <Pressable onPress={handleBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel={activeLanguage === 'fr' ? 'Retour' : 'Back'}>
        <ArrowLeft size={20} color={COLORS.ink} />
      </Pressable>
      <View style={styles.headerIcon}><LifeBuoy size={20} color={COLORS.accent} /></View>
      <View style={styles.headerCopy}>
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.subtitle}>{copy.subtitle}</Text>
      </View>
    </View>
  );

  const attachmentControl = (
    <View style={styles.attachmentRow}>
      <Pressable style={styles.attachmentButton} onPress={chooseAttachment} accessibilityRole="button">
        <Paperclip size={16} color={COLORS.accent} />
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
      {ticketHeader}
      {isGuest ? (
        <View style={styles.messageState}>
          <Text style={styles.messageStateText}>{copy.login}</Text>
          <Pressable style={styles.primaryButton} onPress={() => navigation.navigate('Login')}><Text style={styles.primaryButtonText}>{activeLanguage === 'fr' ? 'Se connecter' : 'Sign in'}</Text></Pressable>
        </View>
      ) : selectedTicket ? (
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
                  <Paperclip size={14} color={COLORS.accent} /><Text style={styles.fileButtonText}>{file.name} · {copy.openAttachment}</Text>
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
                {working ? <ActivityIndicator color="#FFFFFF" /> : <><Send size={16} color="#FFFFFF" /><Text style={styles.primaryButtonText}>{copy.replyAction}</Text></>}
              </Pressable>
            </View>
          ) : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </ScrollView>
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.formSection}>
            <Text style={styles.sectionTitle}>{copy.newTicket}</Text>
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
            <Pressable style={[styles.primaryButton, (working || subject.trim().length < 4 || description.trim().length < 10 || loading) && styles.disabledButton]} onPress={submitTicket} disabled={working || subject.trim().length < 4 || description.trim().length < 10 || loading}>
              {working ? <ActivityIndicator color="#FFFFFF" /> : <><Send size={16} color="#FFFFFF" /><Text style={styles.primaryButtonText}>{copy.send}</Text></>}
            </Pressable>
          </View>

          <View style={styles.listSection}>
            <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{copy.myTickets}</Text><Pressable onPress={loadTicketList}><Text style={styles.refreshText}>{activeLanguage === 'fr' ? 'Actualiser' : 'Refresh'}</Text></Pressable></View>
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
          </View>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1EFF3' },
  headerIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.accentSoft },
  headerCopy: { flex: 1 },
  title: { color: COLORS.ink, fontSize: 19, fontWeight: '800' },
  subtitle: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 16, maxWidth: 820, width: '100%', alignSelf: 'center' },
  formSection: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, padding: 16, gap: 10 },
  sectionTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  categoryRow: { gap: 8, paddingVertical: 2 },
  categoryChip: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#FFFFFF' },
  categoryChipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  categoryText: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  categoryTextActive: { color: '#FFFFFF' },
  input: { minHeight: 44, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, backgroundColor: '#FFFFFF', color: COLORS.ink, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  textArea: { minHeight: 104, textAlignVertical: 'top' },
  attachmentRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  attachmentButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8 },
  attachmentButtonText: { color: COLORS.accent, fontSize: 12, fontWeight: '700' },
  attachmentName: { flex: 1, minWidth: 120 },
  attachmentNameText: { color: COLORS.muted, fontSize: 12 },
  primaryButton: { minHeight: 44, borderRadius: 8, backgroundColor: COLORS.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  disabledButton: { opacity: 0.45 },
  listSection: { gap: 10 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refreshText: { color: COLORS.accent, fontSize: 12, fontWeight: '700' },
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
  supportBubble: { alignSelf: 'flex-end', backgroundColor: COLORS.accentSoft, borderColor: '#B9D9CB' },
  messageAuthor: { color: COLORS.accent, fontSize: 11, fontWeight: '800' },
  messageBody: { color: COLORS.ink, fontSize: 14, lineHeight: 20 },
  messageDate: { alignSelf: 'flex-end', color: COLORS.muted, fontSize: 10 },
  fileButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  fileButtonText: { color: COLORS.accent, fontSize: 12, fontWeight: '700' },
  replyBox: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, padding: 12, gap: 10 },
  messageState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  messageStateText: { color: COLORS.ink, fontSize: 15, textAlign: 'center' },
  errorText: { color: COLORS.danger, fontSize: 13, padding: 4 },
});