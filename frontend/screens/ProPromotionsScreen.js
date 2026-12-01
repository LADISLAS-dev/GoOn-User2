import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Archive, CalendarDays, ChevronDown, Plus, Tag, X } from 'lucide-react-native';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import CurrencyPickerModal from '../components/CurrencyPickerModal';
import { useLanguage } from '../context/LanguageContext';
import { archivePromotionCoupon, createPromotionCoupon, getProducts, getPromotionCoupons } from '../services/api';
import { currencyScale } from '../utils/currency';

const EMPTY_COUPON = { code: '', title: '', currency: 'USD', discountPercent: '10', minSubtotal: '', maxDiscount: '', maxRedemptions: '', startsAt: '', expiresAt: '', applicableProductIds: [] };

export default function ProPromotionsScreen({ companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [coupons, setCoupons] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editorVisible, setEditorVisible] = useState(false);
  const [currencyPickerVisible, setCurrencyPickerVisible] = useState(false);
  const [form, setForm] = useState(EMPTY_COUPON);
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [datePickerMode, setDatePickerMode] = useState('starts');
  const [productOptions, setProductOptions] = useState([]);
  const styles = useMemo(() => createStyles(), []);

  const copy = isFrench
    ? { title: 'Promotions', subtitle: 'Créez des codes appliqués au panier et vérifiés au paiement.', add: 'Nouveau coupon', empty: 'Aucun coupon.', code: 'Code', name: 'Nom de la promotion', currency: 'Devise', percent: 'Remise (%)', minimum: 'Minimum d’achat', cap: 'Plafond de remise (facultatif)', limit: 'Nombre d’utilisations (facultatif)', starts: 'Début (AAAA-MM-JJ, facultatif)', expires: 'Fin (AAAA-MM-JJ, facultatif)', save: 'Créer le coupon', cancel: 'Annuler', archive: 'Archiver', confirmArchive: 'Archiver ce coupon ?', uses: 'utilisations', reserved: 'en attente', active: 'Actif', archived: 'Archivé', loadError: 'Impossible de charger les coupons.', saveError: 'Impossible de créer le coupon.', currencyHint: 'Les montants minimum et plafond utilisent cette devise.' }
    : { title: 'Promotions', subtitle: 'Create cart codes verified again during checkout.', add: 'New coupon', empty: 'No coupons yet.', code: 'Code', name: 'Promotion name', currency: 'Currency', percent: 'Discount (%)', minimum: 'Minimum spend', cap: 'Discount cap (optional)', limit: 'Redemption limit (optional)', starts: 'Starts (YYYY-MM-DD, optional)', expires: 'Expires (YYYY-MM-DD, optional)', save: 'Create coupon', cancel: 'Cancel', archive: 'Archive', confirmArchive: 'Archive this coupon?', uses: 'uses', reserved: 'pending', active: 'Active', archived: 'Archived', loadError: 'Unable to load coupons.', saveError: 'Unable to create coupon.', currencyHint: 'Minimum and cap amounts use this currency.' };

  const load = useCallback(async (silent = false) => {
    if (!companyId) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [result, productResult] = await Promise.all([
        getPromotionCoupons(companyId, { limit: 50 }),
        getProducts(companyId, { limit: 200 }).catch(() => null),
      ]);
      setCoupons(result?.data || []);
      setProductOptions(productResult?.data || productResult?.items || []);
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

  const createCoupon = async () => {
    const scale = currencyScale(form.currency.toUpperCase());
    const toMinor = (value) => value.trim() ? Math.round(Number(value.replace(',', '.')) * scale) : null;
    const code = form.code.trim().toUpperCase() || form.title.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
    const title = form.title.trim();
    const currency = form.currency.trim().toUpperCase();
    const percent = Number(form.discountPercent);

    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {
      setError(isFrench ? 'Le code doit contenir 3 à 32 lettres, chiffres, tirets ou underscores.' : 'Code must contain 3–32 letters, numbers, hyphens or underscores.');
      return;
    }
    if (!title) {
      setError(isFrench ? 'Le nom de la promotion est obligatoire.' : 'Promotion name is required.');
      return;
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      setError(isFrench ? 'La devise doit être un code à 3 lettres.' : 'Currency must be a 3-letter code.');
      return;
    }
    if (!Number.isInteger(percent) || percent < 1 || percent > 90) {
      setError(isFrench ? 'La remise doit être comprise entre 1 et 90 %.' : 'Discount must be between 1 and 90%.');
      return;
    }

    const minimumValue = form.minSubtotal.trim().replace(',', '.');
    const capValue = form.maxDiscount.trim().replace(',', '.');
    const minimumNumber = minimumValue ? Number(minimumValue) : 0;
    const capNumber = capValue ? Number(capValue) : null;
    const minimum = minimumValue ? Math.round(minimumNumber * scale) : 0;
    const cap = capValue ? Math.round(capNumber * scale) : null;
    const redemptions = form.maxRedemptions.trim() ? Number(form.maxRedemptions) : null;
    if (
      (minimumValue && (!Number.isFinite(minimumNumber) || minimumNumber < 0 || !Number.isSafeInteger(minimum)))
      || (capValue && (!Number.isFinite(capNumber) || capNumber <= 0 || !Number.isSafeInteger(cap)))
    ) {
      setError(isFrench ? 'Les montants ne sont pas valides. Utilisez uniquement des chiffres.' : 'Amounts are invalid. Use numbers only.');
      return;
    }
    if (redemptions !== null && (!Number.isSafeInteger(redemptions) || redemptions < 1)) {
      setError(isFrench ? 'La limite d’utilisations doit être un entier positif.' : 'Redemption limit must be a positive integer.');
      return;
    }
    if (form.startsAt && form.expiresAt && form.expiresAt < form.startsAt) {
      setError(isFrench ? 'La date de fin doit être postérieure à la date de début.' : 'End date must be after start date.');
      return;
    }

    setSaving(true);
    setError('');
    const buildPayload = (couponCode) => ({
      code: couponCode,
      title,
      currency,
      discountPercent: percent,
      minSubtotalMinor: minimum || 0,
      maxDiscountMinor: cap,
      maxRedemptions: redemptions,
      startsAt: form.startsAt || null,
      expiresAt: form.expiresAt || null,
      applicableProductIds: form.applicableProductIds,
    });
    try {
      try {
        await createPromotionCoupon(companyId, buildPayload(code));
      } catch (saveError) {
        if (saveError?.response?.status !== 409) throw saveError;
        const suffix = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 4).toUpperCase();
        const uniqueCode = `${code.slice(0, 27)}_${suffix}`;
        await createPromotionCoupon(companyId, buildPayload(uniqueCode));
        setForm((current) => ({ ...current, code: uniqueCode }));
      }
      setEditorVisible(false);
      setForm(EMPTY_COUPON);
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };

  const archive = (coupon) => Alert.alert(
    copy.archive,
    copy.confirmArchive,
    [
      { text: copy.cancel, style: 'cancel' },
      { text: copy.archive, style: 'destructive', onPress: async () => {
        try {
          await archivePromotionCoupon(coupon._id);
          await load(true);
        } catch (archiveError) {
          setError(archiveError?.response?.data?.error || archiveError?.message || copy.loadError);
        }
      } },
    ],
  );

  const renderCoupon = ({ item }) => {
    const startsAt = item.startsAt ? new Date(item.startsAt) : null;
    const expiresAt = item.expiresAt ? new Date(item.expiresAt) : null;
    const locale = isFrench ? 'fr-FR' : 'en-US';
    return (
      <View style={styles.couponCard}>
        <View style={styles.couponTopRow}>
          <View style={styles.couponIcon}><Tag size={18} color="#176B55" /></View>
          <View style={styles.couponCopy}>
            <Text style={styles.couponCode} numberOfLines={1}>{item.code}</Text>
            <Text style={styles.couponTitle} numberOfLines={2}>{item.title}</Text>
          </View>
          <View style={styles.couponDiscountBadge}>
            <Text style={styles.couponDiscountValue}>−{item.discountPercent}%</Text>
            <Text style={styles.couponDiscountCurrency}>{item.currency}</Text>
          </View>
        </View>

        <View style={styles.couponDivider}>
          <View style={styles.couponCutoutLeft} />
          <View style={styles.couponCutoutRight} />
        </View>

        <View style={styles.couponDetails}>
          {item.minSubtotalMinor ? (
            <View style={styles.couponDetailChip}><Text style={styles.couponDetailLabel}>{isFrench ? 'Minimum' : 'Minimum'}</Text><Text style={styles.couponDetailValue}>{(item.minSubtotalMinor / currencyScale(item.currency)).toFixed(2)} {item.currency}</Text></View>
          ) : null}
          {item.maxDiscountMinor ? (
            <View style={styles.couponDetailChip}><Text style={styles.couponDetailLabel}>{isFrench ? 'Plafond' : 'Cap'}</Text><Text style={styles.couponDetailValue}>{(item.maxDiscountMinor / currencyScale(item.currency)).toFixed(2)} {item.currency}</Text></View>
          ) : null}
          <View style={styles.couponDetailChip}><Text style={styles.couponDetailLabel}>{isFrench ? 'Utilisations' : 'Uses'}</Text><Text style={styles.couponDetailValue}>{item.redemptionCount || 0}{item.maxRedemptions ? ` / ${item.maxRedemptions}` : ''}</Text></View>
        </View>

        {typeof item.viewCount === 'number' ? <Text style={styles.promotionViews}>{item.viewCount} {isFrench ? 'visiteurs uniques connectés' : 'unique signed-in visitors'}</Text> : null}

        <View style={styles.couponFooter}>
          <View style={styles.couponStatusWrap}>
            <View style={[styles.couponStatus, item.status === 'active' ? styles.couponStatusActive : styles.couponStatusArchived]}>
              <Text style={[styles.couponStatusText, item.status === 'active' ? styles.couponStatusTextActive : styles.couponStatusTextArchived]}>{copy[item.status] || item.status}</Text>
            </View>
            {expiresAt ? <Text style={styles.couponDateText}>{isFrench ? 'Expire le' : 'Expires'} {expiresAt.toLocaleDateString(locale)}</Text> : startsAt ? <Text style={styles.couponDateText}>{isFrench ? 'À partir du' : 'Starts'} {startsAt.toLocaleDateString(locale)}</Text> : null}
          </View>
          {canManage && item.status === 'active' ? <TouchableOpacity style={styles.archiveButton} onPress={() => archive(item)} accessibilityRole="button" accessibilityLabel={copy.archive}><Archive size={16} color="#A83232" /></TouchableOpacity> : null}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <SafeAreaView style={styles.header} edges={['top']}>
        <View style={styles.headerCopy}><Text style={styles.title}>{copy.title}</Text><Text style={styles.subtitle}>{copy.subtitle}</Text></View>
        {canManage ? <TouchableOpacity style={styles.addButton} onPress={() => setEditorVisible(true)} accessibilityRole="button" accessibilityLabel={copy.add}><Plus size={18} color="#FFFFFF" /></TouchableOpacity> : null}
      </SafeAreaView>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <ActivityIndicator style={styles.loader} color="#176B55" /> : <FlatList
        data={coupons}
        keyExtractor={(item) => String(item._id)}
        renderItem={renderCoupon}
        contentContainerStyle={styles.list}
        refreshing={refreshing}
        onRefresh={() => load(true)}
        ListEmptyComponent={<Text style={styles.empty}>{copy.empty}</Text>}
      />}
      <Modal visible={editorVisible} animationType="slide" onRequestClose={() => setEditorVisible(false)}>
        <SafeAreaProvider>
        <SafeAreaView style={styles.root} edges={['bottom']}>
          <SafeAreaView style={styles.modalHeader} edges={['top']}><Text style={styles.modalTitle}>{copy.add}</Text><TouchableOpacity onPress={() => setEditorVisible(false)} accessibilityRole="button" accessibilityLabel={copy.cancel}><X size={20} color="#202823" /></TouchableOpacity></SafeAreaView>
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            {error ? <Text style={styles.modalError}>{error}</Text> : null}
            <Field label={copy.code} value={form.code} onChangeText={(code) => setForm((current) => ({ ...current, code: code.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32) }))} autoCapitalize="characters" maxLength={32} />
            <Field
              label={copy.name}
              value={form.title}
              onChangeText={(title) => setForm((current) => {
                const code = String(current.code || '').trim();
                const generatedCode = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
                return { ...current, title, code: code || generatedCode };
              })}
            />
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>{copy.currency}</Text>
              <TouchableOpacity style={styles.currencyButton} onPress={() => setCurrencyPickerVisible(true)} accessibilityRole="button" accessibilityLabel={`${copy.currency}: ${form.currency}`}>
                <Text style={styles.currencyValue}>{form.currency}</Text>
                <ChevronDown size={16} color="#68756B" />
              </TouchableOpacity>
            </View>
            <Text style={styles.hint}>{copy.currencyHint}</Text>
            <Field label={copy.percent} value={form.discountPercent} onChangeText={(discountPercent) => setForm((current) => ({ ...current, discountPercent: discountPercent.replace(/[^0-9]/g, '').slice(0, 2) }))} keyboardType="number-pad" />
            <Field label={copy.minimum} value={form.minSubtotal} onChangeText={(minSubtotal) => setForm((current) => ({ ...current, minSubtotal: minSubtotal.replace(/[^0-9.,]/g, '').replace(',', '.') }))} keyboardType="decimal-pad" />
            <Field label={copy.cap} value={form.maxDiscount} onChangeText={(maxDiscount) => setForm((current) => ({ ...current, maxDiscount: maxDiscount.replace(/[^0-9.,]/g, '').replace(',', '.') }))} keyboardType="decimal-pad" />
            <Field label={copy.limit} value={form.maxRedemptions} onChangeText={(maxRedemptions) => setForm((current) => ({ ...current, maxRedemptions: maxRedemptions.replace(/[^0-9]/g, '').slice(0, 8) }))} keyboardType="number-pad" />
            <TouchableOpacity style={styles.dateField} onPress={() => { setDatePickerMode('starts'); setDatePickerVisible(true); }}>
              <Text style={styles.dateLabel}>{copy.starts}: {form.startsAt ? new Date(form.startsAt).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US') : '-'}</Text>
              <CalendarDays size={16} color="#176B55" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.dateField} onPress={() => { setDatePickerMode('expires'); setDatePickerVisible(true); }}>
              <Text style={styles.dateLabel}>{copy.expires}: {form.expiresAt ? new Date(form.expiresAt).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US') : '-'}</Text>
              <CalendarDays size={16} color="#176B55" />
            </TouchableOpacity>
            <View style={styles.productScope}>
              <Text style={styles.fieldLabel}>{isFrench ? 'Produits concernés' : 'Applicable products'}</Text>
              <Text style={styles.hint}>{isFrench ? 'Aucun produit sélectionné = coupon valable sur tout le panier.' : 'No product selected = valid for the whole cart.'}</Text>
              <View style={styles.productChips}>
                {productOptions.map((product) => {
                  const selected = form.applicableProductIds.includes(String(product._id));
                  return (
                    <TouchableOpacity
                      key={String(product._id)}
                      style={[styles.productChip, selected && styles.productChipSelected]}
                      onPress={() => setForm((current) => ({
                        ...current,
                        applicableProductIds: selected
                          ? current.applicableProductIds.filter((id) => id !== String(product._id))
                          : [...current.applicableProductIds, String(product._id)],
                      }))}
                    >
                      <Text style={[styles.productChipText, selected && styles.productChipTextSelected]} numberOfLines={1}>{product.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            <TouchableOpacity style={[styles.saveButton, saving && styles.disabled]} onPress={createCoupon} disabled={saving}>{saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveText}>{copy.save}</Text>}</TouchableOpacity>
          </ScrollView>
          <DateTimePickerModal
            isVisible={datePickerVisible}
            mode="date"
            onConfirm={(date) => {
              const formattedDate = date.toISOString().split('T')[0];
              setForm((current) => ({ ...current, [datePickerMode === 'starts' ? 'startsAt' : 'expiresAt']: formattedDate }));
              setDatePickerVisible(false);
            }}
            onCancel={() => setDatePickerVisible(false)}
            locale={isFrench ? 'fr_FR' : 'en_US'}
          />
          <CurrencyPickerModal
            visible={currencyPickerVisible}
            selected={form.currency}
            onSelect={(currency) => setForm((current) => ({ ...current, currency }))}
            onClose={() => setCurrencyPickerVisible(false)}
            locale={isFrench ? 'fr' : 'en'}
            title={isFrench ? 'Choisir une devise' : 'Choose currency'}
            searchPlaceholder={isFrench ? 'Rechercher une devise' : 'Search currency'}
          />
        </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </SafeAreaView>
  );
}

function Field({ label, ...props }) {
  return <View style={styles.field}><Text style={styles.fieldLabel}>{label}</Text><TextInput {...props} style={styles.input} placeholder={label} placeholderTextColor="#8A938B" /></View>;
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
    list: { padding: 14, gap: 9, flexGrow: 1 },
    couponCard: { overflow: 'hidden', flexDirection: 'column', borderRadius: 16, borderWidth: 1, borderColor: '#DFE7E2', backgroundColor: '#FFFFFF', shadowColor: '#1B3026', shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
    couponTopRow: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingBottom: 0 },
    couponIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#E8F2ED' },
    couponCopy: { flex: 1, marginLeft: 12 },
    couponCode: { color: '#176B55', fontSize: 15, fontWeight: '900' },
    couponTitle: { color: '#202823', fontSize: 14, fontWeight: '700', marginTop: 2 },
    couponDiscountBadge: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 32, backgroundColor: '#176B55', borderWidth: 3, borderColor: '#F2F7F4', marginLeft: 12 },
    couponDiscountValue: { color: '#FFFFFF', fontSize: 14, lineHeight: 17, fontWeight: '900' },
    couponDiscountCurrency: { color: 'rgba(255,255,255,0.78)', fontSize: 8, lineHeight: 10, fontWeight: '800', marginTop: 1 },
    couponDivider: { height: 1, backgroundColor: '#E1E9E2', marginVertical: 8 },
    couponCutoutLeft: { position: 'absolute', left: -8, top: 0, width: 16, height: 16, backgroundColor: '#FFFFFF', borderTopLeftRadius: 8, borderBottomRightRadius: 8 },
    couponCutoutRight: { position: 'absolute', right: -8, top: 0, width: 16, height: 16, backgroundColor: '#FFFFFF', borderTopRightRadius: 8, borderBottomLeftRadius: 8 },
    couponDetails: { flexDirection: 'row', justifyContent: 'space-between', padding: 16, paddingTop: 8 },
    couponDetailChip: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
    couponDetailLabel: { color: '#68756B', fontSize: 12, fontWeight: '500', marginRight: 4 },
    couponDetailValue: { color: '#202823', fontSize: 12, fontWeight: '700' },
    promotionViews: { color: '#68636F', fontSize: 12, marginHorizontal: 16, marginBottom: 8 },
    couponFooter: { padding: 16, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    couponStatusWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    couponStatus: { paddingVertical: 4, paddingHorizontal: 8, borderRadius: 16 },
    couponStatusActive: { backgroundColor: '#E8F2ED' },
    couponStatusArchived: { backgroundColor: '#FBEDEE' },
    couponStatusText: { fontSize: 12, fontWeight: '700' },
    couponStatusTextActive: { color: '#176B55' },
    couponStatusTextArchived: { color: '#A83232' },
    couponDateText: { color: '#68756B', fontSize: 12, fontWeight: '500' },
    empty: { color: '#68756B', textAlign: 'center', marginTop: 42, fontSize: 14 },
    error: { color: '#A83232', marginHorizontal: 14, marginBottom: 8, fontSize: 12 },
    loader: { marginTop: 40 },
    modalHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    modalTitle: { color: '#202823', fontSize: 18, fontWeight: '800' },
    form: { padding: 18, gap: 12 },
    field: { gap: 6 },
    fieldLabel: { color: '#455248', fontSize: 12, fontWeight: '700' },
    input: { minHeight: 44, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D6E0D7', backgroundColor: '#FFFFFF', color: '#202823', fontSize: 14 },
    currencyButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D6E0D7', backgroundColor: '#FFFFFF' },
    currencyValue: { color: '#202823', fontSize: 14, fontWeight: '700' },
    hint: { color: '#68756B', fontSize: 11, marginTop: -7 },
    saveButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 8, borderRadius: 9, backgroundColor: '#176B55' },
    saveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    disabled: { opacity: 0.6 },
    dateField: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D6E0D7', backgroundColor: '#FFFFFF', marginTop: 12 },
    dateLabel: { color: '#202823', fontSize: 14 },
    productScope: { gap: 7 },
    productChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    productChip: { maxWidth: '48%', minHeight: 36, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 18, borderWidth: 1, borderColor: '#D6E0D7', backgroundColor: '#FFFFFF' },
    productChipSelected: { borderColor: '#176B55', backgroundColor: '#176B55' },
    productChipText: { color: '#455248', fontSize: 12, fontWeight: '700' },
    productChipTextSelected: { color: '#FFFFFF' },
    modalError: { color: '#A83232', paddingHorizontal: 2, fontSize: 12, lineHeight: 17, fontWeight: '700' },
  });
}
