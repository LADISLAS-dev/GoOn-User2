import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useLanguage } from '../context/LanguageContext';
import {
  createPurchaseOrder,
  createSupplier,
  getProducts,
  getPurchaseOrders,
  getSuppliers,
  receivePurchaseOrder,
  updateSupplier,
} from '../services/api';

const COLORS = {
  background: '#F6F5F7',
  surface: '#FFFFFF',
  surfaceRaised: '#F0EEF2',
  border: '#E3E0E7',
  text: '#19171D',
  textSoft: '#68636F',
  textMuted: '#8A8590',
  accent: '#8B2FC9',
  accentSoft: '#F1E7FB',
  orange: '#F47732',
  orangeSoft: '#FFF1E8',
  success: '#157347',
  successSoft: '#E7F6EE',
  danger: '#B42318',
  dangerSoft: '#FCE9E7',
  warning: '#9A5B00',
};

const EMPTY_SUPPLIER = { name: '', email: '', phone: '', currency: 'XOF', address: '' };
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function currencyScale(currency) {
  try {
    return 10 ** new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  } catch (_) {
    return 100;
  }
}

function formatMoney(minor, currency, locale) {
  const scale = currencyScale(currency || 'XOF');
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'XOF' }).format((minor || 0) / scale);
  } catch (_) {
    return `${((minor || 0) / scale).toFixed(2)} ${currency || 'XOF'}`;
  }
}

function formatDate(value, locale) {
  try {
    return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value));
  } catch (_) {
    return String(value || '').slice(0, 10);
  }
}

function orderTotals(order) {
  const lines = order?.lines || [];
  return lines.reduce((sum, line) => {
    const quantity = Number(line.quantity || 0);
    sum.ordered += quantity;
    sum.received += Number(line.receivedQuantity || 0);
    sum.totalMinor += quantity * Number(line.unitCostMinor || 0);
    return sum;
  }, { ordered: 0, received: 0, totalMinor: 0 });
}

export default function ProProcurementScreen({ companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const locale = isFrench ? 'fr-FR' : 'en-US';
  const [activeTab, setActiveTab] = useState('orders');
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [capabilities, setCapabilities] = useState({ canManage: false, canCreate: false, canReceive: false });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [supplierModalVisible, setSupplierModalVisible] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState('');
  const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER);
  const [orderModalVisible, setOrderModalVisible] = useState(false);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [lineQuantity, setLineQuantity] = useState('1');
  const [lineCost, setLineCost] = useState('');
  const [orderLines, setOrderLines] = useState([]);
  const [orderNotes, setOrderNotes] = useState('');
  const [expectedAt, setExpectedAt] = useState('');
  const [receivingOrder, setReceivingOrder] = useState(null);
  const [receiptIdempotencyKey, setReceiptIdempotencyKey] = useState('');
  const [receivedQuantities, setReceivedQuantities] = useState({});

  const copy = isFrench
    ? {
        title: 'Fournisseurs et achats', subtitle: 'Commandes fournisseurs et réceptions de stock.',
        orders: 'Commandes', suppliers: 'Fournisseurs', addSupplier: 'Nouveau fournisseur', editSupplier: 'Modifier le fournisseur',
        createOrder: 'Nouvelle commande', noSuppliers: 'Aucun fournisseur', noOrders: 'Aucune commande fournisseur',
        supplierNeeded: 'Ajoute un fournisseur avant de créer une commande.',
        ordersEmptyHint: 'Crée une commande pour réapprovisionner tes produits.',
        suppliersEmptyHint: 'Enregistre tes fournisseurs pour commander et recevoir du stock.',
        newSupplierCta: 'Ajouter un fournisseur', newOrderCta: 'Créer une commande',
        supplierName: 'Nom du fournisseur *', supplierNameError: 'Le nom du fournisseur est obligatoire.',
        email: 'E-mail', phone: 'Téléphone', currency: 'Devise (ex. XOF)', address: 'Adresse',
        save: 'Enregistrer', cancel: 'Annuler', supplier: 'Fournisseur',
        selectProduct: 'Produits', quantity: 'Quantité', unitCost: 'Coût unitaire', addLine: 'Ajouter la ligne',
        lines: 'Lignes de commande', notes: 'Notes', submitOrder: 'Créer la commande', total: 'Total',
        expectedAtPlaceholder: 'Date prévue (AAAA-MM-JJ)', invalidDate: 'Utilise le format AAAA-MM-JJ pour la date prévue.',
        invalidLine: 'Choisis un produit, une quantité et un coût valides.',
        duplicateProduct: 'Ce produit est déjà dans la commande.',
        lineUnit: 'lignes', remove: 'Retirer', expectedAt: 'Prévue',
        receive: 'Réceptionner', receiveTitle: 'Réception de la commande', receiveQuantity: 'À recevoir maintenant',
        confirmReceipt: 'Confirmer la réception', receiveAll: 'Max', remainingLabel: 'restant',
        alreadyReceived: 'Reçu', invalidReceipt: 'Saisis une quantité valide à recevoir.',
        ordered: 'Commandée', partially_received: 'Partiellement reçue', received: 'Reçue', cancelled: 'Annulée',
        loadingError: 'Impossible de charger les achats.', retry: 'Réessayer',
        saved: 'Fournisseur enregistré.', supplierSaved: 'Fournisseur modifié.', orderCreated: 'Commande créée.',
        receiptSaved: 'Réception enregistrée.', supplierError: 'Impossible de créer le fournisseur.',
        orderError: 'Impossible de créer la commande.', receiveError: 'Impossible d’enregistrer la réception.',
        emptyProducts: 'Aucun produit actif pour créer une commande.',
      }
    : {
        title: 'Suppliers & purchasing', subtitle: 'Supplier orders and stock receipts.',
        orders: 'Orders', suppliers: 'Suppliers', addSupplier: 'New supplier', editSupplier: 'Edit supplier',
        createOrder: 'New purchase order', noSuppliers: 'No suppliers yet', noOrders: 'No purchase orders yet',
        supplierNeeded: 'Add a supplier before you create a purchase order.',
        ordersEmptyHint: 'Create an order to restock your products.',
        suppliersEmptyHint: 'Save your suppliers to order and receive stock.',
        newSupplierCta: 'Add a supplier', newOrderCta: 'Create an order',
        supplierName: 'Supplier name *', supplierNameError: 'Supplier name is required.',
        email: 'Email', phone: 'Phone', currency: 'Currency (e.g. XOF)', address: 'Address',
        save: 'Save', cancel: 'Cancel', supplier: 'Supplier',
        selectProduct: 'Products', quantity: 'Quantity', unitCost: 'Unit cost', addLine: 'Add line',
        lines: 'Order lines', notes: 'Notes', submitOrder: 'Create order', total: 'Total',
        expectedAtPlaceholder: 'Expected date (YYYY-MM-DD)', invalidDate: 'Use the YYYY-MM-DD format for the expected date.',
        invalidLine: 'Choose a product, a quantity and a valid cost.',
        duplicateProduct: 'This product is already in the order.',
        lineUnit: 'lines', remove: 'Remove', expectedAt: 'Expected',
        receive: 'Receive', receiveTitle: 'Receive order', receiveQuantity: 'Receive now',
        confirmReceipt: 'Confirm receipt', receiveAll: 'Max', remainingLabel: 'left',
        alreadyReceived: 'Received', invalidReceipt: 'Enter a valid quantity to receive.',
        ordered: 'Ordered', partially_received: 'Partially received', received: 'Received', cancelled: 'Cancelled',
        loadingError: 'Unable to load purchasing data.', retry: 'Retry',
        saved: 'Supplier saved.', supplierSaved: 'Supplier updated.', orderCreated: 'Purchase order created.',
        receiptSaved: 'Receipt recorded.', supplierError: 'Unable to create supplier.',
        orderError: 'Unable to create order.', receiveError: 'Unable to record receipt.',
        emptyProducts: 'No active products are available for purchase orders.',
      };

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!companyId) {
      setError(copy.loadingError);
      setIsLoading(false);
      return;
    }
    if (!silent) setIsLoading(true);
    setError('');
    try {
      // Load each source alone: one failing request must not hide the other data.
      const [supplierResult, productResult, orderResult] = await Promise.allSettled([
        getSuppliers(companyId, { page: 1, limit: 100 }),
        getProducts(companyId, { page: 1, limit: 100, status: 'active' }),
        getPurchaseOrders(companyId, { page: 1, limit: 50 }),
      ]);
      setSuppliers(supplierResult.status === 'fulfilled' ? (supplierResult.value.data || []) : []);
      setProducts(productResult.status === 'fulfilled' ? (productResult.value.data || []) : []);
      setOrders(orderResult.status === 'fulfilled' ? (orderResult.value.data || []) : []);
      setCapabilities({
        canManage: supplierResult.status === 'fulfilled' && Boolean(supplierResult.value.canManage),
        canCreate: orderResult.status === 'fulfilled' && Boolean(orderResult.value.canCreate),
        canReceive: orderResult.status === 'fulfilled' && Boolean(orderResult.value.canReceive),
      });
      const failure = [orderResult, supplierResult, productResult].find((result) => result.status === 'rejected');
      if (failure) {
        setError(failure.reason?.response?.data?.error || failure.reason?.message || copy.loadingError);
      }
    } finally {
      setIsLoading(false);
    }
  }, [companyId, copy.loadingError]);

  useFocusEffect(useCallback(() => {
    loadData();
  }, [loadData]));

  const refresh = async () => {
    setIsRefreshing(true);
    await loadData({ silent: true });
    setIsRefreshing(false);
  };

  const openSupplierModal = (supplier) => {
    setEditingSupplierId(supplier ? String(supplier._id) : '');
    setSupplierForm(supplier
      ? {
        name: supplier.name || '',
        email: supplier.email || '',
        phone: supplier.phone || '',
        currency: supplier.currency || 'XOF',
        address: supplier.address || '',
      }
      : EMPTY_SUPPLIER);
    setError('');
    setSupplierModalVisible(true);
  };

  const closeSupplierModal = () => {
    setSupplierModalVisible(false);
    setEditingSupplierId('');
    setError('');
  };

  const saveSupplier = async () => {
    if (isSaving) return;
    if (!supplierForm.name.trim()) {
      setError(copy.supplierNameError);
      return;
    }
    setIsSaving(true);
    setError('');
    const editing = Boolean(editingSupplierId);
    try {
      if (editing) await updateSupplier(editingSupplierId, supplierForm);
      else await createSupplier(companyId, supplierForm);
      setSupplierForm(EMPTY_SUPPLIER);
      setEditingSupplierId('');
      setSupplierModalVisible(false);
      setNotice(editing ? copy.supplierSaved : copy.saved);
      setActiveTab('suppliers');
      await loadData();
    } catch (saveError) {
      setError(saveError?.response?.data?.error || saveError?.message || copy.supplierError);
    } finally {
      setIsSaving(false);
    }
  };

  const openOrderModal = () => {
    setSelectedSupplierId('');
    setSelectedProductId('');
    setLineQuantity('1');
    setLineCost('');
    setOrderLines([]);
    setOrderNotes('');
    setExpectedAt('');
    setError('');
    setOrderModalVisible(true);
  };

  const closeOrderModal = () => {
    setOrderModalVisible(false);
    setError('');
  };

  const addOrderLine = () => {
    const product = products.find((item) => String(item._id) === String(selectedProductId));
    const supplier = suppliers.find((item) => String(item._id) === String(selectedSupplierId));
    const quantity = Number(lineQuantity);
    const costText = String(lineCost).trim().replace(',', '.');
    const unitCost = Number(costText);
    if (!product || !supplier || !Number.isSafeInteger(quantity) || quantity <= 0 || !costText || !Number.isFinite(unitCost) || unitCost < 0) {
      setError(copy.invalidLine);
      return;
    }
    if (orderLines.some((line) => String(line.productId) === String(product._id))) {
      setError(copy.duplicateProduct);
      return;
    }
    const scale = currencyScale(supplier.currency);
    setOrderLines((current) => [
      ...current,
      {
        productId: product._id,
        name: product.name,
        quantity,
        unitCostMinor: Math.round(unitCost * scale),
      },
    ]);
    setSelectedProductId('');
    setLineQuantity('1');
    setLineCost('');
    setError('');
  };

  const submitOrder = async () => {
    if (isSaving) return;
    const supplier = suppliers.find((item) => String(item._id) === String(selectedSupplierId));
    if (!supplier || !orderLines.length) {
      setError(copy.orderError);
      return;
    }
    const expectedValue = expectedAt.trim();
    if (expectedValue && !DATE_PATTERN.test(expectedValue)) {
      setError(copy.invalidDate);
      return;
    }
    setIsSaving(true);
    setError('');
    try {
      await createPurchaseOrder(companyId, {
        supplierId: supplier._id,
        currency: supplier.currency,
        notes: orderNotes,
        expectedAt: expectedValue || undefined,
        lines: orderLines.map(({ productId, quantity, unitCostMinor }) => ({ productId, quantity, unitCostMinor })),
      });
      setOrderModalVisible(false);
      setOrderLines([]);
      setOrderNotes('');
      setExpectedAt('');
      setNotice(copy.orderCreated);
      setActiveTab('orders');
      await loadData();
    } catch (orderError) {
      setError(orderError?.response?.data?.error || orderError?.message || copy.orderError);
    } finally {
      setIsSaving(false);
    }
  };

  const openReceiveModal = (order) => {
    setReceivingOrder(order);
    setReceiptIdempotencyKey(`receipt_${order._id}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`);
    setReceivedQuantities(Object.fromEntries(
      (order.lines || [])
        .filter((line) => line.receivedQuantity < line.quantity)
        .map((line) => [String(line._id), ''])
    ));
    setError('');
  };

  const closeReceiveModal = () => {
    setReceivingOrder(null);
    setReceiptIdempotencyKey('');
    setError('');
  };

  const submitReceipt = async () => {
    if (!receivingOrder || isSaving) return;
    const lines = [];
    for (const [lineId, rawQuantity] of Object.entries(receivedQuantities)) {
      if (String(rawQuantity).trim() === '') continue;
      const orderLine = (receivingOrder.lines || []).find((line) => String(line._id) === lineId);
      const remaining = orderLine ? orderLine.quantity - orderLine.receivedQuantity : 0;
      const quantity = Number(rawQuantity);
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > remaining) {
        setError(copy.invalidReceipt);
        return;
      }
      lines.push({ lineId, quantity });
    }
    if (!lines.length) {
      setError(copy.invalidReceipt);
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      await receivePurchaseOrder(receivingOrder._id, { idempotencyKey: receiptIdempotencyKey, lines });
      setReceivingOrder(null);
      setReceiptIdempotencyKey('');
      setNotice(copy.receiptSaved);
      await loadData();
    } catch (receiptError) {
      setError(receiptError?.response?.data?.error || receiptError?.message || copy.receiveError);
    } finally {
      setIsSaving(false);
    }
  };

  const openPrimaryCreate = () => {
    setNotice('');
    setError('');
    if (activeTab === 'suppliers') {
      if (!capabilities.canManage) return;
      openSupplierModal(null);
      return;
    }
    if (!suppliers.length) {
      if (!capabilities.canManage) {
        setError(copy.supplierNeeded);
        return;
      }
      openSupplierModal(null);
      return;
    }
    if (!capabilities.canCreate) return;
    openOrderModal();
  };

  const canAdd = activeTab === 'suppliers' ? capabilities.canManage : (capabilities.canCreate || (capabilities.canManage && !suppliers.length));
  const selectedSupplier = suppliers.find((item) => String(item._id) === String(selectedSupplierId));
  const supplierCurrency = selectedSupplier?.currency || 'XOF';
  const orderTotalMinor = orderLines.reduce((sum, line) => sum + line.quantity * line.unitCostMinor, 0);
  const pendingReceiveLines = (receivingOrder?.lines || []).filter((line) => line.receivedQuantity < line.quantity);

  const renderSupplier = ({ item }) => (
    <TouchableOpacity
      style={styles.card}
      onPress={() => openSupplierModal(item)}
      disabled={!capabilities.canManage}
      activeOpacity={0.85}
      accessibilityRole={capabilities.canManage ? 'button' : undefined}
    >
      <View style={styles.supplierRow}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{String(item.name || '?').trim().charAt(0).toUpperCase()}</Text>
        </View>
        <View style={styles.rowContent}>
          <Text style={styles.cardTitle} numberOfLines={1}>{item.name}</Text>
          {!!item.email && <Text style={styles.cardMeta} numberOfLines={1}>{item.email}</Text>}
          {!!item.phone && <Text style={styles.cardMeta}>{item.phone}</Text>}
          {!!item.address && <Text style={styles.cardMeta} numberOfLines={1}>{item.address}</Text>}
        </View>
        <View style={styles.currencyPill}><Text style={styles.currencyText}>{item.currency}</Text></View>
        {capabilities.canManage && <Text style={styles.chevron}>›</Text>}
      </View>
    </TouchableOpacity>
  );

  const renderOrder = ({ item }) => {
    const totals = orderTotals(item);
    const progress = totals.ordered > 0 ? Math.min(1, totals.received / totals.ordered) : 0;
    const statusStyle = styles[`status_${item.status}`] || styles.status_ordered;
    const statusTextStyle = styles[`statusText_${item.status}`] || styles.statusText_ordered;
    const showReceive = capabilities.canReceive && !['received', 'cancelled'].includes(item.status);
    return (
      <View style={styles.card}>
        <View style={styles.orderTop}>
          <View style={styles.iconBubble}><Text style={styles.iconBubbleText}>🧾</Text></View>
          <View style={styles.rowContent}>
            <Text style={styles.cardTitle} numberOfLines={1}>{item.orderNumber}</Text>
            <Text style={styles.cardMeta} numberOfLines={1}>{item.supplierId?.name || copy.supplier}</Text>
          </View>
          <View style={[styles.statusPill, statusStyle]}>
            <Text style={[styles.statusText, statusTextStyle]}>{copy[item.status] || item.status}</Text>
          </View>
        </View>

        <View style={styles.orderTotalsRow}>
          <View style={styles.orderMetaCol}>
            <Text style={styles.cardMeta}>{item.lines?.length || 0} {copy.lineUnit}</Text>
            {!!item.expectedAt && (
              <Text style={styles.expectedText}>{copy.expectedAt}: {formatDate(item.expectedAt, locale)}</Text>
            )}
          </View>
          <Text style={styles.orderTotal}>{formatMoney(totals.totalMinor, item.currency, locale)}</Text>
        </View>

        {item.status === 'partially_received' && (
          <View style={styles.progressWrap}>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
            </View>
            <Text style={styles.progressLabel}>{totals.received} / {totals.ordered}</Text>
          </View>
        )}

        {showReceive && (
          <TouchableOpacity style={styles.receiveButton} onPress={() => openReceiveModal(item)} accessibilityRole="button" activeOpacity={0.85}>
            <Text style={styles.receiveButtonText}>{copy.receive}</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderEmpty = () => {
    if (error) return null;
    const isSuppliersTab = activeTab === 'suppliers';
    let cta = null;
    if (isSuppliersTab && capabilities.canManage) {
      cta = { label: copy.newSupplierCta, onPress: () => openSupplierModal(null) };
    } else if (!isSuppliersTab) {
      if (!suppliers.length && capabilities.canManage) {
        cta = { label: copy.newSupplierCta, onPress: () => openSupplierModal(null) };
      } else if (suppliers.length && capabilities.canCreate) {
        cta = { label: copy.newOrderCta, onPress: openOrderModal };
      }
    }
    const hint = isSuppliersTab
      ? copy.suppliersEmptyHint
      : (suppliers.length ? copy.ordersEmptyHint : copy.supplierNeeded);
    return (
      <View style={styles.emptyState}>
        <View style={styles.emptyIcon}><Text style={styles.emptyIconText}>{isSuppliersTab ? '🏭' : '🧾'}</Text></View>
        <Text style={styles.emptyTitle}>{isSuppliersTab ? copy.noSuppliers : copy.noOrders}</Text>
        <Text style={styles.emptyHint}>{hint}</Text>
        {cta && (
          <TouchableOpacity style={styles.emptyCta} onPress={cta.onPress} accessibilityRole="button" activeOpacity={0.85}>
            <Text style={styles.emptyCtaText}>{cta.label}</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const data = activeTab === 'suppliers' ? suppliers : orders;

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.eyebrow}>{isFrench ? 'ESPACE PROFESSIONNEL' : 'BUSINESS WORKSPACE'}</Text>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>{copy.title}</Text>
          <Text style={styles.subtitle}>{copy.subtitle}</Text>
        </View>
        {canAdd && (
          <TouchableOpacity style={styles.addButton} onPress={openPrimaryCreate} accessibilityRole="button" accessibilityLabel={copy.createOrder} activeOpacity={0.85}>
            <Text style={styles.addButtonText}>＋</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.tabs}>
        {['orders', 'suppliers'].map((tab) => {
          const active = activeTab === tab;
          const count = tab === 'suppliers' ? suppliers.length : orders.length;
          return (
            <TouchableOpacity
              key={tab}
              style={[styles.tab, active && styles.tabActive]}
              onPress={() => { setActiveTab(tab); setError(''); }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              activeOpacity={0.85}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {copy[tab]}{count ? ` · ${count}` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {!!notice && <View style={styles.noticeBox}><Text style={styles.noticeText}>{notice}</Text></View>}
      {!!error && !supplierModalVisible && !orderModalVisible && !receivingOrder && (
        <View style={styles.errorRow}>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <TouchableOpacity onPress={() => loadData()} accessibilityRole="button"><Text style={styles.retry}>{copy.retry}</Text></TouchableOpacity>
        </View>
      )}

      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.accent} style={styles.loader} />
      ) : (
        <FlatList
          key={activeTab}
          data={data}
          keyExtractor={(item) => String(item._id)}
          renderItem={activeTab === 'suppliers' ? renderSupplier : renderOrder}
          contentContainerStyle={data.length ? styles.listContent : styles.emptyList}
          ListEmptyComponent={renderEmpty}
          refreshing={isRefreshing}
          onRefresh={refresh}
          showsVerticalScrollIndicator={false}
        />
      )}

      <Modal visible={supplierModalVisible} transparent animationType="slide" onRequestClose={closeSupplierModal}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editingSupplierId ? copy.editSupplier : copy.addSupplier}</Text>
              <TouchableOpacity onPress={closeSupplierModal} accessibilityRole="button" accessibilityLabel={copy.cancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={styles.closeText}>×</Text>
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {!editingSupplierId && !suppliers.length && (
                <View style={styles.hintBox}><Text style={styles.hintText}>{copy.supplierNeeded}</Text></View>
              )}
              <TextInput
                style={styles.input}
                placeholder={copy.supplierName}
                placeholderTextColor={COLORS.textMuted}
                value={supplierForm.name}
                onChangeText={(name) => setSupplierForm((current) => ({ ...current, name }))}
                maxLength={120}
              />
              <TextInput
                style={styles.input}
                placeholder={copy.email}
                placeholderTextColor={COLORS.textMuted}
                value={supplierForm.email}
                onChangeText={(email) => setSupplierForm((current) => ({ ...current, email }))}
                autoCapitalize="none"
                keyboardType="email-address"
              />
              <TextInput
                style={styles.input}
                placeholder={copy.phone}
                placeholderTextColor={COLORS.textMuted}
                value={supplierForm.phone}
                onChangeText={(phone) => setSupplierForm((current) => ({ ...current, phone }))}
                keyboardType="phone-pad"
              />
              <TextInput
                style={styles.input}
                placeholder={copy.currency}
                placeholderTextColor={COLORS.textMuted}
                value={supplierForm.currency}
                onChangeText={(currency) => setSupplierForm((current) => ({ ...current, currency: currency.toUpperCase() }))}
                autoCapitalize="characters"
                maxLength={3}
              />
              <TextInput
                style={styles.input}
                placeholder={copy.address}
                placeholderTextColor={COLORS.textMuted}
                value={supplierForm.address}
                onChangeText={(address) => setSupplierForm((current) => ({ ...current, address }))}
                maxLength={300}
              />
              {!!error && <Text accessibilityRole="alert" style={styles.formError}>{error}</Text>}
              <TouchableOpacity style={[styles.primaryButton, isSaving && styles.buttonDisabled]} onPress={saveSupplier} disabled={isSaving} activeOpacity={0.85}>
                <Text style={styles.primaryButtonText}>{isSaving ? '…' : copy.save}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={orderModalVisible} transparent animationType="slide" onRequestClose={closeOrderModal}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, styles.largeModal]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{copy.createOrder}</Text>
              <TouchableOpacity onPress={closeOrderModal} accessibilityRole="button" accessibilityLabel={copy.cancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={styles.closeText}>×</Text>
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.sectionLabel}>{copy.supplier}</Text>
              {suppliers.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.choiceRow}>
                  {suppliers.map((supplier) => {
                    const selected = String(selectedSupplierId) === String(supplier._id);
                    return (
                      <TouchableOpacity
                        key={String(supplier._id)}
                        style={[styles.choiceChip, selected && styles.choiceChipActive]}
                        onPress={() => {
                          if (String(selectedSupplierId) !== String(supplier._id)) {
                            setSelectedSupplierId(String(supplier._id));
                            setOrderLines([]);
                          }
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        activeOpacity={0.85}
                      >
                        <Text style={[styles.choiceText, selected && styles.choiceTextActive]}>{supplier.name}</Text>
                        <Text style={[styles.choiceMeta, selected && styles.choiceTextActive]}>{supplier.currency}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : (
                <View style={styles.hintBox}>
                  <Text style={styles.hintText}>{copy.supplierNeeded}</Text>
                  {capabilities.canManage && (
                    <TouchableOpacity
                      style={styles.linkButton}
                      onPress={() => { setOrderModalVisible(false); openSupplierModal(null); }}
                      accessibilityRole="button"
                      activeOpacity={0.85}
                    >
                      <Text style={styles.linkButtonText}>{copy.newSupplierCta}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              <Text style={styles.sectionLabel}>{copy.selectProduct}</Text>
              {products.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.choiceRow}>
                  {products.map((product) => {
                    const selected = String(selectedProductId) === String(product._id);
                    return (
                      <TouchableOpacity
                        key={String(product._id)}
                        style={[styles.choiceChip, selected && styles.choiceChipActive]}
                        onPress={() => { setSelectedProductId(String(product._id)); setError(''); }}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        activeOpacity={0.85}
                      >
                        <Text style={[styles.choiceText, selected && styles.choiceTextActive]} numberOfLines={1}>{product.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : (
                <Text style={styles.cardMeta}>{copy.emptyProducts}</Text>
              )}

              <View style={styles.inlineInputs}>
                <TextInput
                  style={[styles.input, styles.qtyInput]}
                  placeholder={copy.quantity}
                  placeholderTextColor={COLORS.textMuted}
                  value={lineQuantity}
                  onChangeText={setLineQuantity}
                  keyboardType="number-pad"
                />
                <TextInput
                  style={[styles.input, styles.costInput]}
                  placeholder={`${copy.unitCost} (${supplierCurrency})`}
                  placeholderTextColor={COLORS.textMuted}
                  value={lineCost}
                  onChangeText={setLineCost}
                  keyboardType="decimal-pad"
                />
                <TouchableOpacity
                  style={[styles.smallPrimary, !selectedProductId && styles.buttonDisabled]}
                  onPress={addOrderLine}
                  disabled={!selectedProductId}
                  accessibilityRole="button"
                  accessibilityLabel={copy.addLine}
                  activeOpacity={0.85}
                >
                  <Text style={styles.smallPrimaryText}>＋</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.sectionLabel}>{copy.lines} · {orderLines.length}</Text>
              {orderLines.map((line) => (
                <View key={String(line.productId)} style={styles.draftLine}>
                  <View style={styles.rowContent}>
                    <Text style={styles.draftLineName} numberOfLines={1}>{line.name}</Text>
                    <Text style={styles.cardMeta}>{line.quantity} × {formatMoney(line.unitCostMinor, supplierCurrency, locale)}</Text>
                  </View>
                  <Text style={styles.draftLineTotal}>{formatMoney(line.quantity * line.unitCostMinor, supplierCurrency, locale)}</Text>
                  <TouchableOpacity
                    style={styles.removeButton}
                    onPress={() => setOrderLines((current) => current.filter((entry) => String(entry.productId) !== String(line.productId)))}
                    accessibilityRole="button"
                    accessibilityLabel={copy.remove}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={styles.removeButtonText}>×</Text>
                  </TouchableOpacity>
                </View>
              ))}
              {!!orderLines.length && (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>{copy.total}</Text>
                  <Text style={styles.totalValue}>{formatMoney(orderTotalMinor, supplierCurrency, locale)}</Text>
                </View>
              )}

              <TextInput
                style={styles.input}
                placeholder={copy.expectedAtPlaceholder}
                placeholderTextColor={COLORS.textMuted}
                value={expectedAt}
                onChangeText={setExpectedAt}
                autoCapitalize="none"
                maxLength={10}
              />
              <TextInput
                style={[styles.input, styles.notesInput]}
                placeholder={copy.notes}
                placeholderTextColor={COLORS.textMuted}
                value={orderNotes}
                onChangeText={setOrderNotes}
                multiline
                maxLength={1000}
              />
              {!!error && <Text accessibilityRole="alert" style={styles.formError}>{error}</Text>}
              <TouchableOpacity
                style={[styles.primaryButton, (isSaving || !selectedSupplierId || !orderLines.length) && styles.buttonDisabled]}
                onPress={submitOrder}
                disabled={isSaving || !selectedSupplierId || !orderLines.length}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryButtonText}>{isSaving ? '…' : copy.submitOrder}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={!!receivingOrder} transparent animationType="slide" onRequestClose={closeReceiveModal}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, styles.largeModal]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeading}>
                <Text style={styles.modalTitle}>{copy.receiveTitle}</Text>
                {!!receivingOrder && (
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {receivingOrder.orderNumber} · {receivingOrder.supplierId?.name || copy.supplier}
                  </Text>
                )}
              </View>
              <TouchableOpacity onPress={closeReceiveModal} accessibilityRole="button" accessibilityLabel={copy.cancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={styles.closeText}>×</Text>
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {pendingReceiveLines.map((line) => {
                const remaining = line.quantity - line.receivedQuantity;
                return (
                  <View key={String(line._id)} style={styles.receiveLine}>
                    <View style={styles.rowContent}>
                      <Text style={styles.draftLineName} numberOfLines={1}>{line.productName}</Text>
                      <Text style={styles.cardMeta}>
                        {copy.alreadyReceived} {line.receivedQuantity}/{line.quantity} · {remaining} {copy.remainingLabel}
                      </Text>
                    </View>
                    <TextInput
                      style={styles.receiveQty}
                      placeholder={String(remaining)}
                      placeholderTextColor={COLORS.textMuted}
                      value={receivedQuantities[String(line._id)] || ''}
                      onChangeText={(value) => {
                        setReceivedQuantities((current) => ({ ...current, [String(line._id)]: value }));
                        setError('');
                      }}
                      keyboardType="number-pad"
                    />
                    <TouchableOpacity
                      style={styles.maxButton}
                      onPress={() => {
                        setReceivedQuantities((current) => ({ ...current, [String(line._id)]: String(remaining) }));
                        setError('');
                      }}
                      accessibilityRole="button"
                      activeOpacity={0.85}
                    >
                      <Text style={styles.maxButtonText}>{copy.receiveAll}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
              {!!error && <Text accessibilityRole="alert" style={styles.formError}>{error}</Text>}
              <TouchableOpacity
                style={[styles.primaryButton, isSaving && styles.buttonDisabled]}
                onPress={submitReceipt}
                disabled={isSaving}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryButtonText}>{isSaving ? '…' : copy.confirmReceipt}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 12 },
  headerText: { flex: 1, paddingRight: 10 },
  eyebrow: { color: COLORS.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1.1, marginBottom: 5 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '900', letterSpacing: -0.4 },
  subtitle: { color: COLORS.textSoft, fontSize: 12, marginTop: 4, lineHeight: 17 },
  addButton: {
    width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.accent,
    shadowColor: '#4B146F', shadowOpacity: 0.28, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 4,
  },
  addButtonText: { color: '#FFFFFF', fontSize: 26, lineHeight: 29, fontWeight: '600' },
  tabs: { flexDirection: 'row', gap: 4, marginHorizontal: 18, marginBottom: 10, padding: 4, borderRadius: 999, backgroundColor: COLORS.surfaceRaised },
  tab: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  tabActive: { backgroundColor: COLORS.accent },
  tabText: { color: COLORS.textSoft, fontSize: 12, fontWeight: '800' },
  tabTextActive: { color: '#FFFFFF' },
  noticeBox: { marginHorizontal: 18, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: COLORS.successSoft },
  noticeText: { color: COLORS.success, fontSize: 12, fontWeight: '700' },
  errorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginHorizontal: 18, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: COLORS.dangerSoft },
  error: { flex: 1, color: COLORS.danger, fontSize: 12, fontWeight: '700' },
  retry: { color: COLORS.accent, fontSize: 12, fontWeight: '800' },
  loader: { marginTop: 48 },
  listContent: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120 },
  emptyList: { flexGrow: 1, paddingBottom: 90 },
  card: {
    backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 14, marginBottom: 10,
    shadowColor: '#19171D', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2,
  },
  rowContent: { flex: 1, minWidth: 0 },
  cardTitle: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  cardMeta: { color: COLORS.textSoft, fontSize: 11, marginTop: 3 },
  supplierRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  avatar: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: COLORS.accentSoft },
  avatarText: { color: COLORS.accent, fontSize: 17, fontWeight: '900' },
  currencyPill: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: COLORS.surfaceRaised },
  currencyText: { color: COLORS.textSoft, fontSize: 10, fontWeight: '800' },
  chevron: { color: COLORS.textMuted, fontSize: 24, marginLeft: 2, marginTop: -2 },
  orderTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  iconBubble: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: COLORS.orangeSoft },
  iconBubbleText: { fontSize: 19 },
  statusPill: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999 },
  statusText: { fontSize: 10, fontWeight: '800' },
  status_ordered: { backgroundColor: COLORS.orangeSoft },
  statusText_ordered: { color: COLORS.orange },
  status_partially_received: { backgroundColor: COLORS.accentSoft },
  statusText_partially_received: { color: COLORS.accent },
  status_received: { backgroundColor: COLORS.successSoft },
  statusText_received: { color: COLORS.success },
  status_cancelled: { backgroundColor: COLORS.dangerSoft },
  statusText_cancelled: { color: COLORS.danger },
  orderTotalsRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, marginTop: 12, paddingTop: 11, borderTopWidth: 1, borderTopColor: COLORS.border },
  orderMetaCol: { flex: 1, minWidth: 0 },
  expectedText: { color: COLORS.orange, fontSize: 11, fontWeight: '700', marginTop: 3 },
  orderTotal: { color: COLORS.text, fontSize: 15, fontWeight: '900' },
  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 11 },
  progressTrack: { flex: 1, height: 6, borderRadius: 999, backgroundColor: COLORS.surfaceRaised, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 999, backgroundColor: COLORS.accent },
  progressLabel: { color: COLORS.textSoft, fontSize: 10, fontWeight: '800' },
  receiveButton: { alignSelf: 'flex-start', minHeight: 38, justifyContent: 'center', marginTop: 12, paddingHorizontal: 16, borderRadius: 11, backgroundColor: COLORS.accent },
  receiveButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34, paddingBottom: 30 },
  emptyIcon: { width: 68, height: 68, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: COLORS.accentSoft, marginBottom: 14 },
  emptyIconText: { fontSize: 30 },
  emptyTitle: { color: COLORS.text, fontSize: 16, fontWeight: '900', textAlign: 'center' },
  emptyHint: { color: COLORS.textSoft, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 6 },
  emptyCta: { minHeight: 42, justifyContent: 'center', alignItems: 'center', marginTop: 16, paddingHorizontal: 18, borderRadius: 12, backgroundColor: COLORS.accent },
  emptyCtaText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(16,13,19,0.48)' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 26 },
  largeModal: { maxHeight: '92%' },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12, gap: 8 },
  modalHeading: { flex: 1, minWidth: 0 },
  modalTitle: { flex: 1, color: COLORS.text, fontSize: 17, fontWeight: '900', paddingRight: 4 },
  closeText: { color: COLORS.textSoft, fontSize: 27, lineHeight: 29 },
  hintBox: { padding: 11, borderRadius: 12, backgroundColor: COLORS.accentSoft, marginBottom: 10 },
  hintText: { color: COLORS.accent, fontSize: 11, lineHeight: 16, fontWeight: '700' },
  linkButton: { alignSelf: 'flex-start', minHeight: 34, justifyContent: 'center', marginTop: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.accent },
  linkButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  input: { minHeight: 44, paddingHorizontal: 12, marginBottom: 9, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.background, color: COLORS.text, fontSize: 13 },
  sectionLabel: { color: COLORS.textSoft, fontSize: 10, fontWeight: '900', letterSpacing: 0.6, marginTop: 8, marginBottom: 6 },
  choiceRow: { gap: 7, paddingVertical: 3, paddingRight: 8 },
  choiceChip: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, borderRadius: 11, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.background },
  choiceChipActive: { borderColor: COLORS.accent, backgroundColor: COLORS.accentSoft },
  choiceText: { color: COLORS.text, fontSize: 11, fontWeight: '700', maxWidth: 150 },
  choiceMeta: { color: COLORS.textMuted, fontSize: 9, fontWeight: '800' },
  choiceTextActive: { color: COLORS.accent },
  inlineInputs: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 8 },
  qtyInput: { width: 84 },
  costInput: { flex: 1 },
  smallPrimary: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginBottom: 9, borderRadius: 12, backgroundColor: COLORS.accent },
  smallPrimaryText: { color: '#FFFFFF', fontSize: 22, lineHeight: 25, fontWeight: '600' },
  draftLine: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  draftLineName: { color: COLORS.text, fontSize: 12, fontWeight: '800' },
  draftLineTotal: { color: COLORS.text, fontSize: 12, fontWeight: '800' },
  removeButton: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: COLORS.dangerSoft },
  removeButtonText: { color: COLORS.danger, fontSize: 16, lineHeight: 18, fontWeight: '700' },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border },
  totalLabel: { color: COLORS.textSoft, fontSize: 11, fontWeight: '800' },
  totalValue: { color: COLORS.text, fontSize: 16, fontWeight: '900' },
  notesInput: { minHeight: 64, paddingTop: 11, marginTop: 2 },
  formError: { color: COLORS.danger, fontSize: 12, lineHeight: 17, fontWeight: '700', marginBottom: 4 },
  primaryButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 10, borderRadius: 13, backgroundColor: COLORS.accent },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  buttonDisabled: { opacity: 0.45 },
  receiveLine: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  receiveQty: { width: 70, minHeight: 40, paddingHorizontal: 9, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.background, color: COLORS.text, fontSize: 13, textAlign: 'center' },
  maxButton: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 10, backgroundColor: COLORS.accentSoft },
  maxButtonText: { color: COLORS.accent, fontSize: 10, fontWeight: '800' },
});
