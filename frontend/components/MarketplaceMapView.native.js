import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Callout, Marker, Polyline } from 'react-native-maps';
import { WebView } from 'react-native-webview';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';
import BusinessLogo from './BusinessLogo';

function createOpenStreetMapHtml(listings, region, openListingLabel, viewerCoordinates, initialViewerCoordinates, viewerLabel, routeCoordinates, showBusinessIdentity, watchRegionChanges) {
  const markerData = listings.map((listing) => ({
    id: String(listing._id),
    latitude: Number(listing.coordinates.latitude),
    longitude: Number(listing.coordinates.longitude),
    title: String(listing.title || ''),
    category: String(listing.category || ''),
    logo: resolveAvatarUri(listing.logo, API_URL),
    isPrimary: Boolean(listing.isPrimary),
  }));
  const safeJson = JSON.stringify(markerData).replace(/[<>&]/g, (character) => ({
    '<': '\\u003c',
    '>': '\\u003e',
    '&': '\\u0026',
  })[character]);
  const initialView = JSON.stringify([region.latitude, region.longitude, region.latitudeDelta]);
  const viewerData = JSON.stringify(viewerCoordinates || null);
  const initialViewerData = JSON.stringify(initialViewerCoordinates || null);
  const routeData = JSON.stringify(routeCoordinates.map((point) => [point.latitude, point.longitude]));
  const watchRegionData = JSON.stringify(Boolean(watchRegionChanges));

  return `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#map{height:100%;width:100%;margin:0;background:#eef2ee} .leaflet-control-attribution{font-size:9px} .business-marker-icon{background:transparent;border:0} .business-marker{display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:42px;height:42px;padding:3px;border:1px solid #e3d1ee;border-radius:50%;background:#fff;box-shadow:0 2px 6px #0003;font:700 15px -apple-system,BlinkMacSystemFont,sans-serif;color:#19171d} .business-marker.selected{border:2px solid #8b2fc9} .business-marker-logo{position:relative;display:flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;overflow:hidden;border-radius:50%;background:#f0e7f7;color:#6a1fa0;font-size:15px} .business-marker-logo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#fff}</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(function(){
  const points=${safeJson};
  const view=${initialView};
  const viewer=${viewerData};
  const initialViewer=${initialViewerData};
  const route=${routeData};
  const watchRegion=${watchRegionData};
  const showIdentity=${JSON.stringify(showBusinessIdentity)};
  const map=L.map('map',{zoomControl:true}).setView([view[0],view[1]],Math.max(3,Math.min(15,Math.round(13-Math.log2(Math.max(view[2],0.08))))));
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
  if(watchRegion){map.on('moveend',function(){const bounds=map.getBounds();const center=map.getCenter();window.ReactNativeWebView.postMessage(JSON.stringify({type:'region',region:{latitude:center.lat,longitude:center.lng,latitudeDelta:bounds.getNorth()-bounds.getSouth(),longitudeDelta:bounds.getEast()-bounds.getWest()}}))})}
  points.forEach(function(point){
    const popup=document.createElement('div');
    const title=document.createElement('strong');
    title.textContent=point.title;
    const category=document.createElement('div');
    category.textContent=point.category;
    const button=document.createElement('button');
    button.type='button';
    button.textContent=${JSON.stringify(openListingLabel)};
    button.addEventListener('click',function(){window.ReactNativeWebView.postMessage(point.id)});
    popup.appendChild(title);
    popup.appendChild(category);
    popup.appendChild(button);
    let markerOptions={};
    if(showIdentity){
      const badge=document.createElement('div');
      badge.className=point.isPrimary?'business-marker selected':'business-marker';
      const logo=document.createElement('div');
      logo.className='business-marker-logo';
      logo.textContent=Array.from(point.title.trim())[0]?.toUpperCase() || 'G';
      if(/^https?:\\/\\//i.test(point.logo)){
        const image=document.createElement('img');
        image.src=point.logo;
        image.alt='';
        image.onerror=function(){image.remove()};
        logo.appendChild(image);
      }
      badge.appendChild(logo);
      markerOptions={icon:L.divIcon({className:'business-marker-icon',html:badge,iconSize:[42,42],iconAnchor:[21,42]})};
    }
    L.marker([point.latitude,point.longitude],markerOptions).addTo(map).bindPopup(popup);
  });
  if(viewer){
    L.circleMarker([viewer.latitude,viewer.longitude],{radius:8,color:'#ffffff',weight:3,fillColor:'#2979d1',fillOpacity:1}).addTo(map).bindPopup(${JSON.stringify(viewerLabel)});
  }
  if(route.length>1) L.polyline(route,{color:'${GOON_DESIGN_TOKENS.color.brand}',weight:5,opacity:0.95}).addTo(map);
  const primaryPosition=points.find(function(point){return point.isPrimary});
  const initialPositions=[];
  if(primaryPosition) initialPositions.push([primaryPosition.latitude,primaryPosition.longitude]);
  if(initialViewer) initialPositions.push([initialViewer.latitude,initialViewer.longitude]);
  if(initialPositions.length>1){
    const bounds=L.latLngBounds(initialPositions);
    map.fitBounds(bounds.pad(0.22),{maxZoom:14});
  }
})();
</script>
</body>
</html>`;
}

export default function MarketplaceMapView({ listings = [], region, onSelect, onRegionChange, openListingLabel = 'Open listing', viewerCoordinates = null, viewerLabel = 'Your location', fitMarkers = false, routeCoordinates = [], showBusinessIdentity = false }) {
  const mapRef = useRef(null);
  const didInitialFitRef = useRef(false);
  const primaryKeyRef = useRef('');
  const [readyMapKey, setReadyMapKey] = useState(null);
  const [initialViewer, setInitialViewer] = useState(null);
  const mapListings = useMemo(() => listings.filter((listing) => (
    Number.isFinite(listing.coordinates?.latitude)
    && Number.isFinite(listing.coordinates?.longitude)
  )), [listings]);
  const viewer = Number.isFinite(viewerCoordinates?.latitude) && Number.isFinite(viewerCoordinates?.longitude)
    ? viewerCoordinates : null;
  const primaryListing = mapListings.find((listing) => listing.isPrimary) || null;
  const primaryKey = String(primaryListing?._id || '');
  const watchRegionChanges = typeof onRegionChange === 'function';

  useEffect(() => {
    if (!initialViewer && viewer) setInitialViewer(viewer);
  }, [initialViewer, viewer]);

  useEffect(() => {
    if (primaryKeyRef.current !== primaryKey) {
      primaryKeyRef.current = primaryKey;
      didInitialFitRef.current = false;
      setInitialViewer(viewer || null);
    }
  }, [primaryKey, viewer]);

  const focusCoordinates = useMemo(() => {
    const points = [];
    if (primaryListing?.coordinates) points.push(primaryListing.coordinates);
    if (initialViewer) points.push(initialViewer);
    return points;
  }, [primaryListing, initialViewer]);

  const mapKey = watchRegionChanges ? 'discovery' : JSON.stringify({
    hasRoute: routeCoordinates.length > 1,
    viewer: viewer ? [viewer.latitude, viewer.longitude] : null,
    showBusinessIdentity,
    listings: mapListings.map((listing) => [String(listing._id), listing.coordinates.latitude, listing.coordinates.longitude]),
  });
  const html = useMemo(
    () => createOpenStreetMapHtml(mapListings, region, openListingLabel, viewer, initialViewer, viewerLabel, routeCoordinates, showBusinessIdentity, watchRegionChanges),
    [mapListings, openListingLabel, region, viewer, initialViewer, viewerLabel, routeCoordinates, showBusinessIdentity, watchRegionChanges],
  );

  useEffect(() => {
    if (Platform.OS === 'android' || !fitMarkers || readyMapKey !== mapKey || didInitialFitRef.current) return;
    if (focusCoordinates.length < 2 || focusCoordinates.every((point) => point.latitude === focusCoordinates[0].latitude && point.longitude === focusCoordinates[0].longitude)) return;
    didInitialFitRef.current = true;
    mapRef.current?.fitToCoordinates(focusCoordinates, { edgePadding: { top: 110, right: 70, bottom: 90, left: 70 }, animated: true });
  }, [fitMarkers, focusCoordinates, mapKey, readyMapKey]);

  if (Platform.OS === 'android') {
    return (
      <WebView
        source={{ html }}
        originWhitelist={['*']}
        javaScriptEnabled
        onMessage={(event) => {
          const message = String(event.nativeEvent.data || '');
          try {
            const payload = JSON.parse(message);
            const nextRegion = payload?.type === 'region' ? payload.region : null;
            if (nextRegion && Number.isFinite(nextRegion.latitude) && Number.isFinite(nextRegion.longitude)) {
              onRegionChange?.(nextRegion);
              return;
            }
          } catch (_) {
            // Marker selection messages remain plain listing IDs.
          }
          onSelect?.(mapListings.find((listing) => String(listing._id) === message));
        }}
        style={styles.map}
      />
    );
  }

  return (
    <MapView key={mapKey} ref={mapRef} style={styles.map} initialRegion={region} onMapReady={() => setReadyMapKey(mapKey)} onRegionChangeComplete={onRegionChange}>
      {routeCoordinates.length > 1 ? <Polyline key="route" coordinates={routeCoordinates} strokeColor={GOON_DESIGN_TOKENS.color.brand} strokeWidth={5} /> : null}
      {viewer ? <Marker key="viewer" coordinate={viewer} title={viewerLabel} pinColor="#2979D1" /> : null}
      {mapListings.map((listing) => (
        <Marker
          key={`listing:${String(listing._id)}`}
          coordinate={{ latitude: Number(listing.coordinates.latitude), longitude: Number(listing.coordinates.longitude) }}
          title={listing.title}
          description={listing.location || listing.category}
          onCalloutPress={() => onSelect?.(listing)}
        >
          {showBusinessIdentity ? (
            <View style={[styles.businessMarker, listing.isPrimary && styles.businessMarkerSelected]}>
              <BusinessLogo logo={listing.logo} name={listing.title} size={32} />
            </View>
          ) : null}
          <Callout onPress={() => onSelect?.(listing)}>
            <View style={styles.calloutRow}>
              {showBusinessIdentity ? <BusinessLogo logo={listing.logo} name={listing.title} size={38} /> : null}
              <View style={styles.callout}>
                <Text style={styles.calloutTitle} numberOfLines={2}>{listing.title}</Text>
                {!!(listing.category || listing.location) && <Text style={styles.calloutCategory} numberOfLines={2}>{listing.category || listing.location}</Text>}
                {showBusinessIdentity ? <Text style={styles.calloutAction}>{openListingLabel} ↗</Text> : null}
              </View>
            </View>
          </Callout>
        </Marker>
      ))}
    </MapView>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1 },
  businessMarker: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E3D1EE', borderRadius: 21, backgroundColor: '#FFFFFF', shadowColor: '#000000', shadowOpacity: 0.18, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
  businessMarkerSelected: { borderWidth: 2, borderColor: '#8B2FC9' },
  calloutRow: { width: 230, padding: 6, flexDirection: 'row', alignItems: 'center', gap: 9 },
  callout: { width: 170, padding: 6 },
  calloutTitle: { color: '#202823', fontWeight: '800', fontSize: 13 },
  calloutCategory: { color: '#176B55', fontSize: 11, marginTop: 4 },
  calloutAction: { color: '#6A1FA0', fontSize: 11, fontWeight: '700', marginTop: 5 },
});