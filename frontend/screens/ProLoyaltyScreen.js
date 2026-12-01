import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Gift } from 'lucide-react-native';
import { useLanguage } from '../context/LanguageContext';
import { getCompanyLoyaltySummary } from '../services/api';

export default function ProLoyaltyScreen({ companyId }) {
  const { activeLanguage } = useLanguage();
  const isFrench = activeLanguage === 'fr';
  const [summary, setSummary] = useState({ memberCount: 0, pointsOutstanding: 0, recentTransactions: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const styles = useMemo(() => createStyles(), []);
  const copy = isFrench
    ? { title: 'Fidélité', subtitle: 'Points crédités après paiement complet : 1 point par unité monétaire majeure.', members: 'Membres', outstanding: 'Points disponibles', recent: 'Derniers gains', empty: 'Aucun point crédité pour le moment.', loadError: 'Impossible de charger le programme fidélité.' }
    : { title: 'Loyalty', subtitle: 'Points are credited after full payment: 1 point per major currency unit.', members: 'Members', outstanding: 'Points available', recent: 'Recent earnings', empty: 'No points credited yet.', loadError: 'Unable to load the loyalty program.' };

  const load = useCallback(async () => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true);
    try {
      setSummary(await getCompanyLoyaltySummary(companyId));
      setError('');
    } catch (loadError) {
      setError(loadError?.response?.data?.error || copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [companyId, copy.loadError]);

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
              <View style={styles.metrics}>
                <View style={styles.metricCard}><Text style={styles.metricValue}>{summary.memberCount || 0}</Text><Text style={styles.metricLabel}>{copy.members}</Text></View>
                <View style={styles.metricCard}><Text style={styles.metricValue}>{summary.pointsOutstanding || 0}</Text><Text style={styles.metricLabel}>{copy.outstanding}</Text></View>
              </View>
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
    </SafeAreaView>
  );
}

function createStyles() {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: '#F5F7F4' },
    header: { padding: 18, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E1E9E2' },
    title: { color: '#202823', fontSize: 22, fontWeight: '800' },
    subtitle: { color: '#68756B', fontSize: 12, lineHeight: 18, marginTop: 4 },
    list: { padding: 14, gap: 8, flexGrow: 1 },
    metrics: { flexDirection: 'row', gap: 9, marginBottom: 8 },
    metricCard: { flex: 1, minHeight: 88, justifyContent: 'center', padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    metricValue: { color: '#176B55', fontSize: 23, fontWeight: '900' },
    metricLabel: { color: '#68756B', fontSize: 11, marginTop: 4 },
    sectionTitle: { color: '#27342B', fontSize: 14, fontWeight: '800', marginTop: 8, marginBottom: 4 },
    transaction: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 9, borderWidth: 1, borderColor: '#E1E9E2', backgroundColor: '#FFFFFF' },
    icon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: '#E8F2ED' },
    transactionCopy: { flex: 1 },
    memberName: { color: '#202823', fontSize: 12, fontWeight: '800' },
    transactionDate: { color: '#68756B', fontSize: 10, marginTop: 3 },
    points: { color: '#176B55', fontSize: 14, fontWeight: '900' },
    empty: { color: '#68756B', textAlign: 'center', marginTop: 22, fontSize: 12 },
    error: { color: '#A83232', margin: 14, fontSize: 12 },
    loader: { marginTop: 40 },
  });
}
