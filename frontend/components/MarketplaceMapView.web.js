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

export default function MarketplaceMapView({ listings = [], region, onSelect, openListingLabel = 'Open listing', viewerCoordinates = null, viewerLabel = 'Your location', fitMarkers = false, routeCoordinates = [], showBusinessIdentity = false }) {
  const [initialViewer, setInitialViewer] = useState(null);
  const initialPrimaryRef = useRef('');
  const mapListings = useMemo(() => listings.filter((listing) => (
    Number.isFinite(listing.coordinates?.latitude)
    && Number.isFinite(listing.coordinates?.longitude)
  )), [listings]);
  const primaryListing = mapListings.find((listing) => listing.isPrimary) || null;
  const primaryKey = String(primaryListing?._id || '');
  const viewer = Number.isFinite(viewerCoordinates?.latitude) && Number.isFinite(viewerCoordinates?.longitude)
    ? viewerCoordinates : null;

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
      const id = String(event.data || '');
      if (!id) return;
      const listing = mapListings.find((item) => String(item._id) === id);
      if (listing) onSelect?.(listing);
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [mapListings, onSelect]);

  const html = useMemo(() => {
    const points = mapListings.map((listing) => ({
      id: String(listing._id),
      latitude: listing.coordinates.latitude,
      longitude: listing.coordinates.longitude,
      title: String(listing.title || ''),
      category: String(listing.category || ''),
      logo: resolveAvatarUri(listing.logo, API_URL),
      isPrimary: Boolean(listing.isPrimary),
    }));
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
  points.forEach(function(point){
    const badge=document.createElement('div');
    badge.className=point.isPrimary?'business-marker selected':'business-marker';
    const logo=document.createElement('div'); logo.className='business-marker-logo'; logo.textContent=(point.title.trim()[0]||'G').toUpperCase();
    if(/^https?:\/\//i.test(point.logo||'')){const image=document.createElement('img');image.src=point.logo;image.alt='';image.onerror=function(){image.remove()};logo.appendChild(image)}
    badge.appendChild(logo);
    const options=${showBusinessIdentity ? "{icon:L.divIcon({className:'business-marker-icon',html:badge,iconSize:[42,42],iconAnchor:[21,42]})}" : '{}'};
    const marker=L.marker([point.latitude,point.longitude],options).addTo(map);
    marker.on('click',function(){parent.postMessage(point.id,'*')});
    if(point.title) marker.bindPopup(point.title+(point.category?' • '+point.category:''));
  });
  if(viewer) L.circleMarker([viewer.latitude,viewer.longitude],{radius:8,color:'#fff',weight:3,fillColor:'#2979d1',fillOpacity:1}).addTo(map).bindPopup(${JSON.stringify(viewerLabel)});
  if(route.length>1) L.polyline(route,{color:'${GOON_DESIGN_TOKENS.color.brand}',weight:5,opacity:.95}).addTo(map);
  if(initialPoints.length>1){const bounds=L.latLngBounds(initialPoints);map.fitBounds(bounds.pad(.22),{maxZoom:14});}
})();
<\/script></body></html>`;
  }, [mapListings, primaryListing, initialViewer, viewer, region, routeCoordinates, viewerLabel, showBusinessIdentity, openListingLabel]);

  if (!mapListings.length) {
    return <View style={styles.fallback}><Text style={styles.text}>Map unavailable</Text></View>;
  }

  return createElement('iframe', {
    key: primaryKey,
    srcDoc: html,
    title: 'Business location map',
    style: { width: '100%', height: '100%', border: 0, backgroundColor: '#EEF2EE' },
    allowFullScreen: true,
  });
}

const styles = StyleSheet.create({
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF2EE' },
  text: { color: '#526057', fontSize: 13 },
});