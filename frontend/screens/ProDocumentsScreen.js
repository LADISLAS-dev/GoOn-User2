import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import { Archive, Download, FileText, Paperclip, Pencil, Plus, Trash2, X } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { archiveBusinessDocument, createBusinessDocument, deleteBusinessDocumentAttachment, getBusinessDocumentAttachmentUrl, getBusinessDocuments, updateBusinessDocument, uploadBusinessDocumentAttachment } from '../services/api';

const CATEGORIES = ['policy', 'procedure', 'template', 'note'];
const EMPTY_DOCUMENT = { title: '', category: 'note', content: '' };

export default function ProDocumentsScreen({ companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [documents, setDocuments] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [error, setError] = useState('');
  const [editorVisible, setEditorVisible] = useState(false);
  const [viewingDocument, setViewingDocument] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [draft, setDraft] = useState(EMPTY_DOCUMENT);
  const styles = useMemo(() => createStyles(), []);

  const copy = isFrench
    ? { title: 'Documents', subtitle: 'Notes, procédures et politiques internes.', add: 'Nouveau document', empty: 'Aucun document dans cette catégorie.', all: 'Tous', policy: 'Politique', procedure: 'Procédure', template: 'Modèle', note: 'Note', titleField: 'Titre', content: 'Contenu', save: 'Enregistrer', cancel: 'Annuler', edit: 'Modifier', archive: 'Archiver', confirmArchive: 'Archiver ce document ?', loadError: 'Impossible de charger les documents.', saveError: 'Impossible d’enregistrer le document.' }
    : { title: 'Documents', subtitle: 'Internal notes, procedures and policies.', add: 'New document', empty: 'No documents in this category.', all: 'All', policy: 'Policy', procedure: 'Procedure', template: 'Template', note: 'Note', titleField: 'Title', content: 'Content', save: 'Save', cancel: 'Cancel', edit: 'Edit', archive: 'Archive', confirmArchive: 'Archive this document?', loadError: 'Unable to load documents.', saveError: 'Unable to save document.' };

  const load = useCallback(async (silent = false) => {
    if (!companyId) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await getBusinessDocuments(companyId);
      const loadedDocuments = result?.data || [];
      setDocuments(loadedDocuments);
      setViewingDocument((current) => current
        ? loadedDocuments.find((document) => String(document._id) === String(current._id)) || null
        : current);
      setCanManage(Boolean(result?.capabilities?.canManage));
      setError('');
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
    setDraft(EMPTY_DOCUMENT);
    setEditorVisible(true);
  };

  const openEdit = (document) => {
    setEditingId(String(document._id));
    setDraft({ title: document.title || '', category: document.category || 'note', content: document.content || '' });
    setEditorVisible(true);
  };

  const save = async () => {
    if (!draft.title.trim() || !draft.content.trim()) {
      setError(isFrench ? 'Le titre et le contenu sont obligatoires.' : 'Title and content are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editingId) await updateBusinessDocument(editingId, draft);
      else await createBusinessDocument(companyId, draft);
      setEditorVisible(false);
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const archive = (document) => Alert.alert(
    copy.archive,
    copy.confirmArchive,
    [
      { text: copy.cancel, style: 'cancel' },
      { text: copy.archive, style: 'destructive', onPress: async () => {
        try {
          await archiveBusinessDocument(document._id);
          await load(true);
        } catch (archiveError) {
          setError(archiveError?.response?.data?.error || archiveError?.message || copy.loadError);
        }
      } },
    ],
  );

  const addAttachment = async () => {
    if (!viewingDocument || attachmentBusy) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'text/plain'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      setAttachmentBusy(true);
      setError('');
      await uploadBusinessDocumentAttachment(viewingDocument._id, result.assets[0]);
      await load(true);
    } catch (pickerError) {
      setError(pickerError?.response?.data?.error || pickerError?.message || copy.saveError);
    } finally {
      setAttachmentBusy(false);
    }
  };

  const downloadAttachment = async (attachment) => {
    try {
      const url = await getBusinessDocumentAttachmentUrl(viewingDocument._id, attachment._id);
      if (!url) throw new Error(copy.loadError);
      await Linking.openURL(url);
    } catch (downloadError) {
      setError(downloadError?.response?.data?.error || downloadError?.message || copy.loadError);
    }
  };

  const removeAttachment = (attachment) => Alert.alert(
    isFrench ? 'Supprimer la pièce jointe' : 'Remove attachment',
    isFrench ? `Supprimer « ${attachment.name} » ?` : `Remove “${attachment.name}”?`,
    [
      { text: copy.cancel, style: 'cancel' },
      { text: isFrench ? 'Supprimer' : 'Remove', style: 'destructive', onPress: async () => {
        try {
          await deleteBusinessDocumentAttachment(viewingDocument._id, attachment._id);
          await load(true);
        } catch (removeError) {
          setError(removeError?.response?.data?.error || removeError?.message || copy.saveError);
        }
      } },
    ],
  );

  const filteredDocuments = categoryFilter === 'all'
    ? documents
    : documents.filter((document) => document.category === categoryFilter);

  const renderDocument = ({ item }) => (
    <View style={styles.documentCard}>
      <TouchableOpacity style={styles.documentMain} onPress={() => setViewingDocument(item)} activeOpacity={0.88}>
        <View style={styles.documentIcon}><FileText size={18} color="#176B55" /></View>
        <View style={styles.documentCopy}>
          <Text style={styles.categoryLabel}>{copy[item.category] || item.category}</Text>
          <Text style={styles.documentTitle} numberOfLines={1}>{item.title}</Text>
          <Text style={styles.preview} numberOfLines={3}>{item.content}</Text>
          <Text style={styles.updated}>{new Date(item.updatedAt).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US')}</Text>
        </View>
      </TouchableOpacity>
      {canManage ? <View style={styles.manageActions}>
        <TouchableOpacity style={styles.editButton} onPress={() => openEdit(item)} accessibilityRole="button" accessibilityLabel={copy.edit}><Pencil size={15} color="#176B55" /></TouchableOpacity>
        <TouchableOpacity style={styles.archiveButton} onPress={() => archive(item)} accessibilityRole="button" accessibilityLabel={copy.archive}><Archive size={16} color="#9A3D45" /></TouchableOpacity>
      </View> : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.header} edges={['top']}>
        <View style={styles.headerCopy}><Text style={styles.title}>{copy.title}</Text><Text style={styles.subtitle}>{copy.subtitle}</Text></View>
        {canManage ? <TouchableOpacity style={styles.addButton} onPress={openNew} accessibilityRole="button" accessibilityLabel={copy.add}><Plus size={18} color="#FFFFFF" /></TouchableOpacity> : null}
      </SafeAreaView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {['all', ...CATEGORIES].map((category) => (
          <TouchableOpacity key={category} style={[styles.filterChip, categoryFilter === category && styles.filterChipActive]} onPress={() => setCategoryFilter(category)}>
            <Text style={[styles.filterText, categoryFilter === category && styles.filterTextActive]}>{copy[category]}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <ActivityIndicator style={styles.loader} color="#176B55" /> : (
        <FlatList
          data={filteredDocuments}
          keyExtractor={(document) => String(document._id)}
          renderItem={renderDocument}
          contentContainerStyle={styles.list}
          refreshing={refreshing}
          onRefresh={() => load(true)}
          ListEmptyComponent={error ? null : <Text style={styles.empty}>{copy.empty}</Text>}
        />
      )}
      <Modal visible={Boolean(viewingDocument)} animationType="slide" transparent onRequestClose={() => setViewingDocument(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.readSheet}>
            <View style={styles.modalHeader}>
              <View style={styles.headerCopy}>
                <Text style={styles.categoryLabel}>{copy[viewingDocument?.category] || viewingDocument?.category}</Text>
                <Text style={styles.modalTitle}>{viewingDocument?.title}</Text>
              </View>
              <TouchableOpacity onPress={() => setViewingDocument(null)} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={20} color="#202823" /></TouchableOpacity>
            </View>
            <ScrollView><Text style={styles.readContent}>{viewingDocument?.content}</Text></ScrollView>
            <View style={styles.attachmentSection}>
              <View style={styles.attachmentHeader}>
                <Text style={styles.fieldLabel}>{isFrench ? 'Pièces jointes' : 'Attachments'}</Text>
                {canManage ? <TouchableOpacity style={styles.attachButton} onPress={addAttachment} disabled={attachmentBusy} accessibilityRole="button" accessibilityLabel={isFrench ? 'Ajouter une pièce jointe' : 'Add attachment'}>
                  {attachmentBusy ? <ActivityIndicator size="small" color="#176B55" /> : <><Paperclip size={14} color="#176B55" /><Text style={styles.attachText}>{isFrench ? 'Ajouter PDF/TXT' : 'Add PDF/TXT'}</Text></>}
                </TouchableOpacity> : null}
              </View>
              {(viewingDocument?.attachments || []).map((attachment) => (
                <View key={String(attachment._id)} style={styles.attachmentRow}>
                  <Text style={styles.attachmentName} numberOfLines={1}>{attachment.name}</Text>
                  <TouchableOpacity style={styles.attachmentIcon} onPress={() => downloadAttachment(attachment)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Télécharger' : 'Download'}><Download size={15} color="#176B55" /></TouchableOpacity>
                  {canManage ? <TouchableOpacity style={styles.attachmentIcon} onPress={() => removeAttachment(attachment)} accessibilityRole="button" accessibilityLabel={isFrench ? 'Supprimer' : 'Remove'}><Trash2 size={15} color="#A83232" /></TouchableOpacity> : null}
                </View>
              ))}
              {!viewingDocument?.attachments?.length ? <Text style={styles.attachmentEmpty}>{isFrench ? 'Aucune pièce jointe' : 'No attachments'}</Text> : null}
            </View>
            {canManage ? <TouchableOpacity style={styles.saveButton} onPress={() => { const current = viewingDocument; setViewingDocument(null); openEdit(current); }}><Text style={styles.saveText}>{copy.edit}</Text></TouchableOpacity> : null}
          </View>
        </View>
      </Modal>
      <Modal visible={editorVisible} animationType="slide" onRequestClose={() => setEditorVisible(false)}>
        <SafeAreaProvider>
        <SafeAreaView style={styles.root} edges={['bottom']}>
          <SafeAreaView style={styles.modalHeader} edges={['top']}><Text style={styles.modalTitle}>{editingId ? copy.edit : copy.add}</Text><TouchableOpacity onPress={() => setEditorVisible(false)} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={20} color="#202823" /></TouchableOpacity></SafeAreaView>
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            <Field label={copy.titleField} value={draft.title} onChangeText={(title) => setDraft((current) => ({ ...current, title }))} />
            <Text style={styles.fieldLabel}>{isFrench ? 'Catégorie' : 'Category'}</Text>
            <View style={styles.categoryOptions}>
              {CATEGORIES.map((category) => (
                <TouchableOpacity key={category} style={[styles.filterChip, draft.category === category && styles.filterChipActive]} onPress={() => setDraft((current) => ({ ...current, category }))}>
                  <Text style={[styles.filterText, draft.category === category && styles.filterTextActive]}>{copy[category]}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Field label={copy.content} value={draft.content} onChangeText={(content) => setDraft((current) => ({ ...current, content }))} multiline maxLength={20000} />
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
    documentCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, padding: 14, borderRadius: 11, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    documentMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, flex: 1 },
    documentIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#E8F2ED' },
    documentCopy: { flex: 1 },
    manageActions: { gap: 7 },
    editButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#E8F2ED' },
    categoryLabel: { color: '#176B55', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
    documentTitle: { color: '#202823', fontSize: 15, fontWeight: '800', marginTop: 4 },
    preview: { color: '#56635A', fontSize: 12, lineHeight: 17, marginTop: 6 },
    updated: { color: '#879188', fontSize: 10, marginTop: 7 },
    archiveButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#FBEDEE' },
    empty: { color: '#68756B', textAlign: 'center', marginTop: 44, fontSize: 14 },
    error: { color: '#A83232', marginHorizontal: 14, marginBottom: 8, fontSize: 12 },
    loader: { marginTop: 40 },
    modalHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    modalTitle: { color: '#202823', fontSize: 18, fontWeight: '800' },
    modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.42)' },
    readSheet: { maxHeight: '90%', paddingBottom: 18, borderTopLeftRadius: 18, borderTopRightRadius: 18, backgroundColor: '#FFFFFF' },
    readContent: { color: '#39443C', fontSize: 14, lineHeight: 22, padding: 18 },
    attachmentSection: { paddingHorizontal: 18, paddingTop: 10 },
    attachmentHeader: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    attachButton: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, borderRadius: 8, backgroundColor: '#E8F2ED' },
    attachText: { color: '#176B55', fontSize: 11, fontWeight: '700' },
    attachmentRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7, borderTopWidth: 1, borderTopColor: '#E8ECE8' },
    attachmentName: { flex: 1, color: '#39443C', fontSize: 12 },
    attachmentIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 7, backgroundColor: '#F3F6F3' },
    attachmentEmpty: { color: '#858E86', fontSize: 11, paddingVertical: 8 },
    form: { padding: 18, gap: 12 },
    field: { gap: 6 },
    fieldLabel: { color: '#455248', fontSize: 12, fontWeight: '700' },
    input: { minHeight: 44, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D6E0D7', backgroundColor: '#FFFFFF', color: '#202823', fontSize: 14 },
    multiline: { minHeight: 240, paddingTop: 12, textAlignVertical: 'top' },
    categoryOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    saveButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 9, backgroundColor: '#176B55' },
    saveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    disabled: { opacity: 0.6 },
  });
}
