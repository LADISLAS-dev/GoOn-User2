import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { ArrowUpRight, BriefcaseBusiness, CalendarDays, Camera, Clock, MapPin, MessageCircle, Package, Tag, Truck } from 'lucide-react-native';
import { getCompanyActivityFeed } from '../services/api';
import { useTheme } from '../context/ThemeContext';

const EVENT_LABELS = {
  BUSINESS_CREATED: { fr: 'Nouvelle entreprise', en: 'New business', icon: BriefcaseBusiness },
  BUSINESS_EVENT_CREATED: { fr: 'Nouvel evenement', en: 'New event', icon: CalendarDays },
  BUSINESS_EVENT_CANCELLED: { fr: 'Evenement annule', en: 'Event cancelled', icon: CalendarDays },
  BUSINESS_LOCATION_CHANGED: { fr: 'Adresse mise à jour', en: 'Address updated', icon: MapPin },
  BUSINESS_HOURS_CHANGED: { fr: 'Horaires mis à jour', en: 'Hours updated', icon: Clock },
  REVIEW_RESPONDED: { fr: 'Réponse à un avis', en: 'Review reply', icon: MessageCircle },
  BUSINESS_MEDIA_UPDATED: { fr: 'Nouvelles photos', en: 'New photos', icon: Camera },
  DELIVERY_ENABLED: { fr: 'Livraison activée', en: 'Delivery enabled', icon: Truck },
  PRODUCT_CREATED: { fr: 'Nouveau produit', en: 'New product', icon: Package },
  PRODUCT_RESTOCKED: { fr: 'Produit de retour', en: 'Back in stock', icon: Package },
  SERVICE_CREATED: { fr: 'Nouveau service', en: 'New service', icon: BriefcaseBusiness },
  PROMOTION_CREATED: { fr: 'Nouvelle promotion', en: 'New promotion', icon: Tag },
};

export function getEntryCopy(entry, isFrench) {
  const labels = EVENT_LABELS[entry?.eventType] || { fr: 'Actualité', en: 'Update', icon: BriefcaseBusiness };
  const snapshot = entry?.snapshot || {};
  let detail = '';

  if (entry?.eventType === 'BUSINESS_CREATED') detail = snapshot.businessName || '';
  if (entry?.eventType === 'BUSINESS_EVENT_CREATED') {
    const date = snapshot.startsAt ? new Date(snapshot.startsAt).toLocaleString(isFrench ? 'fr-FR' : 'en-US') : '';
    detail = [snapshot.title, date, snapshot.venue].filter(Boolean).join(' · ');
  }
  if (entry?.eventType === 'BUSINESS_EVENT_CANCELLED') detail = snapshot.title || '';
  if (entry?.eventType === 'BUSINESS_LOCATION_CHANGED') detail = snapshot.location || '';
  if (entry?.eventType === 'BUSINESS_HOURS_CHANGED') detail = snapshot.openingHours || '';
  if (entry?.eventType === 'REVIEW_RESPONDED') detail = isFrench ? 'Une réponse a été publiée' : 'A reply was posted';
  if (entry?.eventType === 'BUSINESS_MEDIA_UPDATED') {
    const photoCount = Number(snapshot.carouselCount || 0) + Number(snapshot.galleryCount || 0);
    detail = photoCount ? `${photoCount} ${isFrench ? 'photos' : 'photos'}` : '';
  }
  if (entry?.eventType === 'DELIVERY_ENABLED') detail = isFrench ? 'La livraison est disponible' : 'Delivery is available';
  if (entry?.eventType === 'PRODUCT_CREATED' || entry?.eventType === 'PRODUCT_RESTOCKED' || entry?.eventType === 'SERVICE_CREATED') {
    detail = [snapshot.name, snapshot.category].filter(Boolean).join(' · ');
  }
  if (entry?.eventType === 'PROMOTION_CREATED') {
    detail = [snapshot.title, snapshot.discountPercent ? `-${snapshot.discountPercent}%` : ''].filter(Boolean).join(' · ');
  }

  return { title: isFrench ? labels.fr : labels.en, detail, Icon: labels.icon };
}

export function compactActivityEntries(entries) {
  const seen = new Set();
  return (Array.isArray(entries) ? entries : []).filter((entry) => {
    let key = entry?._id ? `id:${entry._id}` : '';
    if (entry?.eventType === 'BUSINESS_LOCATION_CHANGED' || entry?.eventType === 'BUSINESS_HOURS_CHANGED') {
      key = `latest:${entry.eventType}`;
    } else if (entry?.eventType === 'BUSINESS_MEDIA_UPDATED') {
      const date = new Date(entry.eventAt || entry.createdAt);
      if (!Number.isNaN(date.getTime())) key = `media:${date.toISOString().slice(0, 10)}`;
    }
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default function BusinessActivityFeed({ companyId, isFrench = true, accentColor = '#176B55', onOpenLocation, onOpenEvent, palette }) {
  const { colors: themeColors } = useTheme();
  const colors = palette || themeColors;
  const [entries, setEntries] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [isLoading, setIsLoading] = useState(Boolean(companyId));
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const companyVersion = useRef(0);

  useEffect(() => {
    let active = true;
    companyVersion.current += 1;
    setEntries([]);
    setNextCursor(null);
    setIsLoadingMore(false);
    setExpanded(false);
    setLoadMoreError(false);
    setLoadError(false);
    if (!companyId) { setIsLoading(false); return () => { active = false; }; }

    setIsLoading(true);
    getCompanyActivityFeed(companyId, { limit: 8 })
      .then((response) => {
        if (!active) return;
        setEntries(Array.isArray(response?.data) ? response.data : []);
        setNextCursor(response?.nextCursor || null);
      })
      .catch(() => {
        if (active) {
          setEntries([]);
          setNextCursor(null);
          setLoadError(true);
        }
      })
      .finally(() => { if (active) setIsLoading(false); });

    return () => { active = false; companyVersion.current += 1; };
  }, [companyId, retry]);

  const loadMore = async () => {
    if (!nextCursor || isLoadingMore) return;
    const requestVersion = companyVersion.current;
    setIsLoadingMore(true);
    setLoadMoreError(false);
    try {
      const response = await getCompanyActivityFeed(companyId, { limit: 8, cursor: nextCursor });
      if (requestVersion !== companyVersion.current) return;
      setEntries((current) => [...current, ...(Array.isArray(response?.data) ? response.data : [])]);
      setNextCursor(response?.nextCursor || null);
    } catch (_) {
      if (requestVersion === companyVersion.current) setLoadMoreError(true);
    } finally {
      if (requestVersion === companyVersion.current) setIsLoadingMore(false);
    }
  };

  if (!companyId) return null;

  const compactEntries = compactActivityEntries(entries);
  if (!isLoading && !loadError && !compactEntries.length) return null;
  const visibleEntries = expanded ? compactEntries : compactEntries.slice(0, 3);

  return (
    <View style={{ marginHorizontal: 16, marginTop: 16, marginBottom: 28 }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 4 }}>
        {isFrench ? 'Actualités' : 'Recent updates'}
      </Text>
      {isLoading ? <ActivityIndicator size="small" color={accentColor} style={{ marginVertical: 16 }} /> : null}
      {!isLoading && loadError ? (
        <Pressable onPress={() => setRetry((value) => value + 1)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: colors.muted, fontSize: 13 }}>{isFrench ? 'Impossible de charger les actualités.' : 'Unable to load updates.'}</Text>
          <Text style={{ color: accentColor, fontSize: 12, fontWeight: '700', marginTop: 4 }}>{isFrench ? 'Réessayer' : 'Retry'}</Text>
        </Pressable>
      ) : null}
      {visibleEntries.map((entry) => {
        const { title, detail, Icon } = getEntryCopy(entry, isFrench);
        const action = entry.eventType === 'BUSINESS_LOCATION_CHANGED' && onOpenLocation
          ? onOpenLocation
          : entry.eventType === 'BUSINESS_EVENT_CREATED' && entry.entityId && onOpenEvent
            ? () => onOpenEvent(entry)
            : null;
        const eventDate = entry.eventAt || entry.createdAt ? new Date(entry.eventAt || entry.createdAt) : null;
        const dateLabel = eventDate && !Number.isNaN(eventDate.getTime()) ? eventDate.toLocaleDateString(isFrench ? 'fr-FR' : 'en-US') : '';
        return (
          <Pressable key={String(entry._id)} onPress={action || undefined} disabled={!action} accessibilityRole={action ? 'button' : undefined} accessibilityLabel={action ? [title, detail, isFrench ? 'Ouvrir' : 'Open'].filter(Boolean).join(', ') : undefined} style={{ minHeight: 62, flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={{ width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: `${accentColor}18` }}>
              <Icon size={15} color={accentColor} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '800' }}>{title}</Text>
              {detail ? <Text style={{ color: colors.muted, fontSize: 11, marginTop: 3 }} numberOfLines={2}>{detail}</Text> : null}
              {!!dateLabel && <Text style={{ color: colors.muted, fontSize: 10, marginTop: 4 }}>{dateLabel}</Text>}
            </View>
            {action ? <ArrowUpRight size={16} color={colors.muted} /> : null}
          </Pressable>
        );
      })}
      {!expanded && (compactEntries.length > 3 || nextCursor) ? (
        <Pressable onPress={() => { setExpanded(true); if (compactEntries.length <= 3 && nextCursor) loadMore(); }} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: accentColor, fontSize: 12, fontWeight: '800' }}>{isFrench ? 'Voir tout' : 'See all'}</Text>
        </Pressable>
      ) : expanded && nextCursor ? (
        <Pressable onPress={loadMore} disabled={isLoadingMore} accessibilityRole="button" style={{ minHeight: 38, alignItems: 'center', justifyContent: 'center' }}>
          {isLoadingMore
            ? <ActivityIndicator size="small" color={accentColor} />
            : <Text style={{ color: accentColor, fontSize: 12, fontWeight: '800' }}>{loadMoreError ? (isFrench ? 'Réessayer' : 'Retry') : (isFrench ? 'Voir plus' : 'See more')}</Text>}
        </Pressable>
      ) : null}
    </View>
  );
}
