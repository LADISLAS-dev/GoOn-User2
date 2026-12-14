import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Check, ChevronDown, Gift, Plus, Save, Trash2 } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { archiveCompanyRewardOffer, confirmCompanyRewardRedemption, createCompanyRewardOffer, getCompanyLoyaltySummary, getCompanyRewardOffers, updateCompanyRewardOffer } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';

export default function ProLoyaltyScreen({ companyId, isRestaurantCompany = false, isRetailCompany = false, isBeautyCompany = false }) {
  const { activeLanguage } = useLanguage();
  const { colors } = useTheme();
  const isFrench = activeLanguage === 'fr';
  const [summary, setSummary] = useState({ memberCount: 0, pointsOutstanding: 0, recentTransactions: [] });
  const [offers, setOffers] = useState([]);
  const [draft, setDraft] = useState(null);
  const [redemptionCode, setRedemptionCode] = useState('');
  const [working, setWorking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [guideOpen, setGuideOpen] = useState(true);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const copy = isFrench
    ? { title: 'Fidélité', subtitle: 'Récompenses, points commerçant et GoOn Points.', members: 'Membres', outstanding: 'Points fidélité disponibles', goOnEarned: 'Points GoOn attribués', goOnEarners: 'Clients bénéficiaires', goOnRecent: 'Derniers gains GoOn', recent: 'Derniers gains fidélité', empty: 'Aucun point crédité pour le moment.', offers: 'Récompenses', add: 'Nouvelle récompense', titleField: 'Nom', description: 'Description', points: 'Coût en points', quantity: 'Quantité (facultatif)', conditions: 'Conditions', status: 'Statut', draft: 'Brouillon', active: 'Publiée', save: 'Enregistrer', cancel: 'Annuler', edit: 'Modifier', archive: 'Archiver', confirmCode: 'Code de réservation client', confirm: 'Valider le code', emptyOffers: 'Aucune récompense. Crée une offre pour tes clients.', codeNeeded: 'Saisis le code donné par le client.', archived: 'Récompense archivée.', saved: 'Récompense enregistrée.', confirmed: 'Récompense validée.', confirmArchive: 'Archiver cette récompense ?', loadError: 'Impossible de charger le programme fidélité.' }
    : { title: 'Loyalty', subtitle: 'Rewards, merchant loyalty points and GoOn Points.', members: 'Members', outstanding: 'Available loyalty points', goOnEarned: 'GoOn points awarded', goOnEarners: 'Benefiting customers', goOnRecent: 'Recent GoOn earnings', recent: 'Recent loyalty earnings', empty: 'No points credited yet.', offers: 'Rewards', add: 'New reward', titleField: 'Name', description: 'Description', points: 'Points cost', quantity: 'Quantity (optional)', conditions: 'Conditions', status: 'Status', draft: 'Draft', active: 'Published', save: 'Save', cancel: 'Cancel', edit: 'Edit', archive: 'Archive', confirmCode: 'Customer reservation code', confirm: 'Validate code', emptyOffers: 'No rewards yet. Create an offer for your customers.', codeNeeded: 'Enter the code provided by the customer.', archived: 'Reward archived.', saved: 'Reward saved.', confirmed: 'Reward validated.', confirmArchive: 'Archive this reward?', loadError: 'Unable to load the loyalty program.' };
  const example = isRestaurantCompany
    ? (isFrench ? 'Par exemple, propose une boisson ou un dessert à retirer dans ton établissement.' : 'For example, offer a drink or dessert to collect at your restaurant.')
    : isRetailCompany
      ? (isFrench ? 'Par exemple, propose un accessoire ou un produit à retirer dans ta boutique.' : 'For example, offer an accessory or product to collect at your shop.')
      : isBeautyCompany
        ? (isFrench ? 'Par exemple, propose un soin complémentaire ou un produit à récupérer dans ton établissement.' : 'For example, offer a complimentary treatment or product at your business.')
        : (isFrench ? 'Par exemple, propose un produit ou un avantage à remettre au client dans ton établissement.' : 'For example, offer a product or benefit to give the customer at your business.');
  const guide = isFrench ? {
    title: 'Comment fonctionnent les récompenses ?',
    steps: [
      { title: '1. Crée une récompense', body: 'Appuie sur Nouvelle récompense, renseigne son nom, son coût en GoOn Points et ses conditions. Tu peux aussi limiter la quantité. Choisis Publiée et enregistre pour la rendre disponible aux clients.' },
      { title: 'Une idée pour ton activité', body: example },
      { title: '2. Le client réserve', body: 'Un client disposant d’assez de GoOn Points peut réserver ton offre depuis GoOn Rewards. Ses points sont déduits et un code lui est affiché.' },
      { title: '3. Valide son code', body: 'Le client te présente son code. Saisis-le dans Code de réservation client puis appuie sur Valider le code. Remets la récompense après confirmation. Le code est utilisable une seule fois et expire au bout de 30 minutes.' },
      { title: '4. Suis et gère tes offres', body: 'Consulte tes récompenses et les statistiques ci-dessous. Tu peux modifier ou archiver une offre sans réservation en cours. Si une réservation expire sans validation, les points sont rendus au client lors de l’actualisation de Rewards.' },
      { title: 'Deux types de points', body: 'Les GoOn Points sont communs aux commerces participants et servent aux récompenses publiées ici. Ils sont distincts des points fidélité de ton commerce. La règle de gain des GoOn Points est gérée par le Super Admin et peut être désactivée.' },
      { title: 'Quand les points sont-ils gagnés ?', body: 'Si la règle est activée, les GoOn Points sont attribués après paiement des commandes éligibles de restaurant ou boutique et des rendez-vous payés en ligne dans GoOn. Pour un rendez-vous, le paiement est capturé à son acceptation. Les paiements hors ligne ne sont pas pris en charge.' },
    ],
  } : {
    title: 'How do rewards work?',
    steps: [
      { title: '1. Create a reward', body: 'Tap New reward and enter its name, GoOn Points cost and conditions. You can also limit the quantity. Choose Published and save to make it available to customers.' },
      { title: 'An idea for your business', body: example },
      { title: '2. The customer reserves it', body: 'A customer with enough GoOn Points can reserve your offer in GoOn Rewards. Their points are deducted and a code is shown.' },
      { title: '3. Validate their code', body: 'The customer shows you their code. Enter it under Customer reservation code and tap Validate code. Give them the reward after confirmation. The code can be used once and expires after 30 minutes.' },
      { title: '4. Manage your offers', body: 'View your rewards and statistics below. You can edit or archive an offer without an active reservation. If a reservation expires without validation, the points are returned to the customer when Rewards refreshes.' },
      { title: 'Two types of points', body: 'GoOn Points can be used across participating businesses for rewards published here. They are separate from your business’s loyalty points. The GoOn Points earning rule is managed by the Super Admin and may be disabled.' },
      { title: 'When are points earned?', body: 'When the rule is enabled, GoOn Points are awarded after payment for eligible restaurant or retail orders and appointments paid online in GoOn. Appointment payments are captured when accepted. Offline payments are not supported.' },
    ],
  };

  const load = useCallback(async () => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [nextSummary, nextOffers] = await Promise.all([getCompanyLoyaltySummary(companyId), getCompanyRewardOffers(companyId)]);
      setSummary(nextSummary);
      setOffers(nextOffers);
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [companyId, copy.loadError]);

  const startNewOffer = () => setDraft({ _id: '', title: '', description: '', pointsCost: '100', quantityLimit: '', conditions: '', status: 'draft' });

  const saveOffer = async () => {
    if (!draft || working) return;
    setWorking(true);
    setError('');
    try {
      const payload = { ...draft, pointsCost: Number(draft.pointsCost), quantityLimit: draft.quantityLimit === '' ? null : Number(draft.quantityLimit) };
      if (draft._id) await updateCompanyRewardOffer(companyId, draft._id, payload);
      else await createCompanyRewardOffer(companyId, payload);
      setDraft(null);
      await load();
      Alert.alert(copy.title, copy.saved);
    } catch (saveError) { setError(saveError?.response?.data?.error || saveError?.message || copy.loadError); }
    finally { setWorking(false); }
  };

  const archiveOffer = (offer) => Alert.alert(copy.archive, copy.confirmArchive, [
    { text: copy.cancel, style: 'cancel' },
    { text: copy.archive, style: 'destructive', onPress: async () => {
      setWorking(true);
      try { await archiveCompanyRewardOffer(companyId, offer._id); await load(); Alert.alert(copy.title, copy.archived); }
      catch (archiveError) { setError(archiveError?.response?.data?.error || archiveError?.message || copy.loadError); }
      finally { setWorking(false); }
    } },
  ]);

  const confirmOfferRedemption = async () => {
    if (working || redemptionCode.trim().length < 20) { setError(copy.codeNeeded); return; }
    setWorking(true);
    setError('');
    try { await confirmCompanyRewardRedemption(companyId, redemptionCode); setRedemptionCode(''); await load(); Alert.alert(copy.title, copy.confirmed); }
    catch (confirmError) { setError(confirmError?.response?.data?.error || confirmError?.message || copy.loadError); }
    finally { setWorking(false); }
  };

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.header} edges={['top']}><Text style={styles.title}>{copy.title}</Text><Text style={styles.subtitle}>{copy.subtitle}</Text></SafeAreaView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <ActivityIndicator style={styles.loader} color="#176B55" /> : (
        <FlatList
          data={summary.recentTransactions || []}
          keyExtractor={(item) => String(item._id)}
          contentContainerStyle={styles.list}
          ListHeaderComponent={(
            <>
              <View style={styles.guide}>
                <Pressable onPress={() => setGuideOpen((open) => !open)} accessibilityRole="button" accessibilityState={{ expanded: guideOpen }} style={styles.guideToggle}>
                  <View style={styles.guideHeading}><Gift size={18} color={colors.tintText} /><Text style={styles.guideTitle}>{guide.title}</Text></View>
                  <ChevronDown size={20} color={colors.muted} style={guideOpen ? styles.guideChevronOpen : undefined} />
                </Pressable>
                {guideOpen ? <View style={styles.guideContent}>{guide.steps.map((step) => <View key={step.title} style={styles.guideStep}><Text style={styles.guideStepTitle}>{step.title}</Text><Text style={styles.guideStepBody}>{step.body}</Text></View>)}</View> : null}
              </View>
              <View style={styles.metrics}>
                <View style={styles.metricCard}><Text style={styles.metricValue}>{summary.memberCount || 0}</Text><Text style={styles.metricLabel}>{copy.members}</Text></View>
                <View style={styles.metricCard}><Text style={styles.metricValue}>{summary.pointsOutstanding || 0}</Text><Text style={styles.metricLabel}>{copy.outstanding}</Text></View>
                <View style={styles.metricCard}><Text style={styles.metricValue}>{summary.goOnRewards?.earnedPoints || 0}</Text><Text style={styles.metricLabel}>{copy.goOnEarned}</Text></View>
                <View style={styles.metricCard}><Text style={styles.metricValue}>{summary.goOnRewards?.earnerCount || 0}</Text><Text style={styles.metricLabel}>{copy.goOnEarners}</Text></View>
              </View>
              <View style={styles.sectionHeading}><Text style={styles.sectionTitle}>{copy.offers}</Text><Pressable accessibilityRole="button" onPress={startNewOffer} style={styles.quietAction}><Plus size={16} color={colors.tintText} /><Text style={styles.actionText}>{copy.add}</Text></Pressable></View>
              {draft ? <View style={styles.form}>
                <TextInput style={styles.input} placeholder={copy.titleField} value={draft.title} maxLength={120} onChangeText={(title) => setDraft({ ...draft, title })} />
                <TextInput style={[styles.input, styles.descriptionInput]} placeholder={copy.description} value={draft.description} maxLength={1000} multiline onChangeText={(description) => setDraft({ ...draft, description })} />
                <View style={styles.formRow}><TextInput style={[styles.input, styles.numericInput]} placeholder={copy.points} keyboardType="number-pad" value={String(draft.pointsCost)} onChangeText={(pointsCost) => setDraft({ ...draft, pointsCost })} /><TextInput style={[styles.input, styles.numericInput]} placeholder={copy.quantity} keyboardType="number-pad" value={String(draft.quantityLimit)} onChangeText={(quantityLimit) => setDraft({ ...draft, quantityLimit })} /></View>
                <TextInput style={styles.input} placeholder={copy.conditions} value={draft.conditions} maxLength={500} onChangeText={(conditions) => setDraft({ ...draft, conditions })} />
                <View style={styles.formRow}><Pressable onPress={() => setDraft({ ...draft, status: 'draft' })} style={[styles.statusChoice, draft.status === 'draft' && styles.statusSelected]}><Text style={[styles.statusChoiceText, draft.status === 'draft' && styles.statusSelectedText]}>{copy.draft}</Text></Pressable><Pressable onPress={() => setDraft({ ...draft, status: 'active' })} style={[styles.statusChoice, draft.status === 'active' && styles.statusSelected]}><Text style={[styles.statusChoiceText, draft.status === 'active' && styles.statusSelectedText]}>{copy.active}</Text></Pressable></View>
                <View style={styles.formActions}><Pressable disabled={working} onPress={() => setDraft(null)} style={styles.secondaryButton}><Text style={styles.secondaryText}>{copy.cancel}</Text></Pressable><Pressable disabled={working || draft.title.trim().length < 2 || Number(draft.pointsCost) < 1} onPress={saveOffer} style={[styles.primaryButton, (working || draft.title.trim().length < 2 || Number(draft.pointsCost) < 1) && styles.disabled]}><Save size={16} color="#FFFFFF" /><Text style={styles.primaryText}>{copy.save}</Text></Pressable></View>
              </View> : null}
              {!draft && !offers.length ? <Text style={styles.empty}>{copy.emptyOffers}</Text> : null}
              {offers.map((offer) => <View key={String(offer._id)} style={styles.offer}>
                <View style={styles.offerCopy}><Text style={styles.memberName}>{offer.title}</Text><Text style={styles.transactionDate}>{offer.pointsCost} pts · {offer.status === 'active' ? copy.active : copy.draft}{offer.quantityLimit != null ? ` · ${Math.max(0, offer.quantityLimit - offer.redeemedQuantity - offer.reservedQuantity)} / ${offer.quantityLimit}` : ''}</Text>{offer.description ? <Text style={styles.offerDescription}>{offer.description}</Text> : null}</View>
                <Pressable disabled={working || offer.reservedQuantity > 0} onPress={() => setDraft({ _id: String(offer._id), title: offer.title, description: offer.description || '', pointsCost: String(offer.pointsCost), quantityLimit: offer.quantityLimit == null ? '' : String(offer.quantityLimit), conditions: offer.conditions || '', status: offer.status })} accessibilityRole="button" accessibilityLabel={copy.edit}><Text style={styles.actionText}>{copy.edit}</Text></Pressable>
                <Pressable disabled={working || offer.reservedQuantity > 0} onPress={() => archiveOffer(offer)} accessibilityRole="button" accessibilityLabel={copy.archive}><Trash2 size={17} color={GOON_DESIGN_TOKENS.color.danger} /></Pressable>
              </View>)}
              <View style={styles.confirmBox}><Text style={styles.sectionTitle}>{copy.confirmCode}</Text><View style={styles.formRow}><TextInput style={[styles.input, styles.codeInput]} value={redemptionCode} onChangeText={setRedemptionCode} autoCapitalize="none" autoCorrect={false} placeholder={copy.confirmCode} /><Pressable disabled={working || redemptionCode.trim().length < 20} onPress={confirmOfferRedemption} style={[styles.primaryButton, (working || redemptionCode.trim().length < 20) && styles.disabled]}><Check size={16} color="#FFFFFF" /><Text style={styles.primaryText}>{copy.confirm}</Text></Pressable></View></View>
              <Text style={styles.sectionTitle}>{copy.recent}</Text>
            </>
          )}
          renderItem={({ item }) => (
            <View style={styles.transaction}>
              <View style={styles.icon}><Gift size={16} color="#176B55" /></View>
              <View style={styles.transactionCopy}>
                <Text style={styles.memberName}>{item.userId?.name || item.userId?.email || 'GoOn user'}</Text>
                <Text style={styles.transactionDate}>{new Date(item.createdAt).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US')} · {item.currency}</Text>
              </View>
              <Text style={styles.points}>+{item.points}</Text>
            </View>
          )}
          ListEmptyComponent={<Text style={styles.empty}>{copy.empty}</Text>}
        />
      )}
      {(summary.goOnRewards?.recentTransactions || []).length > 0 ? <>
        <Text style={styles.sectionTitle}>{copy.goOnRecent}</Text>
        {summary.goOnRewards.recentTransactions.map((item) => <View key={String(item._id)} style={styles.transaction}>
          <View style={styles.icon}><Gift size={16} color={colors.pink} /></View>
          <View style={styles.transactionCopy}><Text style={styles.memberName}>{item.user?.name || item.user?.email || 'GoOn user'}{item.order?.orderNumber ? ` · ${item.order.orderNumber}` : item.appointment ? ` · ${isFrench ? 'Rendez-vous' : 'Appointment'}` : ''}</Text><Text style={styles.transactionDate}>{new Date(item.createdAt).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US')}</Text></View>
          <Text style={styles.points}>+{item.points}</Text>
        </View>)}
      </> : null}
    </SafeAreaView>
  );
}

function createStyles(colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    header: { padding: 18, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
    title: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.section, fontWeight: '800' },
    subtitle: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, lineHeight: 18, marginTop: 4 },
    list: { padding: GOON_DESIGN_TOKENS.spacing.md, gap: GOON_DESIGN_TOKENS.spacing.sm, flexGrow: 1 },
    guide: { borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface },
    guideToggle: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 14 },
    guideHeading: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
    guideTitle: { flex: 1, color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    guideChevronOpen: { transform: [{ rotate: '180deg' }] },
    guideContent: { paddingHorizontal: 14, paddingBottom: 14, gap: 14 },
    guideStep: { gap: 4 },
    guideStepTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '700' },
    guideStepBody: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.body, lineHeight: 21 },
    metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: GOON_DESIGN_TOKENS.spacing.sm, marginBottom: 8 },
    metricCard: { flexBasis: '48%', flexGrow: 1, minHeight: 88, justifyContent: 'center', padding: 14, borderRadius: GOON_DESIGN_TOKENS.radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    metricValue: { color: colors.pink, fontSize: 23, fontWeight: '900' },
    metricLabel: { color: colors.muted, fontSize: 11, marginTop: 4 },
    sectionTitle: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.subtitle, fontWeight: '800', marginTop: 8, marginBottom: 4 },
    sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    quietAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 },
    actionText: { color: colors.tintText, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    offer: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: GOON_DESIGN_TOKENS.radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    offerCopy: { flex: 1, gap: 4 },
    offerDescription: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, lineHeight: 17 },
    form: { padding: 12, gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface },
    input: { minHeight: 44, flex: 1, minWidth: 0, borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.control, paddingHorizontal: 11, paddingVertical: 9, color: colors.text, backgroundColor: colors.surface, fontSize: GOON_DESIGN_TOKENS.type.body },
    descriptionInput: { minHeight: 72, textAlignVertical: 'top' },
    numericInput: { minWidth: 100 },
    formRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    statusChoice: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.control },
    statusSelected: { backgroundColor: colors.tint, borderColor: colors.pink },
    statusChoiceText: { color: colors.muted, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '600' },
    statusSelectedText: { color: colors.tintText },
    formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
    secondaryButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.control },
    secondaryText: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    primaryButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.pink },
    primaryText: { color: '#FFFFFF', fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '700' },
    disabled: { opacity: 0.45 },
    confirmBox: { padding: 12, gap: 9, borderWidth: 1, borderColor: colors.border, borderRadius: GOON_DESIGN_TOKENS.radius.card, backgroundColor: colors.surface },
    codeInput: { flex: 1 },
    transaction: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: 1, borderColor: colors.border },
    icon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: GOON_DESIGN_TOKENS.radius.control, backgroundColor: colors.tint },
    transactionCopy: { flex: 1 },
    memberName: { color: colors.text, fontSize: GOON_DESIGN_TOKENS.type.caption, fontWeight: '800' },
    transactionDate: { color: colors.muted, fontSize: 10, marginTop: 3 },
    points: { color: colors.green, fontSize: GOON_DESIGN_TOKENS.type.body, fontWeight: '900' },
    empty: { color: colors.muted, marginVertical: 10, fontSize: GOON_DESIGN_TOKENS.type.caption },
    error: { color: GOON_DESIGN_TOKENS.color.danger, margin: 14, fontSize: GOON_DESIGN_TOKENS.type.caption },
    loader: { marginTop: 40 },
  });
}
