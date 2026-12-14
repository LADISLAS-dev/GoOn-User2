import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Archive, Check, Play, Plus, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { archiveBusinessWorkflow, createBusinessWorkflow, getBusinessWorkflows, startBusinessWorkflow } from '../services/api';

export default function ProWorkflowsScreen({ companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [workflows, setWorkflows] = useState([]);
  const [runs, setRuns] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [view, setView] = useState('templates');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editorVisible, setEditorVisible] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [stepLines, setStepLines] = useState('');
  const styles = useMemo(() => createStyles(), []);

  const copy = isFrench
    ? { title: 'Workflows', subtitle: 'Créez des checklists réutilisables à partir des tâches.', templates: 'Modèles', runs: 'Exécutions', add: 'Nouveau workflow', emptyTemplates: 'Aucun workflow. Créez un modèle avec une étape par ligne.', emptyRuns: 'Aucune exécution pour le moment.', workflowTitle: 'Nom du workflow', description: 'Description', steps: 'Étapes (une par ligne)', create: 'Créer le workflow', cancel: 'Annuler', start: 'Lancer', archive: 'Archiver', confirmArchive: 'Archiver ce workflow ?', confirmStart: 'Créer une tâche pour chaque étape de ce workflow ?', stepCount: 'étapes', progress: 'Terminées', completed: 'Terminé', active: 'En cours', loadError: 'Impossible de charger les workflows.', saveError: 'Impossible d’enregistrer le workflow.', noSteps: 'Ajoutez au moins une étape.', limit: 'Un workflow peut contenir au maximum 12 étapes.' }
    : { title: 'Workflows', subtitle: 'Create reusable checklists from business tasks.', templates: 'Templates', runs: 'Runs', add: 'New workflow', emptyTemplates: 'No workflows. Create a template with one step per line.', emptyRuns: 'No runs yet.', workflowTitle: 'Workflow name', description: 'Description', steps: 'Steps (one per line)', create: 'Create workflow', cancel: 'Cancel', start: 'Start', archive: 'Archive', confirmArchive: 'Archive this workflow?', confirmStart: 'Create one task for each step in this workflow?', stepCount: 'steps', progress: 'Completed', completed: 'Completed', active: 'In progress', loadError: 'Unable to load workflows.', saveError: 'Unable to save workflow.', noSteps: 'Add at least one step.', limit: 'A workflow can contain at most 12 steps.' };

  const load = useCallback(async (silent = false) => {
    if (!companyId) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getBusinessWorkflows(companyId);
      setWorkflows(result?.data?.workflows || []);
      setRuns(result?.data?.runs || []);
      setCanManage(Boolean(result?.capabilities?.canManage));
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.loadError);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [companyId, copy.loadError]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const resetEditor = () => {
    setTitle('');
    setDescription('');
    setStepLines('');
    setEditorVisible(false);
  };

  const saveWorkflow = async () => {
    const steps = stepLines.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (!steps.length) { setError(copy.noSteps); return; }
    if (steps.length > 12) { setError(copy.limit); return; }
    setSaving(true);
    setError('');
    try {
      await createBusinessWorkflow(companyId, {
        title,
        description,
        steps: steps.map((stepTitle) => ({ title: stepTitle })),
      });
      resetEditor();
      setView('templates');
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const startWorkflow = (workflow) => Alert.alert(
    copy.start,
    copy.confirmStart,
    [
      { text: copy.cancel, style: 'cancel' },
      { text: copy.start, onPress: async () => {
        try {
          await startBusinessWorkflow(workflow._id);
          setView('runs');
          await load(true);
        } catch (startError) {
          setError(startError?.response?.data?.error || startError?.message || copy.saveError);
        }
      } },
    ],
  );

  const archiveWorkflow = (workflow) => Alert.alert(
    copy.archive,
    copy.confirmArchive,
    [
      { text: copy.cancel, style: 'cancel' },
      { text: copy.archive, style: 'destructive', onPress: async () => {
        try {
          await archiveBusinessWorkflow(workflow._id);
          await load(true);
        } catch (archiveError) {
          setError(archiveError?.response?.data?.error || archiveError?.message || copy.saveError);
        }
      } },
    ],
  );

  const renderWorkflow = ({ item }) => (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{item.title}</Text>
      {item.description ? <Text style={styles.cardDescription}>{item.description}</Text> : null}
      <Text style={styles.cardMeta}>{item.steps?.length || 0} {copy.stepCount}</Text>
      <View style={styles.stepPreview}>
        {(item.steps || []).slice(0, 4).map((step, index) => <Text key={`${item._id}-${index}`} style={styles.stepText}>{index + 1}. {step.title}</Text>)}
        {item.steps?.length > 4 ? <Text style={styles.stepMore}>+{item.steps.length - 4}</Text> : null}
      </View>
      {canManage ? <View style={styles.actions}>
        <TouchableOpacity style={styles.startButton} onPress={() => startWorkflow(item)} accessibilityRole="button" accessibilityLabel={copy.start}><Play size={14} color="#FFFFFF" /><Text style={styles.startText}>{copy.start}</Text></TouchableOpacity>
        <TouchableOpacity style={styles.iconButton} onPress={() => archiveWorkflow(item)} accessibilityRole="button" accessibilityLabel={copy.archive}><Archive size={15} color="#9A3D45" /></TouchableOpacity>
      </View> : null}
    </View>
  );

  const renderRun = ({ item }) => {
    const tasks = item.tasks || [];
    const completedCount = tasks.filter((task) => task.status === 'done').length;
    const isComplete = tasks.length > 0 && completedCount === tasks.length;
    return (
      <View style={styles.card}>
        <View style={styles.runHeader}>
          <Text style={styles.cardTitle}>{item.title}</Text>
          <Text style={[styles.runStatus, isComplete && styles.runStatusDone]}>{isComplete ? copy.completed : copy.active}</Text>
        </View>
        <Text style={styles.cardMeta}>{copy.progress}: {completedCount}/{tasks.length}</Text>
        <View style={styles.runSteps}>
          {tasks.sort((left, right) => left.workflowStepIndex - right.workflowStepIndex).map((task) => (
            <View key={String(task._id)} style={styles.runStep}>
              <View style={[styles.stepDot, task.status === 'done' && styles.stepDotDone]}>{task.status === 'done' ? <Check size={12} color="#FFFFFF" /> : null}</View>
              <Text style={[styles.runStepText, task.status === 'done' && styles.runStepDone]}>{task.title}</Text>
            </View>
          ))}
        </View>
      </View>
    );
  };

  const data = view === 'templates' ? workflows : runs;

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.header} edges={['top']}>
        <View style={styles.headerCopy}><Text style={styles.title}>{copy.title}</Text><Text style={styles.subtitle}>{copy.subtitle}</Text></View>
        {canManage && view === 'templates' ? <TouchableOpacity style={styles.addButton} onPress={() => setEditorVisible(true)} accessibilityRole="button" accessibilityLabel={copy.add}><Plus size={18} color="#FFFFFF" /></TouchableOpacity> : null}
      </SafeAreaView>
      <View style={styles.tabs}>
        {['templates', 'runs'].map((tab) => <TouchableOpacity key={tab} style={[styles.tab, view === tab && styles.tabActive]} onPress={() => setView(tab)}><Text style={[styles.tabText, view === tab && styles.tabTextActive]}>{copy[tab]}</Text></TouchableOpacity>)}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <ActivityIndicator style={styles.loader} color="#176B55" /> : (
        <FlatList
          data={data}
          keyExtractor={(item) => String(item._id)}
          renderItem={view === 'templates' ? renderWorkflow : renderRun}
          contentContainerStyle={styles.list}
          refreshing={refreshing}
          onRefresh={() => load(true)}
          ListEmptyComponent={error ? null : <Text style={styles.empty}>{view === 'templates' ? copy.emptyTemplates : copy.emptyRuns}</Text>}
        />
      )}
      <Modal visible={editorVisible} animationType="slide" onRequestClose={resetEditor}>
        <SafeAreaProvider>
        <SafeAreaView style={styles.root} edges={['bottom']}>
          <SafeAreaView style={styles.modalHeader} edges={['top']}><Text style={styles.modalTitle}>{copy.add}</Text><TouchableOpacity onPress={resetEditor} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={20} color="#202823" /></TouchableOpacity></SafeAreaView>
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            <Field label={copy.workflowTitle} value={title} onChangeText={setTitle} />
            <Field label={copy.description} value={description} onChangeText={setDescription} multiline />
            <Field label={copy.steps} value={stepLines} onChangeText={setStepLines} multiline placeholder={isFrench ? 'Recevoir la demande\nVérifier les informations\nConfirmer la livraison' : 'Receive request\nReview details\nConfirm delivery'} />
            <TouchableOpacity style={[styles.createButton, saving && styles.disabled]} onPress={saveWorkflow} disabled={saving}>{saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.createText}>{copy.create}</Text>}</TouchableOpacity>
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

const styles = createStyles();
function createStyles() {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: '#F5F7F4' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E1E9E2' },
    headerCopy: { flex: 1 },
    title: { color: '#202823', fontSize: 22, fontWeight: '800' },
    subtitle: { color: '#68756B', fontSize: 12, marginTop: 4 },
    addButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: '#176B55' },
    tabs: { flexDirection: 'row', gap: 8, padding: 12 },
    tab: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#E7ECE7' },
    tabActive: { backgroundColor: '#176B55' },
    tabText: { color: '#526057', fontSize: 12, fontWeight: '700' },
    tabTextActive: { color: '#FFFFFF' },
    list: { padding: 14, gap: 10, flexGrow: 1 },
    card: { padding: 14, borderRadius: 11, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    cardTitle: { flex: 1, color: '#202823', fontSize: 15, fontWeight: '800' },
    cardDescription: { color: '#58655C', fontSize: 12, lineHeight: 17, marginTop: 6 },
    cardMeta: { color: '#176B55', fontSize: 11, fontWeight: '700', marginTop: 7 },
    stepPreview: { gap: 4, marginTop: 9 },
    stepText: { color: '#56635A', fontSize: 12 },
    stepMore: { color: '#176B55', fontSize: 11, fontWeight: '700' },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
    startButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#176B55' },
    startText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
    iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#FBEDEE' },
    runHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    runStatus: { color: '#805A15', fontSize: 10, fontWeight: '800' },
    runStatusDone: { color: '#176B55' },
    runSteps: { gap: 8, marginTop: 11 },
    runStep: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    stepDot: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#DFE6E0' },
    stepDotDone: { backgroundColor: '#176B55' },
    runStepText: { flex: 1, color: '#39443C', fontSize: 12 },
    runStepDone: { color: '#176B55' },
    empty: { color: '#68756B', textAlign: 'center', marginTop: 42, fontSize: 14 },
    error: { color: '#A83232', marginHorizontal: 14, fontSize: 12 },
    loader: { marginTop: 40 },
    modalHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    modalTitle: { color: '#202823', fontSize: 18, fontWeight: '800' },
    form: { padding: 18, gap: 12 },
    field: { gap: 6 },
    fieldLabel: { color: '#455248', fontSize: 12, fontWeight: '700' },
    input: { minHeight: 44, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D6E0D7', backgroundColor: '#FFFFFF', color: '#202823', fontSize: 14 },
    multiline: { minHeight: 90, paddingTop: 12, textAlignVertical: 'top' },
    createButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 9, backgroundColor: '#176B55' },
    createText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    disabled: { opacity: 0.6 },
  });
}
