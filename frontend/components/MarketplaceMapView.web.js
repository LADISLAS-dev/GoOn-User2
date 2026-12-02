import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createElement } from 'react-native-web';
import { API_URL } from '../env';
import { resolveAvatarUri } from '../utils/profileUtils';
import { GOON_DESIGN_TOKENS } from '../constants/designTokens';

function escapeJson(value) {
  return JSON.stringify(value).replace(/[<>&]/g, (character) => ({
    '<': '\\u003c', '>': '\\u003e', '&': '\\u0026',
  })[character]);
}

export default function MarketplaceMapView({ listings = [], region, onSelect, onRegionChange, openListingLabel = 'Open listing', viewerCoordinates = null, viewerLabel = 'Your location', fitMarkers = false, routeCoordinates = [], showBusinessIdentity = false }) {
  const [initialViewer, setInitialViewer] = useState(null);
  const initialPrimaryRef = useRef('');
  const iframeRef = useRef(null);
  const discoveryHtmlRef = useRef(null);
  const mapListings = useMemo(() => listings.filter((listing) => (
    Number.isFinite(listing.coordinates?.latitude)
    && Number.isFinite(listing.coordinates?.longitude)
  )), [listings]);
  const primaryListing = mapListings.find((listing) => listing.isPrimary) || null;
  const primaryKey = String(primaryListing?._id || '');
  const viewer = Number.isFinite(viewerCoordinates?.latitude) && Number.isFinite(viewerCoordinates?.longitude)
    ? viewerCoordinates : null;
  const watchRegionChanges = typeof onRegionChange === 'function';
  const mapPoints = useMemo(() => mapListings.map((listing) => ({
    id: String(listing._id),
    latitude: listing.coordinates.latitude,
    longitude: listing.coordinates.longitude,
    title: String(listing.title || ''),
    category: String(listing.category || ''),
    logo: resolveAvatarUri(listing.logo, API_URL),
    isPrimary: Boolean(listing.isPrimary),
  })), [mapListings]);

  const updateDiscoveryData = () => {
    if (!watchRegionChanges) return;
    iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ type: 'discovery-data', points: mapPoints, viewer }), '*');
  };

  useEffect(() => { updateDiscoveryData(); }, [mapPoints, viewer, watchRegionChanges]);

  useEffect(() => {
    if (!initialViewer && viewer) setInitialViewer(viewer);
  }, [initialViewer, viewer]);

  useEffect(() => {
    if (initialPrimaryRef.current !== primaryKey) {
      initialPrimaryRef.current = primaryKey;
      setInitialViewer(viewer || null);
    }
  }, [primaryKey, viewer]);

  useEffect(() => {
    const handleMessage = (event) => {
      if (watchRegionChanges && event.source !== iframeRef.current?.contentWindow) return;
      const message = String(event.data || '');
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
      const id = message;
      if (!id) return;
      const listing = mapListings.find((item) => String(item._id) === id);
      if (listing) onSelect?.(listing);
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [mapListings, onSelect, onRegionChange, watchRegionChanges]);

  const html = useMemo(() => {
    const points = mapPoints;
    const initialPoints = [];
    if (primaryListing) initialPoints.push([primaryListing.coordinates.latitude, primaryListing.coordinates.longitude]);
    if (initialViewer) initialPoints.push([initialViewer.latitude, initialViewer.longitude]);

    return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>html,body,#map{height:100%;width:100%;margin:0;background:#eef2ee}.leaflet-control-attribution{font-size:9px}.business-marker-icon{background:transparent;border:0}.business-marker{display:flex;align-items:center;justify-content:center;width:42px;height:42px;border:1px solid #e3d1ee;border-radius:50%;background:#fff;box-shadow:0 2px 6px #0003}.business-marker.selected{border:2px solid ${GOON_DESIGN_TOKENS.color.brand}}.business-marker-logo{width:32px;height:32px;border-radius:50%;overflow:hidden;background:#f0e7f7;display:flex;align-items:center;justify-content:center;color:#6a1fa0;font:700 15px sans-serif}.business-marker-logo img{width:100%;height:100%;object-fit:cover}</style></head>
<body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"><\/script><script>
(function(){
  const points=${escapeJson(points)};
  const initialPoints=${escapeJson(initialPoints)};
  const viewer=${escapeJson(viewer)};
  const route=${escapeJson(routeCoordinates.map((point) => [point.latitude, point.longitude]))};
  const map=L.map('map',{zoomControl:true}).setView([${region?.latitude || 0},${region?.longitude || 0}],4);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
  const watchRegion = ${escapeJson(typeof onRegionChange === 'function')};
  const region=${escapeJson(region || null)};
  if(watchRegion && region){map.fitBounds([[region.latitude-region.latitudeDelta/2,region.longitude-region.longitudeDelta/2],[region.latitude+region.latitudeDelta/2,region.longitude+region.longitudeDelta/2]],{animate:false})}
  if(watchRegion){map.on('moveend',function(){const bounds=map.getBounds();const center=map.getCenter();parent.postMessage(JSON.stringify({type:'region',region:{latitude:center.lat,longitude:center.lng,latitudeDelta:bounds.getNorth()-bounds.getSouth(),longitudeDelta:bounds.getEast()-bounds.getWest()}}),'*')})}
  const markerLayer=L.layerGroup().addTo(map);
  const renderPoints=function(nextPoints){markerLayer.clearLayers();nextPoints.forEach(function(point){
    const badge=document.createElement('div');
    badge.className=point.isPrimary?'business-marker selected':'business-marker';
    const logo=document.createElement('div'); logo.className='business-marker-logo'; logo.textContent=(point.title.trim()[0]||'G').toUpperCase();
    if(/^https?:\\/\\//i.test(point.logo||'')){const image=document.createElement('img');image.src=point.logo;image.alt='';image.onerror=function(){image.remove()};logo.appendChild(image)}
    badge.appendChild(logo);
    const options=${showBusinessIdentity ? "{icon:L.divIcon({className:'business-marker-icon',html:badge,iconSize:[42,42],iconAnchor:[21,42]})}" : '{}'};
    const marker=L.marker([point.latitude,point.longitude],options).addTo(markerLayer);
    marker.on('click',function(){parent.postMessage(point.id,'*')});
    if(point.title) marker.bindPopup(point.title+(point.category?' • '+point.category:''));
  })};
  renderPoints(points);
  const viewerLayer=L.layerGroup().addTo(map);
  const renderViewer=function(nextViewer){viewerLayer.clearLayers();if(nextViewer) L.circleMarker([nextViewer.latitude,nextViewer.longitude],{radius:8,color:'#fff',weight:3,fillColor:'#2979d1',fillOpacity:1}).addTo(viewerLayer).bindPopup(${JSON.stringify(viewerLabel)})};
  renderViewer(viewer);
  if(watchRegion){window.addEventListener('message',function(event){if(event.source!==parent)return;try{const payload=JSON.parse(String(event.data));if(payload.type==='discovery-data' && Array.isArray(payload.points)){renderPoints(payload.points);renderViewer(payload.viewer)}}catch(error){}})}
  if(route.length>1) L.polyline(route,{color:'${GOON_DESIGN_TOKENS.color.brand}',weight:5,opacity:.95}).addTo(map);
  if(initialPoints.length>1){const bounds=L.latLngBounds(initialPoints);map.fitBounds(bounds.pad(.22),{maxZoom:14});}
})();
<\/script></body></html>`;
  }, [mapPoints, primaryListing, initialViewer, viewer, region, routeCoordinates, viewerLabel, showBusinessIdentity, openListingLabel, onRegionChange]);

  if (watchRegionChanges && !discoveryHtmlRef.current) discoveryHtmlRef.current = html;

  if (!mapListings.length && typeof onRegionChange !== 'function') {
    return <View style={styles.fallback}><Text style={styles.text}>Map unavailable</Text></View>;
  }

  return createElement('iframe', {
    ref: iframeRef,
    key: primaryKey,
    srcDoc: watchRegionChanges ? discoveryHtmlRef.current : html,
    onLoad: updateDiscoveryData,
    title: 'Business location map',
    style: { width: '100%', height: '100%', border: 0, backgroundColor: '#EEF2EE' },
    allowFullScreen: true,
  });
}

const styles = StyleSheet.create({
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2EE' },
  text: { color: '#526057', fontSize: 13 },
});