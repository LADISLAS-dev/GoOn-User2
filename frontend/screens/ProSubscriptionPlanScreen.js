import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, LayoutAnimation, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, UIManager, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { ArrowLeft, CalendarClock, Check, CheckCircle2, CircleAlert, Crown, ShieldCheck, Sparkles, Zap } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import {
  cancelAccountSubscription,
  cancelCompanySubscription,
  createAccountSubscriptionCheckout,
  getAccountSubscription,
  getCompanySubscription,
  getMyCompany,
  getSubscriptionPlans,
  resumeAccountSubscription,
  resumeCompanySubscription,
} from '../services/api';

const COLORS = {
  background: '#F6F5F7', surface: '#FFFFFF', ink: '#19171D', muted: '#77727E', border: '#E3E0E7',
  violet: '#8B2FC9', violetDark: '#6A1FA0', violetSoft: '#EFE8FF', amber: '#F6C85F', amberSoft: '#FFF1C7',
  success: '#157347', danger: '#B42318', darkSurface: '#17131C', darkBorder: '#302B35', darkMuted: '#A8A1AA',
};

const FEATURES = {
  starter: ['Create a business', 'Public profile', 'Services and appointments', 'Messages', 'Marketplace listings'],
  growth: ['Create a business', 'Everything in Starter', 'Products and stock', 'Promotions and coupons', 'Customers', 'Business analytics'],
  business: ['Create a business', 'Everything in Growth', 'Team and staff roles', 'Workflows', 'Documents', 'Sales orders', 'Procurement', 'Invoices', 'Priority support'],
};

export default function ProSubscriptionPlanScreen({ navigation, route }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const routeCompanyId = String(route?.params?.companyId || '').trim();
  const [companyId, setCompanyId] = useState(routeCompanyId);
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [selectedPlan, setSelectedPlan] = useState('growth');
  const [plans, setPlans] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [subscriptionSource, setSubscriptionSource] = useState('account');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [cancelConfirmationVisible, setCancelConfirmationVisible] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
  }, []);

  const selectPlan = (planKey) => {
    if (planKey === selectedPlan) return;
    LayoutAnimation.configureNext({
      duration: 240,
      create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
      update: { type: LayoutAnimation.Types.easeInEaseOut },
      delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
    });
    setSelectedPlan(planKey);
  };

  const copy = useMemo(() => isFrench ? {
    title: 'Abonnement GoOn', subtitle: 'Choisissez la formule adaptée à votre activité', monthly: 'Mensuel', yearly: 'Annuel', save: 'Économisez', trial: 'Essai gratuit de 3 jours', trialDetail: 'Aucun paiement pendant l’essai. Annulable avant la fin.', openPro: 'Accéder à l’espace Pro',
    starter: 'Starter', growth: 'Growth', business: 'Affaires', included: 'Inclus', allFeatures: 'Toutes les fonctionnalités incluses', next: 'Continuer', subscribe: 'Commencer l’essai', active: 'Abonnement actif', trialing: 'Essai en cours', pastDue: 'Paiement à régler', cancelled: 'Annulé', incomplete: 'Paiement incomplet', none: 'Aucun abonnement',
    renews: 'Renouvellement', ends: 'Fin de période', cancel: 'Arrêter l’abonnement', resume: 'Reprendre l’abonnement', manage: 'Gérer', noCompany: 'Entreprise introuvable.', loadError: 'Impossible de charger les abonnements.', checkoutError: 'Impossible d’ouvrir le paiement sécurisé.', cancelTitle: 'Arrêter le renouvellement ?', cancelBody: 'Votre accès Pro reste actif jusqu’à la fin de la période. Aucun nouveau renouvellement ne sera prélevé ensuite.', cancelTrialBody: 'Votre essai et l’accès Pro restent actifs jusqu’à cette date. L’annulation maintenant évite le prochain prélèvement.', cancelConfirm: 'Confirmer l’arrêt', keep: 'Garder mon abonnement', cancellationScheduled: 'Fin programmée', cancelNotice: 'Votre accès Pro reste actif jusqu’au', resumeNotice: 'Votre abonnement est de nouveau actif.', cancelError: 'Impossible d’arrêter le renouvellement pour le moment.', resumeError: 'Impossible de reprendre l’abonnement pour le moment.', resuming: 'Reprise...', canceling: 'Annulation...',
  } : {
    title: 'GoOn Subscription', subtitle: 'Choose the plan that fits your business', monthly: 'Monthly', yearly: 'Yearly', save: 'Save', trial: '3-day free trial', trialDetail: 'No charge during your trial. Cancel before it ends.', openPro: 'Open Pro workspace',
    starter: 'Starter', growth: 'Growth', business: 'Business', included: 'Included', allFeatures: 'All features included', next: 'Continue', subscribe: 'Start free trial', active: 'Active subscription', trialing: 'Trial in progress', pastDue: 'Payment required', cancelled: 'Cancelled', incomplete: 'Incomplete payment', none: 'No subscription',
    renews: 'Renews', ends: 'Period ends', cancel: 'Stop subscription', resume: 'Resume subscription', manage: 'Manage', noCompany: 'Company not found.', loadError: 'Unable to load subscriptions.', checkoutError: 'Unable to open secure checkout.', cancelTitle: 'Stop renewal?', cancelBody: 'Your Pro access stays active until the end of this billing period. No further renewal will be charged.', cancelTrialBody: 'Your trial and Pro access stay active until this date. Cancelling now prevents the next charge.', cancelConfirm: 'Confirm cancellation', keep: 'Keep my subscription', cancellationScheduled: 'Ending scheduled', cancelNotice: 'Your Pro access stays active until', resumeNotice: 'Your subscription is active again.', cancelError: 'Unable to stop renewal right now.', resumeError: 'Unable to resume the subscription right now.', resuming: 'Resuming...', canceling: 'Cancelling...',
  }, [isFrench]);

  const load = useCallback(async () => {
    let resolvedCompanyId = companyId;
    setLoading(true);
    setError('');
    try {
      const [planData, accountSubscription] = await Promise.all([
        getSubscriptionPlans(),
        getAccountSubscription(),
      ]);
      let subscriptionData = accountSubscription;
      let source = 'account';

      if (!['active', 'trialing'].includes(accountSubscription?.status)) {
        if (!resolvedCompanyId) {
          try {
            const company = await getMyCompany();
            resolvedCompanyId = String(company?._id || company?.id || '').trim();
            if (resolvedCompanyId) setCompanyId(resolvedCompanyId);
          } catch (_) {}
        }

        if (resolvedCompanyId) {
          const companySubscription = await getCompanySubscription(resolvedCompanyId);
          if (companySubscription && (
            ['active', 'trialing'].includes(companySubscription.status) || !accountSubscription
          )) {
            subscriptionData = companySubscription;
            source = 'company';
          }
        }
      }
      setPlans(planData);
      setSubscription(subscriptionData);
      setSubscriptionSource(source);
      const existingPlan = ['active', 'trialing'].includes(subscriptionData?.status)
        ? subscriptionData?.plan
        : 'growth';
      setSelectedPlan(['starter', 'growth', 'business'].includes(existingPlan) ? existingPlan : 'growth');
      if (subscriptionData?.billingCycle) setBillingCycle(subscriptionData.billingCycle);
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [companyId, copy.loadError, copy.noCompany]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (route?.params?.status === 'success') load();
  }, [route?.params?.status, load]);

  useEffect(() => {
    if (route?.params?.status !== 'success' || !['active', 'trialing'].includes(subscription?.status)) return;
    navigation.reset({ index: 0, routes: [{ name: 'ProHome' }] });
  }, [navigation, route?.params?.status, subscription?.status]);

  const planRows = useMemo(() => {
    const fallback = [
      { key: 'starter', monthlyMinor: 999, yearlyMinor: 9990 },
      { key: 'growth', monthlyMinor: 1999, yearlyMinor: 19990 },
      { key: 'business', monthlyMinor: 3999, yearlyMinor: 39990 },
    ];
    return plans?.plans?.length ? plans.plans : fallback;
  }, [plans]);

  const amountLabel = (plan, cycle = billingCycle) => {
    const minor = cycle === 'yearly' ? plan.yearlyMinor : plan.monthlyMinor;
    const amount = Number(minor || 0) / 100;
    return new Intl.NumberFormat(isFrench ? 'fr-FR' : 'en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(amount);
  };

  const statusLabel = () => {
    if (!subscription?.status || subscription.status === 'inactive') return copy.none;
    if (subscription.cancelAtPeriodEnd) return copy.cancellationScheduled;
    if (subscription.status === 'trialing') return copy.trialing;
    if (subscription.status === 'active') return copy.active;
    if (subscription.status === 'past_due') return copy.pastDue;
    if (subscription.status === 'cancelled') return copy.cancelled;
    return copy.incomplete;
  };

  const startCheckout = async () => {
    if (working) return;
    setWorking(true); setError('');
    try {
      const result = await createAccountSubscriptionCheckout({ plan: selectedPlan, billingCycle });
      if (!result?.url) throw new Error(copy.checkoutError);
      await Linking.openURL(result.url);
    } catch (checkoutError) {
      setError(checkoutError?.response?.data?.error || checkoutError?.message || copy.checkoutError);
    } finally { setWorking(false); }
  };

  const cancelSubscription = () => {
    if (working) return;
    setCancelError('');
    setCancelConfirmationVisible(true);
  };

  const confirmCancellation = async () => {
    if (working) return;
    setWorking(true);
    setCancelError('');
    try {
      const updated = subscriptionSource === 'company'
        ? await cancelCompanySubscription(companyId)
        : await cancelAccountSubscription();
      setSubscription(updated);
      setCancelConfirmationVisible(false);
      setNotice(`${copy.cancelNotice} ${cancellationDateLabel}.`);
    } catch (cancelRequestError) {
      setCancelError(cancelRequestError?.response?.data?.error || cancelRequestError?.message || copy.cancelError);
    } finally {
      setWorking(false);
    }
  };

  const resumeSubscription = async () => {
    if (working) return;
    setWorking(true); setError('');
    try {
      const updated = subscriptionSource === 'company'
        ? await resumeCompanySubscription(companyId)
        : await resumeAccountSubscription();
      setSubscription(updated);
      setNotice(copy.resumeNotice);
    }
    catch (resumeError) { setError(resumeError?.response?.data?.error || resumeError?.message || copy.resumeError); }
    finally { setWorking(false); }
  };

  const hasActiveSubscription = ['active', 'trialing'].includes(subscription?.status);
  const periodDate = subscription?.currentPeriodEnd ? new Date(subscription.currentPeriodEnd).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US') : '';
  const cancellationDate = subscription?.status === 'trialing'
    ? subscription?.trialEndsAt || subscription?.currentPeriodEnd
    : subscription?.currentPeriodEnd;
  const cancellationDateLabel = cancellationDate
    ? new Date(cancellationDate).toLocaleDateString(isFrench ? 'fr-FR' : 'en-US')
    : (isFrench ? 'la fin de la période en cours' : 'the end of the current billing period');
  const subscriptionPlanKey = ['starter', 'growth', 'business'].includes(subscription?.plan) ? subscription.plan : 'growth';
  const subscriptionPlanTitle = subscriptionPlanKey === 'starter' ? copy.starter : subscriptionPlanKey === 'business' ? copy.business : copy.growth;
  const subscriptionPlanRow = planRows.find((plan) => plan.key === subscriptionPlanKey);
  const subscriptionCycle = subscription?.billingCycle === 'yearly' ? 'yearly' : 'monthly';
  const subscriptionAmount = subscriptionPlanRow ? amountLabel(subscriptionPlanRow, subscriptionCycle) : '';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => {
            if (hasActiveSubscription && navigation.canGoBack()) navigation.goBack();
            else navigation.navigate('UserHome');
          }}
          accessibilityRole="button"
          accessibilityLabel={isFrench ? 'Retour' : 'Back'}
          hitSlop={8}
        >
          <ArrowLeft size={20} color={COLORS.ink} />
        </Pressable>
        <View style={styles.headerCopy}><Text style={styles.title}>{copy.title}</Text><Text style={styles.subtitle}>{copy.subtitle}</Text></View>
      </View>

      {loading ? <View style={styles.loader}><ActivityIndicator color={COLORS.violet} /></View> : (
        <ScrollView
          style={{ flex: 1, backgroundColor: COLORS.background }}
          contentContainerStyle={[styles.content, !hasActiveSubscription && styles.contentWithFooter]}
          showsVerticalScrollIndicator={false}
          pointerEvents="auto"
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
        >
          {hasActiveSubscription ? (
            <>
              {notice ? (
                <View style={styles.noticeCard} accessibilityRole="status">
                  <CheckCircle2 size={18} color={COLORS.success} />
                  <Text style={styles.noticeText}>{notice}</Text>
                </View>
              ) : null}
              <View style={styles.statusCard}>
                <View style={[styles.statusIcon, subscription.cancelAtPeriodEnd && styles.statusIconEnding]}>
                  {subscription.cancelAtPeriodEnd
                    ? <CalendarClock size={21} color={COLORS.warning} />
                    : subscription.status === 'trialing'
                      ? <Sparkles size={21} color={COLORS.violet} />
                      : <CheckCircle2 size={21} color={COLORS.success} />}
                </View>
                <View style={styles.statusCopy}>
                  <Text style={styles.statusTitle}>{statusLabel()}</Text>
                  <Text style={styles.statusDetail}>
                    {subscription.cancelAtPeriodEnd
                      ? `${copy.ends}: ${cancellationDateLabel}`
                      : subscription.status === 'trialing' && subscription.trialEndsAt
                        ? `${copy.ends}: ${cancellationDateLabel}`
                        : `${copy.renews}: ${periodDate}`}
                  </Text>
                </View>
                {subscription.cancelAtPeriodEnd ? (
                  <Pressable style={styles.resumeButton} onPress={resumeSubscription} disabled={working} hitSlop={6}><Text style={styles.resumeText}>{working ? copy.resuming : copy.resume}</Text></Pressable>
                ) : (
                  <Pressable style={styles.cancelButton} onPress={cancelSubscription} disabled={working} hitSlop={6}><Text style={styles.cancelText}>{working ? copy.canceling : copy.cancel}</Text></Pressable>
                )}
              </View>
              <Pressable
                style={styles.enterProButton}
                onPress={() => navigation.navigate('ProHome')}
                accessibilityRole="button"
              >
                <Text style={styles.enterProText}>{copy.openPro}</Text>
              </Pressable>
            </>
          ) : null}

          <View style={styles.billingToggle}>
            {['monthly', 'yearly'].map((cycle) => (
              <Pressable key={cycle} style={[styles.billingOption, billingCycle === cycle && styles.billingOptionActive]} onPress={() => setBillingCycle(cycle)} accessibilityRole="button" accessibilityState={{ selected: billingCycle === cycle }} hitSlop={4}>
                <Text style={[styles.billingText, billingCycle === cycle && styles.billingTextActive]}>{cycle === 'monthly' ? copy.monthly : copy.yearly}</Text>
                {cycle === 'yearly' ? <View style={styles.saveBadge}><Text style={styles.saveText} numberOfLines={1}>{copy.save} 17%</Text></View> : null}
              </Pressable>
            ))}
          </View>

          {planRows.map((plan) => {
            const key = plan.key;
            const selected = selectedPlan === key;
            const title = key === 'starter' ? copy.starter : key === 'growth' ? copy.growth : copy.business;
            const features = FEATURES[key] || [];
            const localizedFeatures = isFrench ? (key === 'starter'
              ? ['Créer une entreprise', 'Profil public', 'Services et rendez-vous', 'Messages', 'Annonces sur le Marketplace']
              : key === 'growth' ? ['Créer une entreprise', 'Tout Starter', 'Produits et stock', 'Promotions et coupons', 'Clients', 'Analytique entreprise']
              : ['Créer une entreprise', 'Tout Growth', 'Rôles d’équipe', 'Workflows', 'Documents', 'Commandes de vente', 'Approvisionnement', 'Factures', 'Support prioritaire']) : features;
            return (
              <Pressable
                key={key}
                onPress={() => {
                  // Open the list smoothly instead of jumping.
                  LayoutAnimation.configureNext({
                    duration: 240,
                    create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
                    update: { type: LayoutAnimation.Types.easeInEaseOut },
                    delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
                  });
                  setSelectedPlan(key);
                }}
                style={({ pressed }) => [styles.planCard, selected && styles.planCardSelected, selected && styles.planCardFeatured, pressed && styles.planPressed]}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${title}, ${amountLabel(plan)} ${billingCycle === 'monthly' ? copy.monthly.toLowerCase() : copy.yearly.toLowerCase()}`}
                pointerEvents="auto"
              >
                {key === 'growth' ? (
                  <View style={styles.popularBadge}>
                    <Crown size={13} color="#2B1B0A" />
                    <Text style={styles.popularText}>{isFrench ? 'Populaire' : 'Popular'}</Text>
                  </View>
                ) : null}

                <View style={styles.planHeader}>
                  <View style={styles.planTitleRow}>
                    {key === 'starter' ? <Zap size={18} color={selected ? '#FFFFFF' : COLORS.violet} /> : <ShieldCheck size={18} color={selected ? '#FFFFFF' : COLORS.violet} />}
                    <Text style={[styles.planName, selected && styles.planNameLight]}>{title}</Text>
                  </View>
                </View>

                <View style={styles.priceRow}>
                  <Text style={[styles.price, selected && styles.priceLight]}>{amountLabel(plan)}</Text>
                  <Text style={[styles.pricePeriod, selected && styles.pricePeriodLight]}>{billingCycle === 'monthly' ? (isFrench ? '/ mois' : '/ month') : (isFrench ? '/ an' : '/ year')}</Text>
                </View>

                <Text style={[styles.billedText, selected && styles.billedTextLight]}>
                  {billingCycle === 'monthly' ? (isFrench ? 'Facturé mensuellement' : 'Billed monthly') : (isFrench ? 'Facturé annuellement' : 'Billed yearly')}
                </Text>

                {/* Closed card: name and price only. The list opens when you pick the plan. */}
                {selected ? (
                  <>
                    <View style={[styles.featureDivider, styles.featureDividerLight]} />
                    <Text style={[styles.featureHeading, styles.featureHeadingLight]}>{copy.included}</Text>
                    {localizedFeatures.map((feature) => (
                      <View key={feature} style={styles.featureRow}>
                        <View style={[styles.featureCheck, styles.featureCheckLight]}>
                          <Check size={12} color={COLORS.darkSurface} />
                        </View>
                        <Text style={[styles.featureText, styles.featureTextLight]}>{feature}</Text>
                      </View>
                    ))}
                    {key === 'business' ? (
                      <View style={[styles.allFeaturesRow, styles.allFeaturesRowLight]}>
                        <Crown size={14} color="#FFFFFF" />
                        <Text style={[styles.allFeaturesText, styles.allFeaturesTextLight]}>{copy.allFeatures}</Text>
                      </View>
                    ) : null}
                  </>
                ) : null}
              </Pressable>
            );
          })}

          {error ? <Text style={styles.errorText} accessibilityRole="alert">{error}</Text> : null}
        </ScrollView>
      )}

      {/* Slim footer: the three plans stay visible above it. */}
      {!loading && !hasActiveSubscription ? (
        <View style={styles.checkoutFooter}>
          {/* See-through footer: the plans stay visible behind the button. */}
          <BlurView intensity={32} tint="light" style={StyleSheet.absoluteFill} pointerEvents="none" />
          <View pointerEvents="none" style={styles.footerVeil} />
          <View style={styles.footerCard}>
            <View style={styles.trialRow}>
              <View style={styles.trialIcon}><Sparkles size={14} color={COLORS.violet} /></View>
              <View style={styles.trialCopy}>
                <Text style={styles.trialTitle}>{copy.trial}</Text>
                <Text style={styles.trialDetail} numberOfLines={2}>{copy.trialDetail}</Text>
              </View>
            </View>
            {(() => {
              const selectedPlanRow = planRows.find((plan) => plan.key === selectedPlan);
              const selectedPlanTitle = selectedPlan === 'starter' ? copy.starter : selectedPlan === 'business' ? copy.business : copy.growth;
              const selectedAmount = selectedPlanRow ? amountLabel(selectedPlanRow) : '';
              return selectedAmount ? (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryPlan}>{selectedPlanTitle}</Text>
                  <Text style={styles.summaryText} numberOfLines={1}>
                    {`· ${isFrench ? 'Puis' : 'Then'} ${selectedAmount}${billingCycle === 'monthly' ? (isFrench ? '/mois' : '/month') : (isFrench ? '/an' : '/year')} · ${isFrench ? 'Résiliable à tout moment' : 'Cancel anytime'}`}
                  </Text>
                </View>
              ) : null;
            })()}
          </View>
          <Pressable
            style={({ pressed }) => [styles.nextButtonFloating, pressed && styles.nextButtonPressed]}
            onPress={startCheckout}
            disabled={working}
            accessibilityRole="button"
            hitSlop={8}
            pointerEvents="auto"
          >
            {working ? <ActivityIndicator color="#FFFFFF" /> : <><Text style={styles.nextText}>{copy.subscribe}</Text><ArrowLeft size={17} color="#FFFFFF" style={{ transform: [{ rotate: '180deg' }] }} /></>}
          </Pressable>
        </View>
      ) : null}

      <Modal
        visible={cancelConfirmationVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!working) setCancelConfirmationVisible(false);
        }}
      >
        <View style={styles.cancelModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!working) setCancelConfirmationVisible(false);
            }}
            accessible={false}
            importantForAccessibility="no"
          />
          <View style={styles.cancelModalCard} accessibilityViewIsModal>
            <View style={styles.cancelModalHeader}>
              <View style={styles.cancelModalIcon}><CircleAlert size={22} color={COLORS.danger} /></View>
              <Text style={styles.cancelModalTitle}>{copy.cancelTitle}</Text>
            </View>
            <Text style={styles.cancelModalBody}>
              {subscription?.status === 'trialing' ? copy.cancelTrialBody : copy.cancelBody}
            </Text>
            <View style={styles.cancelDetailsCard}>
              <View style={styles.cancelDetailsTop}>
                <Text style={styles.cancelPlanName}>{subscriptionPlanTitle}</Text>
                {subscriptionAmount ? (
                  <Text style={styles.cancelPlanPrice}>
                    {subscriptionAmount} / {subscriptionCycle === 'yearly' ? copy.yearly.toLowerCase() : copy.monthly.toLowerCase()}
                  </Text>
                ) : null}
              </View>
              <View style={styles.cancelDateRow}>
                <CalendarClock size={17} color={COLORS.violet} />
                <Text style={styles.cancelDateText}>{copy.ends}: {cancellationDateLabel}</Text>
              </View>
            </View>
            {cancelError ? <Text style={styles.cancelModalError} accessibilityRole="alert">{cancelError}</Text> : null}
            <Pressable
              style={({ pressed }) => [styles.cancelKeepButton, pressed && styles.planPressed]}
              onPress={() => setCancelConfirmationVisible(false)}
              disabled={working}
              accessibilityRole="button"
            >
              <Text style={styles.cancelKeepText}>{copy.keep}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.cancelConfirmButton, pressed && styles.planPressed]}
              onPress={confirmCancellation}
              disabled={working}
              accessibilityRole="button"
            >
              {working
                ? <ActivityIndicator size="small" color={COLORS.surface} />
                : <Text style={styles.cancelConfirmText}>{copy.cancelConfirm}</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 },
  backButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  headerCopy: { flex: 1, minWidth: 0 }, title: { color: COLORS.ink, fontSize: 20, lineHeight: 25, fontWeight: '900', letterSpacing: -0.4 }, subtitle: { color: COLORS.muted, fontSize: 11.5, lineHeight: 15, marginTop: 2 },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' }, content: { paddingHorizontal: 16, paddingTop: 0, paddingBottom: 14 },
  contentWithFooter: { paddingBottom: 182 },
  statusCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13, marginBottom: 14, borderRadius: 14, borderWidth: 1, borderColor: '#D8CBEA', backgroundColor: '#FCFBFF' },
  noticeCard: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 12, marginBottom: 10, borderRadius: 12, borderWidth: 1, borderColor: '#B8DFC9', backgroundColor: '#F0FAF4' }, noticeText: { flex: 1, color: '#155D3A', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  enterProButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 14, borderRadius: 12, backgroundColor: COLORS.violet }, enterProText: { color: COLORS.surface, fontSize: 14, fontWeight: '800' },
  statusIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.violetSoft }, statusIconEnding: { backgroundColor: COLORS.amberSoft }, statusCopy: { flex: 1 }, statusTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '900' }, statusDetail: { color: COLORS.muted, fontSize: 11, marginTop: 3 },
  cancelButton: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#FBECEC' }, cancelText: { color: COLORS.danger, fontSize: 11, fontWeight: '800' }, resumeButton: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: COLORS.violetSoft }, resumeText: { color: COLORS.violet, fontSize: 11, fontWeight: '800' },
  billingToggle: { flexDirection: 'row', padding: 4, marginBottom: 10, borderRadius: 999, backgroundColor: COLORS.violetSoft }, billingOption: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, borderRadius: 999, paddingHorizontal: 8 }, billingOptionActive: { backgroundColor: COLORS.ink }, billingText: { color: COLORS.inkSoft, fontSize: 13, fontWeight: '800' }, billingTextActive: { color: COLORS.surface }, saveBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D9C7F1' }, saveText: { color: COLORS.violetDark, fontSize: 9, fontWeight: '900' },
  planCard: { marginBottom: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, shadowColor: COLORS.ink, shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 }, planCardSelected: { borderWidth: 2, borderColor: COLORS.violet }, planCardFeatured: { borderWidth: 2, borderColor: COLORS.violet, backgroundColor: COLORS.darkSurface, shadowColor: COLORS.violet, shadowOpacity: 0.10, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  popularBadge: { position: 'absolute', right: 12, top: 12, minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, borderRadius: 999, backgroundColor: COLORS.violetSoft, borderWidth: 1, borderColor: '#D9C7F1' }, popularText: { color: COLORS.violetDark, fontSize: 9, fontWeight: '900' },
  planHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 92 }, planTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 }, planName: { color: COLORS.ink, fontSize: 16, fontWeight: '900' }, planNameLight: { color: COLORS.surface, fontSize: 18 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 3 }, price: { color: COLORS.ink, fontSize: 22, lineHeight: 27, fontWeight: '900', letterSpacing: -0.6 }, priceLight: { color: '#FFFFFF', fontSize: 24, lineHeight: 29 }, pricePeriod: { color: COLORS.muted, fontSize: 12, marginLeft: 6 }, pricePeriodLight: { color: COLORS.darkMuted, fontSize: 12.5 }, billedText: { color: COLORS.muted, fontSize: 10, marginTop: 1 }, billedTextLight: { color: COLORS.darkMuted, fontSize: 10 },
  featureDivider: { height: 1, backgroundColor: '#ECE8EF', marginTop: 12, marginBottom: 10 }, featureDividerLight: { height: 1, borderStyle: 'dashed', borderWidth: 1, borderColor: COLORS.darkBorder, backgroundColor: 'transparent', marginTop: 12, marginBottom: 10 }, featureHeading: { color: COLORS.ink, fontSize: 11, fontWeight: '900', letterSpacing: 0.4, textTransform: 'uppercase', marginBottom: 8 }, featureHeadingLight: { color: COLORS.surface, fontSize: 11 }, featureRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }, featureCheck: { width: 19, height: 19, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.violetSoft }, featureCheckLight: { backgroundColor: '#FFFFFF' }, featureText: { flex: 1, color: COLORS.inkSoft, fontSize: 12.5, lineHeight: 17 }, featureTextLight: { color: '#F4F1F7', fontSize: 12.5, lineHeight: 17 },

  errorText: { color: COLORS.danger, fontSize: 12, textAlign: 'center', marginVertical: 10 }, nextButton: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 10, borderRadius: 16, backgroundColor: COLORS.violet },
  checkoutFooter: { position: 'absolute', left: 10, right: 10, bottom: 14, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, gap: 8, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)', overflow: 'hidden', backgroundColor: 'transparent' },
  footerVeil: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(255,255,255,0.30)' },
  footerCard: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 14, borderWidth: 1, borderColor: '#EADDF7', backgroundColor: '#F8F3FC' },
  trialRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  trialCopy: { flex: 1, minWidth: 0 },
  trialTitle: { color: COLORS.ink, fontSize: 12, lineHeight: 15, fontWeight: '800' },
  trialDetail: { color: COLORS.muted, fontSize: 10.5, lineHeight: 13, marginTop: 1 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#EADDF7' },
  summaryPlan: { color: COLORS.violet, fontSize: 11, fontWeight: '900' },
  summaryText: { flex: 1, minWidth: 0, color: COLORS.inkSoft, fontSize: 11 },
  nextButtonFloating: { width: '100%', minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, backgroundColor: COLORS.violet, shadowColor: COLORS.violet, shadowOpacity: 0.28, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  nextButtonPressed: { opacity: 0.88, transform: [{ scale: 0.995 }] },
  planPressed: { opacity: 0.94 },
  trialIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.violetSoft },
  allFeaturesRow: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 9, borderRadius: 10, backgroundColor: COLORS.violetSoft },
  allFeaturesRowLight: { backgroundColor: 'rgba(139,47,201,0.18)' },
  allFeaturesText: { color: COLORS.violetDark, fontSize: 11, fontWeight: '900' },
  allFeaturesTextLight: { color: '#FFFFFF' },
  nextText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  cancelModalBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: 'rgba(20,16,24,0.56)' },
  cancelModalCard: { width: '100%', maxWidth: 420, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, shadowColor: COLORS.ink, shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 12 },
  cancelModalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  cancelModalIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#FCE9E8' },
  cancelModalTitle: { flex: 1, color: COLORS.ink, fontSize: 19, lineHeight: 24, fontWeight: '900' },
  cancelModalBody: { color: COLORS.inkSoft, fontSize: 14, lineHeight: 21, marginBottom: 16 },
  cancelDetailsCard: { padding: 13, marginBottom: 14, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.background },
  cancelDetailsTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4, marginBottom: 10 },
  cancelPlanName: { color: COLORS.ink, fontSize: 15, fontWeight: '900' }, cancelPlanPrice: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  cancelDateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 }, cancelDateText: { flex: 1, color: COLORS.inkSoft, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  cancelModalError: { color: COLORS.danger, fontSize: 12, lineHeight: 17, marginBottom: 12 },
  cancelKeepButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 8, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface }, cancelKeepText: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  cancelConfirmButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: COLORS.danger }, cancelConfirmText: { color: COLORS.surface, fontSize: 14, fontWeight: '800' },
});