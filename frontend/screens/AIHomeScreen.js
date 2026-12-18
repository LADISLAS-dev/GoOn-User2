import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  BarChart3,
  Bell,
  Bot,
  Brain,
  BrainCircuit,
  Building2,
  CalendarPlus,
  ChevronRight,
  Clock,
  Database,
  History,
  LayoutDashboard,
  ListChecks,
  Mail,
  Network,
  Repeat,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Workflow,
  Zap,
} from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { getAIHomeDashboard, updateAIHomeWidgets } from '../services/api';
import {
  AIButton,
  AIBadge,
  AICard,
  AIEmpty,
  AINotice,
  AIParagraph,
  AIRow,
  AIScreenShell,
  AISectionTitle,
  AIStat,
  MEETING_UI,
  aiCopy,
} from '../components/AIExperienceUI';

function itemTitle(item) {
  if (!item) return '';
  if (typeof item === 'string') return item;
  return String(item.title || item.name || item.task || item.decision || item.label || item.description || 'Élément');
}

function ActionTile({ label, Icon, onPress, featured = false, fullWidth = false }) {
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.tile, featured && styles.tileFeatured, fullWidth && styles.tileFull]}
    >
      <View style={[styles.tileIconWrap, featured && styles.tileIconWrapFeatured]}>
        <Icon size={19} color={featured ? '#FFFFFF' : MEETING_UI.brand} strokeWidth={2.3} />
      </View>
      <Text style={[styles.tileLabel, featured && styles.tileLabelFeatured]} numberOfLines={2}>{label}</Text>
      <ChevronRight size={15} color={featured ? 'rgba(255, 255, 255, 0.75)' : '#B9A7D6'} strokeWidth={2.4} />
    </TouchableOpacity>
  );
}

function SectionHeader({ icon: Icon, children }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionIconWrap}>
        <Icon size={15} color={MEETING_UI.brand} strokeWidth={2.4} />
      </View>
      <Text style={styles.sectionTitle}>{children}</Text>
    </View>
  );
}

function MiniList({ items, emptyText, limit = 4 }) {
  if (!Array.isArray(items) || !items.length) return <AIEmpty text={emptyText} />;
  return (
    <View style={styles.list}>
      {items.slice(0, limit).map((item, index) => (
        <View key={`${itemTitle(item)}-${index}`} style={styles.listRow}>
          <View style={styles.dot} />
          <Text style={styles.listText} numberOfLines={2}>{itemTitle(item)}</Text>
        </View>
      ))}
    </View>
  );
}

export default function AIHomeScreen({ navigation, route, companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = String(activeLanguage || 'fr').toLowerCase().startsWith('fr');
  const cid = route?.params?.companyId || companyId;
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!cid) {
      setError(aiCopy(isFrench, 'Entreprise active introuvable.', 'Active company not found.'));
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getAIHomeDashboard({
        companyId: cid,
        timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
      });
      setDashboard(result || null);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || loadError?.message || aiCopy(isFrench, 'Impossible de charger le tableau de bord IA.', 'Unable to load the AI dashboard.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cid, isFrench]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggleWidget = async (widget) => {
    if (!cid || !dashboard?.widgets) return;
    const next = dashboard.widgets.map((entry) => (entry.key === widget.key ? { ...entry, enabled: !entry.enabled, order: entry.order, size: entry.size } : entry));
    try {
      await updateAIHomeWidgets(cid, next.map((entry) => ({ key: entry.key, enabled: entry.enabled, order: entry.order, size: entry.size })));
      setDashboard((current) => ({ ...current, widgets: next }));
    } catch (toggleError) {
      setError(toggleError?.response?.data?.error || toggleError?.message || aiCopy(isFrench, 'Impossible de mettre à jour les widgets.', 'Unable to update widgets.'));
    }
  };

  const score = dashboard?.productivityScore?.score ?? dashboard?.productivityScore ?? 0;
  const enabledWidgets = (dashboard?.widgets || []).filter((widget) => widget.enabled !== false);
  const summaryText = dashboard?.daySummary?.text || dashboard?.daySummary?.summary || dashboard?.daySummary || '';

  return (
    <AIScreenShell
      title={aiCopy(isFrench, 'GoOn AI', 'GoOn AI')}
      subtitle={aiCopy(isFrench, 'Votre assistant exécutif : avant, pendant et après chaque réunion.', 'Your executive assistant before, during and after every meeting.')}
      eyebrow="GOON AI · EXECUTIVE"
      variant="assistant"
      isFrench={isFrench}
      loading={loading}
      refreshing={refreshing}
      onRefresh={() => load(true)}
      onBack={() => navigation?.goBack?.()}
      error={error}
    >
      {loading ? null : (
        <View style={styles.heroCard}>
          <View pointerEvents="none" style={styles.heroCardOrb} />
          <View style={styles.heroCardTop}>
            <View style={styles.heroCardIcon}>
              <Sparkles size={20} color="#FFFFFF" strokeWidth={2.3} />
            </View>
            <View style={styles.heroCardMeta}>
              <Text style={styles.heroCardTitle}>{aiCopy(isFrench, 'Votre copilote exécutif', 'Your executive copilot')}</Text>
              <Text style={styles.heroCardSub}>{aiCopy(isFrench, 'Réunions, décisions et actions au même endroit.', 'Meetings, decisions and actions in one place.')}</Text>
            </View>
          </View>
          <View style={styles.heroCardChips}>
            <View style={styles.heroChip}>
              <ShieldCheck size={12} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.heroChipText}>{aiCopy(isFrench, 'Vous validez', 'You approve')}</Text>
            </View>
            <View style={styles.heroChip}>
              <Sparkles size={12} color="#FFFFFF" strokeWidth={2.4} />
              <Text style={styles.heroChipText}>{aiCopy(isFrench, 'IA sous contrôle', 'AI under control')}</Text>
            </View>
          </View>
        </View>
      )}

      <SectionHeader icon={Sparkles}>{aiCopy(isFrench, 'Essentiel', 'Essentials')}</SectionHeader>
      <AICard style={styles.sectionCard}>
        <View style={styles.actionGrid}>
          <ActionTile Icon={Sun} featured label={aiCopy(isFrench, 'Briefing du jour', "Today's Brief")} onPress={() => navigation?.navigate('TodayBrief', { companyId: cid })} />
          <ActionTile Icon={CalendarPlus} label={aiCopy(isFrench, 'Préparer une réunion', 'Prepare a meeting')} onPress={() => navigation?.navigate('MeetingAssistant', { companyId: cid })} />
          <ActionTile Icon={Brain} label={aiCopy(isFrench, 'Business Brain', 'Business Brain')} onPress={() => navigation?.navigate('BusinessBrain', { companyId: cid })} />
          <ActionTile Icon={Search} label={aiCopy(isFrench, 'Recherche IA', 'AI Search')} onPress={() => navigation?.navigate('AISearch', { companyId: cid })} />
        </View>
      </AICard>

      <SectionHeader icon={Zap}>{aiCopy(isFrench, 'Actions et automatisation', 'Actions & automation')}</SectionHeader>
      <AICard style={styles.sectionCard}>
        <View style={styles.actionGrid}>
          <ActionTile Icon={ShieldCheck} featured label={aiCopy(isFrench, 'Centre de validation', 'Approval Center')} onPress={() => navigation?.navigate('ApprovalCenter', { companyId: cid })} />
          <ActionTile Icon={Clock} label={aiCopy(isFrench, 'Actions en attente', 'Pending Actions')} onPress={() => navigation?.navigate('PendingActions', { companyId: cid })} />
          <ActionTile Icon={History} label={aiCopy(isFrench, 'Historique des actions', 'Action History')} onPress={() => navigation?.navigate('ActionHistory', { companyId: cid })} />
          <ActionTile Icon={Workflow} label={aiCopy(isFrench, 'Automatisations', 'Automation Rules')} onPress={() => navigation?.navigate('AutomationRules', { companyId: cid })} />
          <ActionTile Icon={Mail} fullWidth label={aiCopy(isFrench, 'Brouillons', 'Communication Drafts')} onPress={() => navigation?.navigate('CommunicationDrafts', { companyId: cid })} />
        </View>
      </AICard>

      <SectionHeader icon={BrainCircuit}>{aiCopy(isFrench, 'GoOn AI avancé', 'Advanced GoOn AI')}</SectionHeader>
      <AICard style={styles.sectionCard}>
        <View style={styles.actionGrid}>
          <ActionTile Icon={BrainCircuit} featured label={aiCopy(isFrench, 'Business Brain 2.0', 'Business Brain 2.0')} onPress={() => navigation?.navigate('AIBusinessBrain', { companyId: cid })} />
          <ActionTile Icon={Building2} label={aiCopy(isFrench, 'Recherche entreprise', 'Enterprise Search')} onPress={() => navigation?.navigate('EnterpriseSearch', { companyId: cid })} />
          <ActionTile Icon={Bot} label={aiCopy(isFrench, 'Copilot exécutif', 'Executive Copilot')} onPress={() => navigation?.navigate('ExecutiveCopilot', { companyId: cid })} />
          <ActionTile Icon={Network} label={aiCopy(isFrench, 'Graphe mémoire', 'Memory Graph')} onPress={() => navigation?.navigate('MemoryGraph', { companyId: cid })} />
          <ActionTile Icon={BarChart3} label={aiCopy(isFrench, 'Analyses IA & ROI', 'AI Analytics & ROI')} onPress={() => navigation?.navigate('AIAnalytics', { companyId: cid })} />
          <ActionTile Icon={Zap} label={aiCopy(isFrench, 'Workflows autonomes', 'Autonomous Workflows')} onPress={() => navigation?.navigate('WorkflowAutomation', { companyId: cid })} />
        </View>
      </AICard>

      {dashboard ? (
        <>
          <AICard style={styles.summaryCard}>
            <AIRow style={styles.between}>
              <View style={styles.summaryTitleRow}>
                <View style={styles.summaryIconWrap}>
                  <Sun size={15} color={MEETING_UI.brand} strokeWidth={2.4} />
                </View>
                <Text style={styles.cardTitle}>{aiCopy(isFrench, 'Résumé de la journée', 'Day summary')}</Text>
              </View>
              <AIBadge label={dashboard.date || aiCopy(isFrench, "Aujourd'hui", 'Today')} tone="brand" />
            </AIRow>
            <AIParagraph muted={!summaryText}>
              {summaryText || aiCopy(isFrench, 'Aucune activité planifiée pour le moment.', 'No activity planned yet.')}
            </AIParagraph>
            {dashboard.dataCompleteness?.complete === false ? (
              <AINotice tone="warning" text={dashboard.dataCompleteness?.note || aiCopy(isFrench, 'Certaines données sont incomplètes.', 'Some data is incomplete.')} />
            ) : null}
          </AICard>

          <View style={styles.statGrid}>
            <View style={styles.statCell}>
              <AIStat label={aiCopy(isFrench, 'Score de productivité', 'Productivity score')} value={score} helper={aiCopy(isFrench, 'Indicatif, basé sur vos données GoOn.', 'Indicative, based on your GoOn data.')} tone="brand" />
            </View>
            <View style={styles.statCell}>
              <AIStat label={aiCopy(isFrench, 'Réunions à venir', 'Upcoming meetings')} value={(dashboard.nextMeetings || []).length} tone="info" />
            </View>
            <View style={styles.statCell}>
              <AIStat label={aiCopy(isFrench, 'Tâches urgentes', 'Urgent tasks')} value={(dashboard.urgentTasks || []).length} tone="warning" />
            </View>
            <View style={styles.statCell}>
              <AIStat label={aiCopy(isFrench, 'Promesses à tenir', 'Promises to keep')} value={(dashboard.promises || []).length} tone="success" />
            </View>
          </View>

          <AISectionTitle>{aiCopy(isFrench, 'Widgets configurables', 'Configurable widgets')}</AISectionTitle>
          <AIRow>
            {(dashboard.widgets || []).map((widget) => (
              <TouchableOpacity
                key={widget.key}
                onPress={() => toggleWidget(widget)}
                style={[styles.widgetChip, widget.enabled !== false && styles.widgetChipActive]}
                accessibilityRole="button"
                accessibilityLabel={`${widget.key} ${widget.enabled !== false ? 'activé' : 'désactivé'}`}
              >
                <Text style={[styles.widgetChipText, widget.enabled !== false && styles.widgetChipTextActive]}>
                  {widget.enabled !== false ? '✓ ' : '○ '}{widget.key}
                </Text>
              </TouchableOpacity>
            ))}
          </AIRow>

          {enabledWidgets.map((widget) => (
            <View key={widget.key}>
              {widget.key === 'next_meetings' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Prochaines réunions', 'Upcoming meetings')}</AISectionTitle>
                  <MiniList items={dashboard.nextMeetings} emptyText={aiCopy(isFrench, 'Aucune réunion à venir.', 'No upcoming meeting.')} />
                  <AIButton label={aiCopy(isFrench, 'Préparer ma réunion', 'Prepare my meeting')} variant="ghost" onPress={() => navigation?.navigate('MeetingAssistant', { companyId: cid, meetingId: dashboard.nextMeetings?.[0]?._id || dashboard.nextMeetings?.[0]?.id || '' })} />
                </AICard>
              ) : null}
              {widget.key === 'urgent_tasks' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Tâches urgentes', 'Urgent tasks')}</AISectionTitle>
                  <MiniList items={dashboard.urgentTasks} emptyText={aiCopy(isFrench, 'Aucune tâche urgente.', 'No urgent task.')} />
                </AICard>
              ) : null}
              {widget.key === 'promises' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Promesses à tenir', 'Promises to keep')}</AISectionTitle>
                  <MiniList items={dashboard.promises} emptyText={aiCopy(isFrench, 'Aucune promesse en attente.', 'No pending promise.')} />
                </AICard>
              ) : null}
              {widget.key === 'pending_decisions' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Décisions en attente', 'Pending decisions')}</AISectionTitle>
                  <MiniList items={dashboard.pendingDecisions} emptyText={aiCopy(isFrench, 'Aucune décision en attente.', 'No pending decision.')} />
                </AICard>
              ) : null}
              {widget.key === 'priority_customers' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Clients prioritaires', 'Priority customers')}</AISectionTitle>
                  <MiniList items={dashboard.priorityCustomers} emptyText={aiCopy(isFrench, 'Aucun client prioritaire identifié.', 'No priority customer identified.')} />
                </AICard>
              ) : null}
              {widget.key === 'opportunities' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Opportunités détectées', 'Detected opportunities')}</AISectionTitle>
                  <MiniList items={dashboard.opportunities} emptyText={aiCopy(isFrench, 'Aucune opportunité détectée.', 'No opportunity detected.')} />
                </AICard>
              ) : null}
              {widget.key === 'risks' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Risques ouverts', 'Open risks')}</AISectionTitle>
                  <MiniList items={dashboard.risks} emptyText={aiCopy(isFrench, 'Aucun risque ouvert.', 'No open risk.')} />
                </AICard>
              ) : null}
              {widget.key === 'reminders' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Rappels importants', 'Important reminders')}</AISectionTitle>
                  <MiniList items={dashboard.reminders} emptyText={aiCopy(isFrench, 'Aucun rappel.', 'No reminder.')} />
                </AICard>
              ) : null}
              {widget.key === 'recent_documents' ? (
                <AICard>
                  <AISectionTitle>{aiCopy(isFrench, 'Documents récemment utilisés', 'Recently used documents')}</AISectionTitle>
                  <MiniList items={dashboard.recentDocuments} emptyText={aiCopy(isFrench, 'Aucun document récent.', 'No recent document.')} />
                </AICard>
              ) : null}
            </View>
          ))}

          <SectionHeader icon={Search}>{aiCopy(isFrench, 'Explorer', 'Explore')}</SectionHeader>
          <AICard style={styles.sectionCard}>
            <View style={styles.actionGrid}>
              <ActionTile Icon={ListChecks} label={aiCopy(isFrench, 'Tâches', 'Tasks')} onPress={() => navigation?.navigate('AITasks', { companyId: cid })} />
              <ActionTile Icon={Repeat} label={aiCopy(isFrench, 'Suivi', 'Follow-up')} onPress={() => navigation?.navigate('AIFollowUp', { companyId: cid })} />
              <ActionTile Icon={Database} label={aiCopy(isFrench, 'Mémoire', 'Memory')} onPress={() => navigation?.navigate('AIMemory', { companyId: cid })} />
              <ActionTile Icon={LayoutDashboard} label={aiCopy(isFrench, 'Dashboard exécutif', 'Executive dashboard')} onPress={() => navigation?.navigate('ExecutiveDashboard', { companyId: cid })} />
              <ActionTile Icon={Bell} fullWidth label={aiCopy(isFrench, 'Notifications', 'Notifications')} onPress={() => navigation?.navigate('AINotifications', { companyId: cid })} />
            </View>
          </AICard>
        </>
      ) : !loading ? (
        <AIEmpty text={aiCopy(isFrench, 'Tableau de bord indisponible.', 'Dashboard unavailable.')} />
      ) : null}
    </AIScreenShell>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    backgroundColor: '#6A1FA0', borderRadius: 22, padding: 16, gap: 12, overflow: 'hidden',
    shadowColor: '#3B0F5C', shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6,
  },
  heroCardOrb: {
    position: 'absolute', width: 170, height: 170, borderRadius: 85,
    backgroundColor: 'rgba(255, 255, 255, 0.12)', top: -85, right: -45,
  },
  heroCardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroCardIcon: {
    width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  heroCardMeta: { flex: 1, minWidth: 0 },
  heroCardTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '900', letterSpacing: -0.2 },
  heroCardSub: { color: 'rgba(255, 255, 255, 0.8)', fontSize: 12, lineHeight: 17, marginTop: 2 },
  heroCardChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  heroChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: 999, backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  heroChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 6 },
  sectionIconWrap: {
    width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
    backgroundColor: MEETING_UI.brandSoft,
  },
  sectionTitle: { color: MEETING_UI.text, fontSize: 16, fontWeight: '900', letterSpacing: -0.2 },
  sectionCard: { borderRadius: 22, borderColor: '#ECE8F6', padding: 12 },
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    flexBasis: '47%', flexGrow: 1, minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 12, paddingVertical: 10, borderRadius: 18,
    backgroundColor: '#F7F3FC', borderWidth: 1, borderColor: '#EDE4F7',
  },
  tileFeatured: {
    backgroundColor: MEETING_UI.brand, borderColor: MEETING_UI.brand,
    shadowColor: '#3B0F5C', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  tileFull: { flexBasis: '100%' },
  tileIconWrap: {
    width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9DEF6',
  },
  tileIconWrapFeatured: { backgroundColor: 'rgba(255, 255, 255, 0.18)', borderColor: 'rgba(255, 255, 255, 0.2)' },
  tileLabel: { flex: 1, color: '#3B1760', fontSize: 12.5, fontWeight: '800', lineHeight: 17 },
  tileLabelFeatured: { color: '#FFFFFF' },
  summaryCard: { borderRadius: 22, borderColor: '#ECE8F6' },
  summaryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  summaryIconWrap: {
    width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
    backgroundColor: MEETING_UI.brandSoft,
  },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCell: { flexBasis: '47%', flexGrow: 1 },
  between: { justifyContent: 'space-between', width: '100%' },
  cardTitle: { color: MEETING_UI.text, fontSize: 15, fontWeight: '800', flex: 1 },
  list: { gap: 6, marginTop: 4 },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: MEETING_UI.brand, marginTop: 6 },
  listText: { color: MEETING_UI.text, fontSize: 13, lineHeight: 19, flex: 1 },
  widgetChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#F7F3FC', borderWidth: 1, borderColor: '#EDE4F7' },
  widgetChipActive: { backgroundColor: MEETING_UI.brandSoft, borderColor: '#E3D3F5' },
  widgetChipText: { color: MEETING_UI.muted, fontSize: 11, fontWeight: '700' },
  widgetChipTextActive: { color: MEETING_UI.brand },
});
