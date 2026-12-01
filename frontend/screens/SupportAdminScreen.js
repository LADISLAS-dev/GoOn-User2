import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, LifeBuoy, Search, Send, ShieldCheck } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import {
  getAdminSupportAttachmentDownload,
  getAdminSupportFilters,
  getAdminSupportSummary,
  getAdminSupportTicket,
  getAdminSupportTickets,
  getSuperAdminAccess,
  replyToAdminSupportTicket,
  updateAdminSupportTicket,
} from '../services/api';

const COLORS = {
  background: '#F3F4F2', surface: '#FFFFFF', ink: '#1C2420', muted: '#64716A',
  border: '#DDE4DF', accent: '#176B55', accentSoft: '#E5F2ED', danger: '#B42318',
  amber: '#A45D20', blue: '#426A8A',
};

const STATUSES = ['new', 'open', 'awaiting_support', 'awaiting_requester', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const CATEGORIES = ['account', 'order', 'payment', 'refund', 'store', 'products', 'services', 'business_profile', 'technical', 'general'];

const COPY = {
  fr: {
    title: 'GoOn Support', subtitle: 'Console de gestion des demandes', all: 'Tous', client: 'Support client',
    professional: 'Support professionnel', search: 'Rechercher un sujet ou une référence', empty: 'Aucun ticket dans cette vue.',
    select: 'Sélectionnez une demande', denied: 'Accès réservé à l’équipe Super Admin.', loading: 'Chargement…',
    loadError: 'Impossible de charger les tickets.', reply: 'Répondre au demandeur', send: 'Envoyer',
    status: 'Statut', priority: 'Priorité', assign: 'M’assigner', assigned: 'Assigné à moi', requester: 'Demandeur',
    business: 'Entreprise', history: 'Historique', summary: 'Vue globale', newTickets: 'Nouvelles', waitingSupport: 'À traiter',
    waitingRequester: 'En attente client', urgent: 'Urgentes', retry: 'Réessayer', noWeb: 'Ouvrez cette console dans le navigateur web.',
    statuses: { new: 'Nouvelle', open: 'Ouverte', awaiting_support: 'À traiter', awaiting_requester: 'En attente', resolved: 'Résolue', closed: 'Fermée' },
    priorities: { low: 'Basse', normal: 'Normale', high: 'Haute', urgent: 'Urgente' },
    categories: { account: 'Compte', order: 'Commande', payment: 'Paiement', refund: 'Remboursement', store: 'Boutique', products: 'Produits', services: 'Services', business_profile: 'Fiche entreprise', technical: 'Technique', general: 'Général' },
    replyError: 'Impossible d’envoyer la réponse.',
  },
  en: {
    title: 'GoOn Support', subtitle: 'Support operations console', all: 'All', client: 'Customer support',
    professional: 'Professional support', search: 'Search subject or reference', empty: 'No tickets in this view.',
    select: 'Select a request', denied: 'Access is limited to Super Admins.', loading: 'Loading…',
    loadError: 'Unable to load tickets.', reply: 'Reply to requester', send: 'Send',
    status: 'Status', priority: 'Priority', assign: 'Assign to me', assigned: 'Assigned to me', requester: 'Requester',
    business: 'Business', history: 'History', summary: 'Overview', newTickets: 'New', waitingSupport: 'To handle',
    waitingRequester: 'Waiting on requester', urgent: 'Urgent', retry: 'Retry', noWeb: 'Open this console in a web browser.',
    statuses: { new: 'New', open: 'Open', awaiting_support: 'To handle', awaiting_requester: 'Waiting', resolved: 'Resolved', closed: 'Closed' },
    priorities: { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' },
    categories: { account: 'Account', order: 'Order', payment: 'Payment', refund: 'Refund', store: 'Store', products: 'Products', services: 'Services', business_profile: 'Business profile', technical: 'Technical', general: 'General' },
    replyError: 'Unable to send the reply.',
  },
};

export default function SupportAdminScreen({ navigation }) {
  const { activeLanguage } = useLanguage();
  const { width } = useWindowDimensions();
  const isFrench = activeLanguage === 'fr';
  const copy = COPY[isFrench ? 'fr' : 'en'];
  const isWide = width >= 900;
  const [authorized, setAuthorized] = useState(null);
  const [summary, setSummary] = useState({ total: 0, newTickets: 0, awaitingSupport: 0, awaitingRequester: 0, urgent: 0 });
  const [tickets, setTickets] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [requesterType, setRequesterType] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filterOptions, setFilterOptions] = useState({ companies: [], agents: [] });
  const [search, setSearch] = useState('');
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const loadTickets = useCallback(async (page = 1) => {
    setLoading(true);
    setError('');
    try {
      const result = await getAdminSupportTickets({
        page,
        limit: 30,
        ...(requesterType ? { requesterType } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(priorityFilter ? { priority: priorityFilter } : {}),
        ...(categoryFilter ? { category: categoryFilter } : {}),
        ...(companyFilter ? { companyId: companyFilter } : {}),
        ...(agentFilter ? { assignedTo: agentFilter } : {}),
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
        ...(search.trim() ? { q: search.trim() } : {}),
      });
      setTickets(result?.data || []);
      setPagination(result?.pagination || { page: 1, pages: 1, total: result?.data?.length || 0 });
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, companyFilter, copy.loadError, dateFrom, dateTo, agentFilter, priorityFilter, requesterType, search, statusFilter]);

  useEffect(() => {
    let active = true;
    getSuperAdminAccess()
      .then(async (hasAccess) => {
        if (!active) return;
        setAuthorized(hasAccess);
        if (!hasAccess) { setLoading(false); return; }
        try {
          const [summaryResult, filtersResult] = await Promise.allSettled([
            getAdminSupportSummary(),
            getAdminSupportFilters(),
          ]);
          if (active) {
            if (summaryResult.status === 'fulfilled') setSummary(summaryResult.value || {});
            else setError(summaryResult.reason?.response?.data?.error || summaryResult.reason?.message || copy.loadError);
            if (filtersResult.status === 'fulfilled') setFilterOptions(filtersResult.value || { companies: [], agents: [] });
            else setError(filtersResult.reason?.response?.data?.error || filtersResult.reason?.message || copy.loadError);
          }
        } catch (summaryError) {
          if (active) setError(summaryError?.response?.data?.error || summaryError?.message || copy.loadError);
        }
      })
      .catch((accessError) => {
        if (active) {
          setAuthorized(false);
          setError(accessError?.response?.data?.error || accessError?.message || copy.denied);
          setLoading(false);
        }
      });
    return () => { active = false; };
  }, [copy.denied, copy.loadError]);

  useEffect(() => {
    if (!authorized) return undefined;
    const timer = setTimeout(() => loadTickets(1), search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [authorized, loadTickets, search]);

  const openTicket = async (ticket) => {
    setError('');
    try {
      setSelectedTicket(await getAdminSupportTicket(ticket._id));
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || copy.loadError);
    }
  };

  const updateTicket = async (payload) => {
    if (!selectedTicket || working) return;
    setWorking(true);
    setError('');
    try {
      setSelectedTicket(await updateAdminSupportTicket(selectedTicket._id, payload));
      const nextSummary = await getAdminSupportSummary();
      setSummary(nextSummary);
      await loadTickets(pagination.page);
    } catch (updateError) {
      setError(updateError?.response?.data?.error || updateError?.message || copy.loadError);
    } finally {
      setWorking(false);
    }
  };

  const sendReply = async () => {
    if (!selectedTicket || !reply.trim() || working) return;
    setWorking(true);
    setError('');
    try {
      await replyToAdminSupportTicket(selectedTicket._id, reply.trim());
      setReply('');
      setSelectedTicket(await getAdminSupportTicket(selectedTicket._id));
      await loadTickets(pagination.page);
      setSummary(await getAdminSupportSummary());
    } catch (replyError) {
      setError(replyError?.response?.data?.error || replyError?.message || copy.replyError);
    } finally {
      setWorking(false);
    }
  };

  const openAttachment = async (message, file) => {
    try {
      const result = await getAdminSupportAttachmentDownload(selectedTicket._id, message._id, file._id);
      if (result?.url) await Linking.openURL(result.url);
    } catch (downloadError) {
      setError(downloadError?.response?.data?.error || downloadError?.message || copy.loadError);
    }
  };

  const summaryRows = [
    [copy.newTickets, summary?.newTickets ?? 0],
    [copy.waitingSupport, summary?.awaitingSupport ?? 0],
    [copy.waitingRequester, summary?.awaitingRequester ?? 0],
    [copy.urgent, summary?.urgent ?? 0],
  ];

  const filterChip = (label, active, onPress, key = label) => (
    <Pressable key={key} onPress={onPress} style={[styles.filterChip, active && styles.filterChipActive]}>
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text>
    </Pressable>
  );

  const ticketList = (
    <View style={styles.listPane}>
      <View style={styles.searchBox}><Search size={16} color={COLORS.muted} /><TextInput style={styles.searchInput} value={search} onChangeText={setSearch} placeholder={copy.search} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {filterChip(copy.all, !requesterType, () => setRequesterType(''))}
        {filterChip(copy.client, requesterType === 'client', () => setRequesterType('client'))}
        {filterChip(copy.professional, requesterType === 'professional', () => setRequesterType('professional'))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {filterChip(copy.all, !statusFilter, () => setStatusFilter(''))}
        {STATUSES.map((status) => filterChip(copy.statuses[status], statusFilter === status, () => setStatusFilter(status)))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {filterChip(copy.all, !priorityFilter, () => setPriorityFilter(''))}
        {PRIORITIES.map((priority) => filterChip(copy.priorities[priority], priorityFilter === priority, () => setPriorityFilter(priority)))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {filterChip(copy.all, !categoryFilter, () => setCategoryFilter(''))}
        {CATEGORIES.map((category) => filterChip(copy.categories[category] || category, categoryFilter === category, () => setCategoryFilter(category), `category-${category}`))}
      </ScrollView>
      {filterOptions.companies?.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {filterChip(copy.all, !companyFilter, () => setCompanyFilter(''))}
          {filterOptions.companies.map((company) => filterChip(company.name || String(company._id), companyFilter === String(company._id), () => setCompanyFilter(String(company._id)), `company-${company._id}`))}
        </ScrollView>
      ) : null}
      {filterOptions.agents?.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {filterChip(copy.all, !agentFilter, () => setAgentFilter(''))}
          {filterChip(isFrench ? 'Non assignés' : 'Unassigned', agentFilter === 'unassigned', () => setAgentFilter('unassigned'), 'unassigned')}
          {filterOptions.agents.map((agent) => filterChip(agent.name || agent.email, agentFilter === String(agent._id), () => setAgentFilter(String(agent._id)), `agent-${agent._id}`))}
        </ScrollView>
      ) : null}
      <View style={styles.dateFilterRow}>
        <TextInput style={styles.dateInput} value={dateFrom} onChangeText={setDateFrom} placeholder={isFrench ? 'Depuis AAAA-MM-JJ' : 'From YYYY-MM-DD'} />
        <TextInput style={styles.dateInput} value={dateTo} onChangeText={setDateTo} placeholder={isFrench ? 'Jusqu’au AAAA-MM-JJ' : 'To YYYY-MM-DD'} />
      </View>
      <ScrollView style={styles.ticketList} contentContainerStyle={styles.ticketListContent}>
        {loading ? <ActivityIndicator color={COLORS.accent} style={styles.loader} /> : null}
        {!loading && !tickets.length ? <Text style={styles.emptyText}>{copy.empty}</Text> : null}
        {tickets.map((ticket) => (
          <Pressable key={String(ticket._id)} onPress={() => openTicket(ticket)} style={[styles.ticketRow, selectedTicket?._id === ticket._id && styles.ticketRowActive]}>
            <View style={styles.ticketRowTop}>
              <Text style={styles.ticketSubject} numberOfLines={1}>{ticket.subject}</Text>
              <View style={[styles.priorityDot, { backgroundColor: ticket.priority === 'urgent' ? COLORS.danger : ticket.priority === 'high' ? COLORS.amber : COLORS.blue }]} />
            </View>
            <Text style={styles.ticketMeta} numberOfLines={1}>{ticket.requesterType === 'professional' ? copy.professional : copy.client} · {copy.categories[ticket.category] || ticket.category}</Text>
            <Text style={styles.ticketMeta} numberOfLines={1}>{ticket.requesterId?.name || ticket.requesterId?.email || 'GoOn'} · {copy.statuses[ticket.status] || ticket.status}</Text>
          </Pressable>
        ))}
        {!loading && pagination.page < pagination.pages ? <Pressable style={styles.loadMore} onPress={() => loadTickets(pagination.page + 1)}><Text style={styles.loadMoreText}>{isFrench ? 'Charger la suite' : 'Load more'}</Text></Pressable> : null}
      </ScrollView>
    </View>
  );

  const ticketDetail = selectedTicket ? (
    <View style={styles.detailPane}>
      <View style={styles.detailHeader}>
        {!isWide ? <Pressable onPress={() => setSelectedTicket(null)} style={styles.detailBackButton} accessibilityRole="button" accessibilityLabel={isFrench ? 'Retour aux tickets' : 'Back to tickets'}><ArrowLeft size={17} color={COLORS.ink} /></Pressable> : null}
        <View style={styles.detailHeaderCopy}>
          <Text style={styles.detailTitle}>{selectedTicket.subject}</Text>
          <Text style={styles.ticketMeta}>{selectedTicket.requesterType === 'professional' ? copy.professional : copy.client} · {copy.categories[selectedTicket.category] || selectedTicket.category}</Text>
        </View>
        <Pressable onPress={() => updateTicket({ assignToMe: true })} disabled={working} style={styles.assignButton}><Text style={styles.assignButtonText}>{selectedTicket.assignedTo?.name || copy.assign}</Text></Pressable>
      </View>
      <View style={styles.controlSection}>
        <Text style={styles.controlLabel}>{isFrench ? 'Agent assigné' : 'Assigned agent'}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {filterChip(isFrench ? 'Non assigné' : 'Unassigned', !selectedTicket.assignedTo, () => updateTicket({ assignedTo: null }), 'clear-assignment')}
          {filterOptions.agents.map((agent) => filterChip(agent.name || agent.email, String(selectedTicket.assignedTo?._id || selectedTicket.assignedTo || '') === String(agent._id), () => updateTicket({ assignedTo: String(agent._id) }), `assign-${agent._id}`))}
        </ScrollView>
        <Text style={styles.controlLabel}>{copy.status}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {STATUSES.map((status) => filterChip(copy.statuses[status], selectedTicket.status === status, () => updateTicket({ status })))}
        </ScrollView>
        <Text style={styles.controlLabel}>{copy.priority}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {PRIORITIES.map((priority) => filterChip(copy.priorities[priority], selectedTicket.priority === priority, () => updateTicket({ priority })))}
        </ScrollView>
      </View>
      <ScrollView style={styles.messagesPane} contentContainerStyle={styles.messagesContent}>
        <View style={styles.contextRow}>
          <Text style={styles.contextText}>{copy.requester}: {selectedTicket.requesterId?.name || selectedTicket.requesterId?.email || 'GoOn'}</Text>
          {selectedTicket.companyId?.name ? <Text style={styles.contextText}>{copy.business}: {selectedTicket.companyId.name}</Text> : null}
        </View>
        {(selectedTicket.messages || []).map((message) => (
          <View key={String(message._id)} style={[styles.messageBubble, message.authorType === 'support' && styles.supportBubble]}>
            <Text style={styles.messageAuthor}>{message.authorType === 'support' ? 'GoOn Support' : message.authorType === 'professional' ? copy.professional : copy.client}</Text>
            {message.body ? <Text style={styles.messageBody}>{message.body}</Text> : null}
            {(message.attachments || []).map((file) => (
              <Pressable key={String(file._id)} style={styles.fileButton} onPress={() => openAttachment(message, file)}><Text style={styles.fileButtonText}>{file.name} · {isFrench ? 'Télécharger' : 'Download'}</Text></Pressable>
            ))}
            <Text style={styles.messageDate}>{new Date(message.createdAt).toLocaleString(isFrench ? 'fr-FR' : 'en-US')}</Text>
          </View>
        ))}
        <Text style={styles.historyTitle}>{copy.history}</Text>
        {(selectedTicket.events || []).slice().reverse().map((event) => (
          <Text key={String(event._id)} style={styles.historyItem}>{event.action}{event.toStatus ? ` · ${copy.statuses[event.toStatus] || event.toStatus}` : ''} · {new Date(event.createdAt).toLocaleString(isFrench ? 'fr-FR' : 'en-US')}</Text>
        ))}
      </ScrollView>
      <View style={styles.replyBox}>
        <TextInput style={styles.replyInput} value={reply} onChangeText={setReply} placeholder={copy.reply} multiline maxLength={5000} />
        <Pressable onPress={sendReply} disabled={!reply.trim() || working} style={[styles.sendButton, (!reply.trim() || working) && styles.disabledButton]}>
          {working ? <ActivityIndicator color="#FFFFFF" /> : <><Send size={16} color="#FFFFFF" /><Text style={styles.sendButtonText}>{copy.send}</Text></>}
        </Pressable>
      </View>
    </View>
  ) : (
    <View style={styles.noSelection}><LifeBuoy size={28} color={COLORS.accent} /><Text style={styles.emptyText}>{copy.select}</Text></View>
  );

  if (authorized === false) {
    return <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}><View style={styles.denied}><ShieldCheck size={30} color={COLORS.danger} /><Text style={styles.deniedText}>{error || copy.denied}</Text><Pressable onPress={() => navigation.goBack()}><Text style={styles.loadMoreText}>{isFrench ? 'Retour' : 'Back'}</Text></Pressable></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => navigation.goBack()} style={styles.backButton} accessibilityRole="button"><ArrowLeft size={19} color={COLORS.ink} /></Pressable>
        <View style={styles.topBarTitle}><Text style={styles.pageTitle}>{copy.title}</Text><Text style={styles.pageSubtitle}>{copy.subtitle}</Text></View>
        <ShieldCheck size={20} color={COLORS.accent} />
      </View>
      {!authorized ? <ActivityIndicator color={COLORS.accent} style={styles.loader} /> : (
        <>
          {Platform.OS !== 'web' ? <Text style={styles.webNotice}>{copy.noWeb}</Text> : null}
          <View style={styles.summaryRow}>
            <Text style={styles.summaryHeading}>{copy.summary} · {summary.total ?? 0}</Text>
            {summaryRows.map(([label, count]) => <View key={label} style={styles.summaryMetric}><Text style={styles.summaryCount}>{count}</Text><Text style={styles.summaryLabel}>{label}</Text></View>)}
          </View>
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          <View style={[styles.workspace, isWide && styles.workspaceWide]}>
            {isWide ? ticketList : selectedTicket ? ticketDetail : ticketList}
            {isWide ? ticketDetail : null}
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  topBar: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderColor: COLORS.border },
  backButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#EFF2EF' },
  topBarTitle: { flex: 1 },
  pageTitle: { color: COLORS.ink, fontSize: 18, fontWeight: '800' },
  pageSubtitle: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: 14, borderBottomWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  summaryHeading: { color: COLORS.ink, fontSize: 13, fontWeight: '800', marginRight: 8 },
  summaryMetric: { minWidth: 84, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#F5F7F5', borderRadius: 8 },
  summaryCount: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  summaryLabel: { color: COLORS.muted, fontSize: 10 },
  workspace: { flex: 1 },
  workspaceWide: { flexDirection: 'row', minHeight: 0 },
  listPane: { flex: 1, minHeight: 0, padding: 12, gap: 8, backgroundColor: COLORS.surface },
  detailPane: { flex: 2, minHeight: 0, backgroundColor: COLORS.background, borderLeftWidth: 1, borderColor: COLORS.border },
  searchBox: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, paddingHorizontal: 10 },
  searchInput: { flex: 1, minHeight: 38, color: COLORS.ink, fontSize: 13, outlineStyle: 'none' },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  filterChip: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 16, backgroundColor: '#EFF2EF', borderWidth: 1, borderColor: COLORS.border },
  filterChipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  filterChipText: { color: COLORS.ink, fontSize: 10, fontWeight: '700' },
  filterChipTextActive: { color: '#FFFFFF' },
  dateFilterRow: { flexDirection: 'row', gap: 8 },
  dateInput: { flex: 1, minWidth: 120, minHeight: 34, paddingHorizontal: 8, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, color: COLORS.ink, fontSize: 10, outlineStyle: 'none' },
  ticketList: { flex: 1 },
  ticketListContent: { gap: 7, paddingBottom: 16 },
  ticketRow: { padding: 10, gap: 5, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, backgroundColor: COLORS.surface },
  ticketRowActive: { borderColor: COLORS.accent, backgroundColor: COLORS.accentSoft },
  ticketRowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ticketSubject: { flex: 1, color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  ticketMeta: { color: COLORS.muted, fontSize: 10 },
  priorityDot: { width: 8, height: 8, borderRadius: 4 },
  loadMore: { alignItems: 'center', padding: 10 },
  loadMoreText: { color: COLORS.accent, fontSize: 12, fontWeight: '800' },
  detailHeader: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderColor: COLORS.border },
  detailBackButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: '#EFF2EF' },
  detailHeaderCopy: { flex: 1, gap: 4 },
  detailTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  assignButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, backgroundColor: COLORS.accentSoft, borderRadius: 8 },
  assignButtonText: { color: COLORS.accent, fontSize: 11, fontWeight: '800' },
  controlSection: { gap: 6, padding: 10, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderColor: COLORS.border },
  controlLabel: { marginTop: 2, color: COLORS.muted, fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  messagesPane: { flex: 1 },
  messagesContent: { padding: 14, gap: 10 },
  contextRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 10, borderRadius: 8, backgroundColor: COLORS.surface },
  contextText: { color: COLORS.muted, fontSize: 11 },
  messageBubble: { alignSelf: 'flex-start', maxWidth: '90%', padding: 10, gap: 6, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  supportBubble: { alignSelf: 'flex-end', backgroundColor: COLORS.accentSoft, borderColor: '#B9D9CB' },
  messageAuthor: { color: COLORS.accent, fontSize: 10, fontWeight: '800' },
  messageBody: { color: COLORS.ink, fontSize: 13, lineHeight: 19 },
  messageDate: { alignSelf: 'flex-end', color: COLORS.muted, fontSize: 9 },
  fileButton: { paddingVertical: 5 },
  fileButtonText: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  historyTitle: { marginTop: 4, color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  historyItem: { color: COLORS.muted, fontSize: 10 },
  replyBox: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10, backgroundColor: COLORS.surface, borderTopWidth: 1, borderColor: COLORS.border },
  replyInput: { flex: 1, minHeight: 42, maxHeight: 120, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, color: COLORS.ink, fontSize: 12, textAlignVertical: 'top', outlineStyle: 'none' },
  sendButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: COLORS.accent },
  sendButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  disabledButton: { opacity: 0.45 },
  noSelection: { flex: 2, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  emptyText: { color: COLORS.muted, fontSize: 12, textAlign: 'center' },
  loader: { padding: 22 },
  errorText: { color: COLORS.danger, paddingHorizontal: 12, paddingVertical: 6, fontSize: 12 },
  denied: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  deniedText: { color: COLORS.ink, fontSize: 14, textAlign: 'center' },
  webNotice: { padding: 12, color: COLORS.muted, textAlign: 'center', fontSize: 12 },
});