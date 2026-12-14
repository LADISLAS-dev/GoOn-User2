import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Check, Pencil, Plus, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { cancelBusinessTask, createBusinessTask, getBusinessTasks, getCompanyTeam, updateBusinessTask } from '../services/api';

const EMPTY_TASK = { title: '', description: '', status: 'todo', priority: 'normal', dueAt: '', assigneeId: '' };
const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'];
const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'];

export default function ProTasksScreen({ companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [tasks, setTasks] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [taskDraft, setTaskDraft] = useState(EMPTY_TASK);
  const styles = useMemo(() => createStyles(), []);

  const copy = isFrench
    ? { title: 'Tâches', subtitle: 'Organisez les actions et échéances de l’entreprise.', add: 'Nouvelle tâche', empty: 'Aucune tâche pour cet état.', titleField: 'Titre', description: 'Description', dueAt: 'Échéance (AAAA-MM-JJ)', assignee: 'Responsable', unassigned: 'Non assignée', priority: 'Priorité', status: 'État', save: 'Enregistrer', cancel: 'Annuler', edit: 'Modifier', archive: 'Annuler la tâche', saveError: 'Impossible d’enregistrer la tâche.', loadError: 'Impossible de charger les tâches.', confirmCancel: 'Annuler cette tâche ?', all: 'Toutes', todo: 'À faire', in_progress: 'En cours', blocked: 'Bloquée', done: 'Terminée', cancelled: 'Annulée', low: 'Basse', normal: 'Normale', high: 'Haute', urgent: 'Urgente' }
    : { title: 'Tasks', subtitle: 'Organize company actions and due dates.', add: 'New task', empty: 'No tasks for this status.', titleField: 'Title', description: 'Description', dueAt: 'Due date (YYYY-MM-DD)', assignee: 'Assignee', unassigned: 'Unassigned', priority: 'Priority', status: 'Status', save: 'Save', cancel: 'Cancel', edit: 'Edit', archive: 'Cancel task', saveError: 'Unable to save task.', loadError: 'Unable to load tasks.', confirmCancel: 'Cancel this task?', all: 'All', todo: 'To do', in_progress: 'In progress', blocked: 'Blocked', done: 'Done', cancelled: 'Cancelled', low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

  const load = useCallback(async (silent = false) => {
    if (!companyId) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getBusinessTasks(companyId);
      setTasks(result?.data || []);
      setCanManage(Boolean(result?.capabilities?.canManage));
      setError('');
      if (result?.capabilities?.canManage) {
        try {
          const team = await getCompanyTeam(companyId);
          setEmployees((team?.employees || []).filter((employee) => employee.status === 'active' && employee.userId));
        } catch (_) {
          setEmployees([]);
        }
      } else {
        setEmployees([]);
      }
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.loadError);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [companyId, copy.loadError]);

  useFocusEffect(useCallback(() => {
    load();
  }, [load]));

  const openNew = () => {
    setEditingId('');
    setTaskDraft(EMPTY_TASK);
    setEditorVisible(true);
  };

  const openEdit = (task) => {
    setEditingId(String(task._id));
    setTaskDraft({
      title: task.title || '',
      description: task.description || '',
      status: task.status || 'todo',
      priority: task.priority || 'normal',
      dueAt: task.dueAt ? new Date(task.dueAt).toISOString().slice(0, 10) : '',
      assigneeId: task.assigneeId?._id ? String(task.assigneeId._id) : '',
    });
    setEditorVisible(true);
  };

  const save = async () => {
    if (!taskDraft.title.trim()) {
      setError(isFrench ? 'Le titre est obligatoire.' : 'A title is required.');
      return;
    }
    setSaving(true);
    setError('');
    const dueAt = taskDraft.dueAt.trim() ? new Date(`${taskDraft.dueAt.trim()}T12:00:00.000Z`) : null;
    const payload = { ...taskDraft, dueAt, assigneeId: taskDraft.assigneeId || null };
    try {
      if (editingId) await updateBusinessTask(editingId, payload);
      else await createBusinessTask(companyId, payload);
      setEditorVisible(false);
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const cancelTask = (task) => Alert.alert(
    copy.archive,
    copy.confirmCancel,
    [
      { text: copy.cancel, style: 'cancel' },
      { text: copy.archive, style: 'destructive', onPress: async () => {
        try {
          await cancelBusinessTask(task._id);
          await load(true);
        } catch (cancelError) {
          setError(cancelError?.response?.data?.error || cancelError?.message || copy.saveError);
        }
      } },
    ],
  );

  const markTaskDone = async (task) => {
    try {
      await updateBusinessTask(task._id, {
        title: task.title,
        description: task.description,
        status: 'done',
        priority: task.priority,
        dueAt: task.dueAt,
        assigneeId: task.assigneeId?._id || task.assigneeId || null,
      });
      await load(true);
    } catch (updateError) {
      setError(updateError?.response?.data?.error || copy.saveError);
    }
  };

  const filteredTasks = statusFilter === 'all' ? tasks : tasks.filter((task) => task.status === statusFilter);
  const labelForEmployee = (employee) => employee.userId?.name || employee.userId?.email || (isFrench ? 'Membre' : 'Team member');
  const labelForAssignee = (task) => task.assigneeId?.userId?.name || copy.unassigned;
  const renderTask = ({ item }) => {
    const overdue = item.dueAt && new Date(item.dueAt).getTime() < Date.now() && !['done', 'cancelled'].includes(item.status);
    return (
      <View style={[styles.taskCard, item.status === 'done' && styles.taskDone]}>
        <View style={styles.taskHeader}>
          <View style={styles.taskCopy}>
            <Text style={styles.taskTitle} numberOfLines={2}>{item.title}</Text>
            <Text style={[styles.priority, item.priority === 'urgent' && styles.priorityUrgent]}>{copy[item.priority] || item.priority}</Text>
          </View>
          <Text style={[styles.statusBadge, item.status === 'done' && styles.statusDone, item.status === 'blocked' && styles.statusBlocked]}>{copy[item.status] || item.status}</Text>
        </View>
        {item.description ? <Text style={styles.taskDescription} numberOfLines={3}>{item.description}</Text> : null}
        <View style={styles.metaRow}>
          <Text style={[styles.meta, overdue && styles.overdue]}>{item.dueAt ? new Date(item.dueAt).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US') : (isFrench ? 'Sans échéance' : 'No due date')}</Text>
          <Text style={styles.meta}>{labelForAssignee(item)}</Text>
        </View>
        {canManage ? (
          <View style={styles.actions}>
            <TouchableOpacity style={styles.iconButton} onPress={() => openEdit(item)} accessibilityRole="button" accessibilityLabel={copy.edit}><Pencil size={15} color="#176B55" /></TouchableOpacity>
            {item.status !== 'done' && item.status !== 'cancelled' ? <TouchableOpacity style={styles.iconButton} onPress={() => markTaskDone(item)} accessibilityRole="button" accessibilityLabel={copy.done}><Check size={16} color="#176B55" /></TouchableOpacity> : null}
            {item.status !== 'cancelled' && item.status !== 'done' ? <TouchableOpacity style={styles.cancelButton} onPress={() => cancelTask(item)} accessibilityRole="button" accessibilityLabel={copy.archive}><X size={15} color="#A83232" /></TouchableOpacity> : null}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.header} edges={['top']}>
        <View style={styles.headerCopy}><Text style={styles.title}>{copy.title}</Text><Text style={styles.subtitle}>{copy.subtitle}</Text></View>
        {canManage ? <TouchableOpacity style={styles.addButton} onPress={openNew} accessibilityRole="button" accessibilityLabel={copy.add}><Plus size={18} color="#FFFFFF" /></TouchableOpacity> : null}
      </SafeAreaView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {['all', 'todo', 'in_progress', 'blocked', 'done'].map((status) => (
          <TouchableOpacity key={status} style={[styles.filterChip, statusFilter === status && styles.filterChipActive]} onPress={() => setStatusFilter(status)}>
            <Text style={[styles.filterText, statusFilter === status && styles.filterTextActive]}>{copy[status]}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <ActivityIndicator style={styles.loader} color="#176B55" /> : (
        <FlatList
          data={filteredTasks}
          keyExtractor={(task) => String(task._id)}
          renderItem={renderTask}
          contentContainerStyle={styles.list}
          refreshing={refreshing}
          onRefresh={() => load(true)}
          ListEmptyComponent={error ? null : <Text style={styles.empty}>{copy.empty}</Text>}
        />
      )}
      <Modal visible={editorVisible} animationType="slide" onRequestClose={() => setEditorVisible(false)}>
        <SafeAreaProvider>
        <SafeAreaView style={styles.root} edges={['bottom']}>
          <SafeAreaView style={styles.modalHeader} edges={['top']}><Text style={styles.modalTitle}>{editingId ? copy.edit : copy.add}</Text><TouchableOpacity onPress={() => setEditorVisible(false)} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={20} color="#202823" /></TouchableOpacity></SafeAreaView>
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            <Field label={copy.titleField} value={taskDraft.title} onChangeText={(title) => setTaskDraft((current) => ({ ...current, title }))} />
            <Field label={copy.description} value={taskDraft.description} onChangeText={(description) => setTaskDraft((current) => ({ ...current, description }))} multiline />
            <Field label={copy.dueAt} value={taskDraft.dueAt} onChangeText={(dueAt) => setTaskDraft((current) => ({ ...current, dueAt }))} placeholder="2026-12-31" />
            <Text style={styles.fieldLabel}>{copy.priority}</Text>
            <OptionRow options={TASK_PRIORITIES} value={taskDraft.priority} labels={copy} onSelect={(priority) => setTaskDraft((current) => ({ ...current, priority }))} styles={styles} />
            <Text style={styles.fieldLabel}>{copy.status}</Text>
            <OptionRow options={TASK_STATUSES} value={taskDraft.status} labels={copy} onSelect={(status) => setTaskDraft((current) => ({ ...current, status }))} styles={styles} />
            <Text style={styles.fieldLabel}>{copy.assignee}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeOptions}>
              {[{ _id: '', label: copy.unassigned }, ...employees.map((employee) => ({ _id: String(employee._id), label: labelForEmployee(employee) }))].map((employee) => (
                <TouchableOpacity key={employee._id || 'unassigned'} style={[styles.option, taskDraft.assigneeId === employee._id && styles.optionSelected]} onPress={() => setTaskDraft((current) => ({ ...current, assigneeId: employee._id }))}>
                  <Text style={[styles.optionText, taskDraft.assigneeId === employee._id && styles.optionTextSelected]} numberOfLines={1}>{employee.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={[styles.saveButton, saving && styles.disabled]} onPress={save} disabled={saving}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveText}>{copy.save}</Text>}
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </SafeAreaView>
  );
}

function Field({ label, ...props }) {
  return <View style={styles.field}><Text style={styles.fieldLabel}>{label}</Text><TextInput {...props} style={[styles.input, props.multiline && styles.multiline]} placeholder={label} placeholderTextColor="#8A938B" /></View>;
}

function OptionRow({ options, value, labels, onSelect, styles }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeOptions}>
      {options.map((option) => (
        <TouchableOpacity key={option} style={[styles.option, value === option && styles.optionSelected]} onPress={() => onSelect(option)}>
          <Text style={[styles.optionText, value === option && styles.optionTextSelected]}>{labels[option]}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

const styles = createStyles();
function createStyles() {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: '#F5F7F4' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E1E9E2' },
    headerCopy: { flex: 1 },
    title: { color: '#202823', fontSize: 22, fontWeight: '800' },
    subtitle: { color: '#68756B', fontSize: 13, marginTop: 4 },
    addButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: '#176B55' },
    filters: { gap: 7, paddingHorizontal: 14, paddingVertical: 12 },
    filterChip: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#E7ECE7' },
    filterChipActive: { backgroundColor: '#176B55' },
    filterText: { color: '#526057', fontSize: 12, fontWeight: '700' },
    filterTextActive: { color: '#FFFFFF' },
    list: { padding: 14, gap: 9, flexGrow: 1 },
    taskCard: { padding: 14, borderRadius: 11, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    taskDone: { opacity: 0.72 },
    taskHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    taskCopy: { flex: 1 },
    taskTitle: { color: '#202823', fontSize: 15, fontWeight: '800' },
    priority: { color: '#657267', fontSize: 11, fontWeight: '700', marginTop: 5 },
    priorityUrgent: { color: '#A83232' },
    statusBadge: { color: '#526057', fontSize: 10, fontWeight: '800', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, backgroundColor: '#E8ECE8' },
    statusDone: { color: '#176B55', backgroundColor: '#E5F2EB' },
    statusBlocked: { color: '#8B5C12', backgroundColor: '#FFF1D8' },
    taskDescription: { color: '#4C5850', fontSize: 13, lineHeight: 18, marginTop: 9 },
    metaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 10 },
    meta: { color: '#68756B', fontSize: 11 },
    overdue: { color: '#A83232', fontWeight: '800' },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 7, marginTop: 10 },
    iconButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#E8F2ED' },
    cancelButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#FBEDEE' },
    empty: { color: '#68756B', textAlign: 'center', marginTop: 44, fontSize: 14 },
    error: { color: '#A83232', marginHorizontal: 14, marginBottom: 8, fontSize: 12 },
    loader: { marginTop: 40 },
    modalHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    modalTitle: { color: '#202823', fontSize: 18, fontWeight: '800' },
    form: { padding: 18, gap: 12 },
    field: { gap: 6 },
    fieldLabel: { color: '#455248', fontSize: 12, fontWeight: '700' },
    input: { minHeight: 44, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D6E0D7', backgroundColor: '#FFFFFF', color: '#202823', fontSize: 14 },
    multiline: { minHeight: 92, paddingTop: 12, textAlignVertical: 'top' },
    assigneeOptions: { gap: 7 },
    option: { maxWidth: 180, minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#E7ECE7' },
    optionSelected: { backgroundColor: '#176B55' },
    optionText: { color: '#526057', fontSize: 12, fontWeight: '700' },
    optionTextSelected: { color: '#FFFFFF' },
    saveButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 9, backgroundColor: '#176B55' },
    saveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    disabled: { opacity: 0.6 },
  });
}
