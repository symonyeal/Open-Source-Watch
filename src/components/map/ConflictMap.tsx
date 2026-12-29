'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useConflictFeed } from '@/lib/hooks';
import { useConflict } from '@/lib/conflicts/context';
import type { ColorMatchRule } from '@/lib/conflicts';
import { esc } from '@/lib/escapeHtml';
import type { FlightData, NavalData, AlertData, DroneData } from '@/lib/types/api';
import { useMonitor } from '@/components/shell/data';
import { jitter, tagStyle, TAG_STYLE } from '@/lib/tags';
import { useGnssLayer } from './gnssLayer';

let L: typeof import('leaflet') | null = null;

interface MapProps {
  className?: string;
}

// === HELPERS (conflict data comes from config via useConflict) ===

function getFlightColor(origin: string, rules: ColorMatchRule[]): string {
  for (const rule of rules) {
    if (origin.includes(rule.match)) return rule.color;
  }
  return '#ffaa00';
}

function animateMarker(marker: L.Marker, targetLat: number, targetLon: number, duration: number) {
  const start = marker.getLatLng();
  const startTime = performance.now();
  const dlat = targetLat - start.lat;
  const dlon = targetLon - start.lng;
  if (Math.abs(dlat) < 0.001 && Math.abs(dlon) < 0.001) return;
  function step(now: number) {
    const t = Math.min((now - startTime) / duration, 1);
    const ease = 1 - Math.pow(1 - t, 3);
    marker.setLatLng([start.lat + dlat * ease, start.lng + dlon * ease]);
    if (t < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

// Draw an animated arc between two points (missile trajectory) — loops until cancelled
function drawMissileArc(map: L.Map, from: [number, number], to: [number, number], color: string, layerGroup: L.LayerGroup): () => void {
  if (!L) return () => {};
  const points: [number, number][] = [];
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const lat = from[0] + (to[0] - from[0]) * t;
    const lon = from[1] + (to[1] - from[1]) * t;
    const arcHeight = Math.sin(t * Math.PI) * 3;
    points.push([lat + arcHeight, lon]);
  }

  let cancelled = false;

  const polyline = L.polyline([], {
    color,
    weight: 2,
    opacity: 0.8,
    dashArray: '6, 4',
    className: 'missile-arc',
  }).addTo(layerGroup);

  const warhead = L.circleMarker(from, {
    radius: 4, color, fillColor: color, fillOpacity: 1, weight: 0,
  }).addTo(layerGroup);

  function animateLoop() {
    if (cancelled) return;
    let currentStep = 0;

    function step() {
      if (cancelled) return;
      if (currentStep >= points.length) {
        // Impact flash
        const impact = L!.circleMarker(to, {
          radius: 15, color: '#ff3366', fillColor: '#ff3366', fillOpacity: 0.6, weight: 2,
          className: 'alert-flash',
        }).addTo(layerGroup);
        setTimeout(() => { try { layerGroup.removeLayer(impact); } catch {} }, 2000);

        // Reset and loop after a pause
        setTimeout(() => {
          if (cancelled) return;
          polyline.setLatLngs([]);
          warhead.setLatLng(from);
          animateLoop();
        }, 3000);
        return;
      }
      polyline.setLatLngs(points.slice(0, currentStep + 1));
      warhead.setLatLng(points[currentStep]);
      currentStep++;
      setTimeout(step, 50);
    }
    step();
  }
  animateLoop();

  // Return cancel function
  return () => {
    cancelled = true;
    try {
      layerGroup.removeLayer(polyline);
      layerGroup.removeLayer(warhead);
    } catch {}
  };
}

// Geocode a strike — ONLY match specific locations, not generic country names.
// This prevents "Iran war: day 22" from placing a random pin on the map.
// targets/strikeLocations come from the active conflict config.
function geocodeStrike(
  description: string,
  location: string,
  targets: [string, string][],
  strikeLocations: Record<string, [number, number]>,
): { coords: [number, number]; place: string } | null {
  const text = `${description} ${location}`.toLowerCase();

  // Also require a strike-indicating word to avoid matching city mentions in non-strike articles
  const strikeWords = ['strike', 'struck', 'hit', 'attack', 'bomb', 'missile', 'rocket',
    'drone', 'target', 'destroy', 'intercept', 'fire', 'launch', 'blast', 'explosion',
    'damage', 'killed', 'wounded', 'casualties', 'impact'];
  const hasStrikeWord = strikeWords.some(w => text.includes(w));
  if (!hasStrikeWord) return null;

  for (const [key, place] of targets) {
    if (text.includes(key) && strikeLocations[key]) {
      return { coords: strikeLocations[key], place };
    }
  }

  return null;
}

export default function ConflictMap({ className }: MapProps) {
  const { config } = useConflict();
  const cfg = config.client;
  const [mounted, setMounted] = useState(false);
  const mapRef = useRef<L.Map | null>(null);

  // Layer groups
  const cityLayerRef = useRef<L.LayerGroup | null>(null);
  const airLayerRef = useRef<L.LayerGroup | null>(null);
  const navalLayerRef = useRef<L.LayerGroup | null>(null);
  const alertLayerRef = useRef<L.LayerGroup | null>(null);
  const strikeLayerRef = useRef<L.LayerGroup | null>(null);
  const rangeLayerRef = useRef<L.LayerGroup | null>(null);
  const toolLayerRef = useRef<L.LayerGroup | null>(null);
  const droneLayerRef = useRef<L.LayerGroup | null>(null);

  // Marker tracking
  const airMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const navalMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const droneMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const droneTrailsRef = useRef<Map<string, L.Polyline>>(new Map());
  const citiesDrawnRef = useRef(false);
  const highlightRef = useRef<L.CircleMarker | null>(null);

  // Flight trail tracking: icao24 -> array of past positions
  const flightTrailsRef = useRef<Map<string, [number, number][]>>(new Map());
  const activeTrailRef = useRef<{ id: string; polyline: L.Polyline } | null>(null);

  // Distance measurement
  const [measureMode, setMeasureMode] = useState(false);
  const measurePointsRef = useRef<L.LatLng[]>([]);
  const measureLayerRef = useRef<L.LayerGroup | null>(null);

  // Range rings toggle
  const [showRangeRings, setShowRangeRings] = useState(false);

  // Previous alert status for detecting new alerts
  const prevAlertStatusRef = useRef<string>('CLEAR');
  const arcCancellersRef = useRef<(() => void)[]>([]);

  // Data feeds (conflict-aware — append ?conflict= automatically)
  const { data: flights } = useConflictFeed<FlightData>('/api/flights', 180000);
  const { data: naval } = useConflictFeed<NavalData>('/api/ships', 300000);
  const { data: alerts } = useConflictFeed<AlertData>('/api/alerts', 15000);
  // Story markers come from the monitor's one event list, so map and drawer agree.
  const { shown, selected, select, sensors, window: hours, day } = useMonitor();
  const strikeMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const [pins, setPins] = useState(0);
  // Open on wide screens; on phones the card would cover most of the map.
  const [cardOpen, setCardOpen] = useState(() => window.innerWidth >= 640);
  const { data: droneData } = useConflictFeed<DroneData>('/api/drones', 20000);

  const [showMilAir, setShowMilAir] = useState(true);
  const [showNaval, setShowNaval] = useState(true);
  const [showCities, setShowCities] = useState(true);
  const [showStrikes, setShowStrikes] = useState(true);
  const [showGnss, setShowGnss] = useState(true);   // Open-Source-Watch

  useEffect(() => {
    import('leaflet').then(leaflet => { L = leaflet; setMounted(true); });
  }, []);

  // Initialize map
  useEffect(() => {
    if (!mounted || !L) return;
    const container = document.getElementById('conflict-map');
    if (!container || mapRef.current) return;

    const map = L.map('conflict-map', {
      center: cfg.mapCenter, zoom: cfg.mapZoom, zoomControl: false,
    });
    map.attributionControl.setPrefix(false);

    // CARTO's free basemap now returns an "API key required" tile; Esri's Dark Gray
    // Canvas needs no key, with attribution shown on the map.
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16, attribution: 'Esri, HERE, Garmin, © OpenStreetMap contributors',
    }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    cityLayerRef.current = L.layerGroup().addTo(map);
    airLayerRef.current = L.layerGroup().addTo(map);
    navalLayerRef.current = L.layerGroup().addTo(map);
    alertLayerRef.current = L.layerGroup().addTo(map);
    strikeLayerRef.current = L.layerGroup().addTo(map);
    rangeLayerRef.current = L.layerGroup().addTo(map);
    toolLayerRef.current = L.layerGroup().addTo(map);
    droneLayerRef.current = L.layerGroup().addTo(map);
    measureLayerRef.current = L.layerGroup().addTo(map);

    // Keep the regional view clear of the Layers card (w-52 at the top left) when it starts open.
    if (window.innerWidth >= 640) map.panBy([-108, 0], { animate: false });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      cityLayerRef.current = null;
      airLayerRef.current = null;
      navalLayerRef.current = null;
      alertLayerRef.current = null;
      strikeLayerRef.current = null;
      rangeLayerRef.current = null;
      toolLayerRef.current = null;
      droneLayerRef.current = null;
      measureLayerRef.current = null;
      airMarkersRef.current.clear();
      navalMarkersRef.current.clear();
      droneMarkersRef.current.clear();
      droneTrailsRef.current.clear();
      citiesDrawnRef.current = false;
      flightTrailsRef.current.clear();
    };
  }, [mounted]);

  // Open-Source-Watch: after the map exists (effects run in declaration order).
  const gnssCells = useGnssLayer(mapRef, mounted, showGnss);

  // === COUNTRY BORDERS OVERLAY ===
  // The dark basemap draws political borders very faintly; add a crisp
  // admin-0 boundary-lines overlay (Natural Earth) so country borders stand out.
  useEffect(() => {
    if (!L || !mapRef.current) return;
    let layer: L.GeoJSON | null = null;
    let cancelled = false;
    fetch('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_boundary_lines_land.geojson')
      .then(r => (r.ok ? r.json() : null))
      .then(geo => {
        if (cancelled || !geo || !L || !mapRef.current) return;
        layer = L.geoJSON(geo, {
          style: { color: '#5578a8', weight: 1, opacity: 0.55, fill: false },
          interactive: false,
        });
        layer.addTo(mapRef.current);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (layer && mapRef.current) { try { mapRef.current.removeLayer(layer); } catch {} }
    };
  }, [mounted]);

  // === DISTANCE MEASUREMENT TOOL ===
  useEffect(() => {
    if (!L || !mapRef.current || !measureLayerRef.current) return;
    const map = mapRef.current;

    if (!measureMode) {
      measurePointsRef.current = [];
      measureLayerRef.current.clearLayers();
      map.getContainer().style.cursor = '';
      return;
    }

    map.getContainer().style.cursor = 'crosshair';

    const onClick = (e: L.LeafletMouseEvent) => {
      if (!measureMode || !L || !measureLayerRef.current) return;

      measurePointsRef.current.push(e.latlng);
      const pts = measurePointsRef.current;

      // Add point marker
      L.circleMarker(e.latlng, {
        radius: 5, color: '#ffaa00', fillColor: '#ffaa00', fillOpacity: 1, weight: 0,
      }).addTo(measureLayerRef.current);

      if (pts.length === 2) {
        const dist = pts[0].distanceTo(pts[1]);
        const distKm = (dist / 1000).toFixed(1);
        const distMi = (dist / 1609.34).toFixed(1);
        const distNm = (dist / 1852).toFixed(1);

        // Draw line
        L.polyline([pts[0], pts[1]], {
          color: '#ffaa00', weight: 2, dashArray: '8, 6', opacity: 0.8,
        }).addTo(measureLayerRef.current);

        // Distance label at midpoint
        const midLat = (pts[0].lat + pts[1].lat) / 2;
        const midLng = (pts[0].lng + pts[1].lng) / 2;
        L.marker([midLat, midLng], {
          icon: L.divIcon({
            className: 'measure-label',
            html: `<div style="background:rgba(10,14,23,0.9);border:1px solid #ffaa00;padding:3px 6px;border-radius:3px;color:#ffaa00;font-family:monospace;font-size:10px;white-space:nowrap;">
              ${distKm} km | ${distMi} mi | ${distNm} nm
            </div>`,
            iconAnchor: [60, 12],
          }),
        }).addTo(measureLayerRef.current);

        // Reset for next measurement
        measurePointsRef.current = [];
      }
    };

    map.on('click', onClick);
    return () => { map.off('click', onClick); };
  }, [measureMode]);

  // === FOCUS events from panels ===
  useEffect(() => {
    if (!L || !mapRef.current) return;
    const handleFocus = (e: Event) => {
      const { id, lat, lon, type } = (e as CustomEvent).detail;
      const map = mapRef.current;
      if (!map || !L) return;

      map.flyTo([lat, lon], 8, { duration: 1.2 });

      if (highlightRef.current) { map.removeLayer(highlightRef.current); highlightRef.current = null; }

      const color = type === 'ship' ? '#00d4ff' : '#00aaff';
      const highlight = L.circleMarker([lat, lon], {
        radius: 20, color, fillColor: color, fillOpacity: 0.15, weight: 2, dashArray: '4, 4', className: 'highlight-pulse',
      });
      highlight.addTo(map);
      highlightRef.current = highlight;

      const markersMap = type === 'aircraft' ? airMarkersRef.current : navalMarkersRef.current;
      const marker = markersMap.get(id);
      if (marker) marker.openPopup();

      setTimeout(() => {
        if (highlightRef.current === highlight && map) { map.removeLayer(highlight); highlightRef.current = null; }
      }, 8000);
    };

    window.addEventListener('map-focus', handleFocus);
    return () => window.removeEventListener('map-focus', handleFocus);
  }, [mounted]);

  // === CITIES — track markers for dynamic popups ===
  const cityMarkersRef = useRef<Map<string, L.CircleMarker>>(new Map());

  useEffect(() => {
    if (!L || !cityLayerRef.current || citiesDrawnRef.current) return;
    cfg.cities.forEach(city => {
      const size = city.capital ? 5 : 3;
      const color = cfg.cityColors[city.country] || cfg.cityColors.default || '#999999';
      const marker = L!.circleMarker([city.lat, city.lon], { radius: size, color, fillColor: color, fillOpacity: 0.6, weight: 1 });
      marker.bindTooltip(esc(city.name), { permanent: city.capital, direction: 'right', offset: [8, 0], className: 'city-label' });
      marker.bindPopup(''); // Will be set dynamically on click
      cityLayerRef.current!.addLayer(marker);
      // A layer with a popup takes keyboard focus; give the focus stop a name.
      marker.getElement()?.setAttribute('aria-label', `${city.name}: reports naming it`);
      cityMarkersRef.current.set(city.name, marker);
    });
    citiesDrawnRef.current = true;
  }, [mounted]);

  // Permanent city labels, in config order: each takes the right side, else the left;
  // a label that collides on both sides is hidden (the marker and its popup remain).
  useEffect(() => {
    const map = mapRef.current;
    if (!L || !map) return;
    const place = () => {
      const kept: DOMRect[] = [];
      const hit = (r: DOMRect) => kept.some(k => r.left < k.right + 2 && r.right + 2 > k.left && r.top < k.bottom && r.bottom > k.top);
      cityMarkersRef.current.forEach(marker => {
        const t = marker.getTooltip();
        const el = t?.getElement();
        if (!t || !el || !t.options.permanent) return;
        el.style.visibility = '';
        for (const [direction, dx] of [['right', 8], ['left', -8]] as const) {
          t.options.direction = direction;
          t.options.offset = L!.point(dx, 0);
          t.update();
          const r = el.getBoundingClientRect();
          if (!hit(r)) { kept.push(r); return; }
        }
        el.style.visibility = 'hidden';
      });
    };
    const id = window.setTimeout(place, 0);
    map.on('zoomend moveend', place);
    return () => { window.clearTimeout(id); map.off('zoomend moveend', place); };
  }, [mounted, showCities]);

  // Update city popups when conflict/alert data changes
  useEffect(() => {
    if (!cityMarkersRef.current.size) return;

    cfg.cities.forEach(city => {
      const marker = cityMarkersRef.current.get(city.name);
      if (!marker) return;

      // Find recent strikes mentioning this city/country
      const cityKey = city.name.toLowerCase();
      const countryKey = city.country.toLowerCase();
      const recentStrikes = shown
        .filter(e => {
          const text = `${e.title} ${e.place}`.toLowerCase();
          return text.includes(cityKey) || text.includes(countryKey);
        })
        .slice(0, 3);

      // Find active alerts for this city (Israeli cities only)
      const activeAlerts: string[] = [];
      if (alerts?.status === 'ACTIVE') {
        alerts.alerts.forEach(a => {
          a.locations.forEach(loc => {
            if (loc.toLowerCase().trim() === cityKey) {
              activeAlerts.push(`${esc(a.type)}: ${esc(a.threat)}`);
            }
          });
        });
      }

      // Build popup HTML
      let html = `<div style="font-family:monospace;font-size:11px;color:#000;min-width:220px;max-width:300px;max-height:250px;overflow-y:auto;">`;
      html += `<strong style="font-size:13px;">${esc(city.name)}</strong><br/>`;
      html += `<span style="color:#666;">${esc(city.country)}${city.capital ? ' (Capital)' : ''}</span>`;

      if (activeAlerts.length > 0) {
        html += `<div style="margin-top:6px;padding:4px 6px;background:#fff0f0;border:1px solid #ff3366;border-radius:3px;">`;
        html += `<strong style="color:#ff3366;">ACTIVE ALERTS</strong><br/>`;
        activeAlerts.forEach(a => { html += `<span style="color:#cc0000;font-size:10px;">${a}</span><br/>`; });
        html += `</div>`;
      }

      if (recentStrikes.length > 0) {
        html += `<div style="margin-top:6px;border-top:1px solid #ddd;padding-top:4px;">`;
        html += `<strong style="color:#ff6600;font-size:10px;">RECENT EVENTS</strong><br/>`;
        recentStrikes.forEach(s => {
          const timeStr = new Date(s.t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          html += `<div style="margin:2px 0;font-size:10px;">`;
          html += `<span style="color:${tagStyle(s.tags[0]).color};font-weight:bold;">${esc(s.tags[0].toLowerCase())}</span> `;
          html += `${esc(s.title.substring(0, 80))}${s.title.length > 80 ? '...' : ''}`;
          html += `<br/><span style="color:#999;font-size:9px;">${esc(s.sources.join(', '))} • ${timeStr}</span>`;
          html += `</div>`;
        });
        html += `</div>`;
      }

      if (recentStrikes.length === 0 && activeAlerts.length === 0) {
        html += `<div style="margin-top:4px;color:#999;font-size:10px;">No stories in the selected window</div>`;
      }

      html += `</div>`;
      marker.setPopupContent(html);
    });
  }, [mounted, shown, alerts]);

  // City/air/naval visibility toggles
  useEffect(() => { if (mapRef.current && cityLayerRef.current) { showCities ? mapRef.current.addLayer(cityLayerRef.current) : mapRef.current.removeLayer(cityLayerRef.current); } }, [showCities]);
  useEffect(() => { if (mapRef.current && airLayerRef.current) { showMilAir ? mapRef.current.addLayer(airLayerRef.current) : mapRef.current.removeLayer(airLayerRef.current); } }, [showMilAir]);
  useEffect(() => { if (mapRef.current && navalLayerRef.current) { showNaval ? mapRef.current.addLayer(navalLayerRef.current) : mapRef.current.removeLayer(navalLayerRef.current); } }, [showNaval]);
  useEffect(() => { if (mapRef.current && strikeLayerRef.current) { showStrikes ? mapRef.current.addLayer(strikeLayerRef.current) : mapRef.current.removeLayer(strikeLayerRef.current); } }, [showStrikes]);

  // === AIRCRAFT with trail tracking ===
  const showTrailForAircraft = useCallback((icao24: string) => {
    if (!L || !mapRef.current || !toolLayerRef.current) return;

    // Remove existing trail
    if (activeTrailRef.current) {
      try { toolLayerRef.current.removeLayer(activeTrailRef.current.polyline); } catch {}
      activeTrailRef.current = null;
    }

    const trail = flightTrailsRef.current.get(icao24);
    if (!trail || trail.length < 2) return;

    const color = '#00aaff';
    const polyline = L.polyline(trail, {
      color, weight: 1.5, opacity: 0.6, dashArray: '4, 4',
    }).addTo(toolLayerRef.current);

    activeTrailRef.current = { id: icao24, polyline };
  }, []);

  const hideTrail = useCallback(() => {
    if (activeTrailRef.current && toolLayerRef.current) {
      try { toolLayerRef.current.removeLayer(activeTrailRef.current.polyline); } catch {}
      activeTrailRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!L || !airLayerRef.current || !flights?.flights) return;

    const currentIds = new Set<string>();

    flights.flights.forEach(f => {
      const id = f.icao24;
      currentIds.add(id);
      const color = getFlightColor(f.origin, cfg.flightColors);

      // Record position for trail
      if (!flightTrailsRef.current.has(id)) flightTrailsRef.current.set(id, []);
      const trail = flightTrailsRef.current.get(id)!;
      const lastPos = trail[trail.length - 1];
      if (!lastPos || Math.abs(lastPos[0] - f.lat) > 0.001 || Math.abs(lastPos[1] - f.lon) > 0.001) {
        trail.push([f.lat, f.lon]);
        if (trail.length > 100) trail.shift(); // Keep last 100 positions
      }

      // Update active trail polyline if this aircraft is selected
      if (activeTrailRef.current?.id === id) {
        showTrailForAircraft(id);
      }

      const existing = airMarkersRef.current.get(id);
      const popupContent = `
        <div style="font-family:monospace;font-size:11px;color:#000;min-width:180px;">
          <strong style="color:${esc(color)}">${esc(f.callsign || f.icao24)}</strong><br/>
          <strong>${esc(f.type)}</strong><br/>
          ${f.aircraftType ? `Platform: ${esc(f.aircraftType)}${f.registration ? ` (${esc(f.registration)})` : ''}<br/>` : ''}
          Origin: ${esc(f.origin)}<br/>
          Alt: ${esc(f.altitude?.toLocaleString())} ft<br/>
          Speed: ${esc(f.speed)} kts | Hdg: ${esc(f.heading)}°
          ${f.squawk ? `<br/>Squawk: ${esc(f.squawk)}` : ''}
          <br/><em style="color:#666;font-size:9px;">Click to show flight trail</em>
        </div>
      `;

      if (existing) {
        animateMarker(existing, f.lat, f.lon, 2000);
        existing.setIcon(L!.divIcon({
          className: 'mil-aircraft-marker',
          html: `<div style="font-size:14px;transform:rotate(${Number(f.heading) || 0}deg);filter:drop-shadow(0 0 4px ${esc(color)});color:${esc(color)};line-height:1;transition:transform 2s ease-out;">✈</div>`,
          iconSize: [18, 18], iconAnchor: [9, 9],
        }));
        existing.setPopupContent(popupContent);
      } else {
        const marker = L!.marker([f.lat, f.lon], {
          icon: L!.divIcon({
            className: 'mil-aircraft-marker',
            html: `<div style="font-size:14px;transform:rotate(${Number(f.heading) || 0}deg);filter:drop-shadow(0 0 4px ${esc(color)});color:${esc(color)};line-height:1;transition:transform 2s ease-out;">✈</div>`,
            iconSize: [18, 18], iconAnchor: [9, 9],
          }),
        });
        marker.bindPopup(popupContent);
        marker.bindTooltip(esc(f.callsign || f.icao24), { direction: 'top', offset: [0, -10], className: 'aircraft-label' });

        // Click to show trail, close to hide
        marker.on('click', () => showTrailForAircraft(id));
        marker.on('popupclose', () => hideTrail());

        airLayerRef.current!.addLayer(marker);
        airMarkersRef.current.set(id, marker);
      }
    });

    // Remove gone aircraft
    airMarkersRef.current.forEach((marker, id) => {
      if (!currentIds.has(id)) {
        airLayerRef.current!.removeLayer(marker);
        airMarkersRef.current.delete(id);
        flightTrailsRef.current.delete(id);
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, flights, showTrailForAircraft, hideTrail]);

  // === NAVAL ===
  useEffect(() => {
    if (!L || !navalLayerRef.current || !naval?.ships) return;
    const currentNames = new Set<string>();
    naval.ships.forEach(ship => {
      const id = ship.name;
      currentNames.add(id);
      const color = cfg.navyColors[ship.navy] || '#888888';
      const isSub = ship.type.toLowerCase().includes('submarine');
      const existing = navalMarkersRef.current.get(id);
      if (existing) {
        animateMarker(existing, ship.lat, ship.lon, 3000);
      } else {
        const marker = L!.marker([ship.lat, ship.lon], {
          icon: L!.divIcon({
            className: 'naval-marker',
            html: `<div style="font-size:${isSub ? '10px' : '13px'};filter:drop-shadow(0 0 4px ${esc(color)});color:${esc(color)};line-height:1;">${isSub ? '▼' : '⛴'}</div>`,
            iconSize: [16, 16], iconAnchor: [8, 8],
          }),
        });
        marker.bindPopup(`
          <div style="font-family:monospace;font-size:11px;color:#000;min-width:180px;">
            <strong style="color:${esc(color)}">${esc(ship.name)}</strong><br/>
            ${esc(ship.hull)} &bull; ${esc(ship.class)}<br/>Type: ${esc(ship.type)}<br/>Navy: ${esc(ship.navy)}<br/>
            Status: ${esc(ship.status)}<br/>Region: ${esc(ship.region)}${ship.group ? `<br/>Group: ${esc(ship.group)}` : ''}
          </div>
        `);
        marker.bindTooltip(esc(ship.name), { direction: 'top', offset: [0, -8], className: 'naval-label' });
        navalLayerRef.current!.addLayer(marker);
        navalMarkersRef.current.set(id, marker);
      }
    });
    navalMarkersRef.current.forEach((marker, id) => {
      if (!currentNames.has(id)) { navalLayerRef.current!.removeLayer(marker); navalMarkersRef.current.delete(id); }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, naval]);

  // === LIVE DRONE / MISSILE TRACKS (Neptun) — always on, drones + missiles together ===
  useEffect(() => {
    if (!L || !droneLayerRef.current) return;
    const drones = droneData?.drones || [];
    const currentIds = new Set<string>();

    drones.forEach(d => {
      currentIds.add(d.id);
      const timeStr = new Date(d.time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      const popupHtml = `
        <div style="font-family:monospace;font-size:11px;color:#000;min-width:200px;max-width:280px;">
          <strong style="color:${esc(d.color)};font-size:12px;">${esc(d.label)}${d.count > 1 ? ` ×${esc(d.count)}` : ''}</strong><br/>
          ${d.place ? `<span style="color:#333;">→ ${esc(d.place)}</span><br/>` : ''}
          <span style="color:#555;">Heading ${esc(d.heading)}° • Confidence ${esc(d.confidence)}%</span>
          ${d.text ? `<div style="margin:4px 0;line-height:1.35;">${esc(d.text)}</div>` : ''}
          <em style="color:#888;font-size:9px;">Neptun • ${timeStr}</em>
        </div>`;
      const iconHtml = `<div style="width:20px;height:20px;position:relative;">
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;transform:rotate(${Number(d.heading) || 0}deg);color:${esc(d.color)};font-size:15px;line-height:1;filter:drop-shadow(0 0 5px ${esc(d.color)});">▲</div>
      </div>`;

      // Movement trail
      if (d.trail.length >= 2) {
        const existingTrail = droneTrailsRef.current.get(d.id);
        if (existingTrail) {
          existingTrail.setLatLngs(d.trail);
        } else {
          const pl = L!.polyline(d.trail, { color: d.color, weight: 1.5, opacity: 0.5, dashArray: '3, 4' }).addTo(droneLayerRef.current!);
          droneTrailsRef.current.set(d.id, pl);
        }
      }

      const existing = droneMarkersRef.current.get(d.id);
      if (existing) {
        animateMarker(existing, d.lat, d.lng, 2000);
        existing.setIcon(L!.divIcon({ className: 'drone-marker', html: iconHtml, iconSize: [20, 20], iconAnchor: [10, 10] }));
        existing.setPopupContent(popupHtml);
      } else {
        const marker = L!.marker([d.lat, d.lng], {
          icon: L!.divIcon({ className: 'drone-marker', html: iconHtml, iconSize: [20, 20], iconAnchor: [10, 10] }),
        });
        marker.bindPopup(popupHtml);
        marker.bindTooltip(`${esc(d.label)}${d.place ? ` → ${esc(d.place)}` : ''}`, { direction: 'top', offset: [0, -8], className: 'drone-label' });
        droneLayerRef.current!.addLayer(marker);
        droneMarkersRef.current.set(d.id, marker);
      }
    });

    // Remove tracks that are no longer active
    droneMarkersRef.current.forEach((marker, id) => {
      if (!currentIds.has(id)) {
        droneLayerRef.current!.removeLayer(marker);
        droneMarkersRef.current.delete(id);
      }
    });
    droneTrailsRef.current.forEach((pl, id) => {
      if (!currentIds.has(id)) {
        droneLayerRef.current!.removeLayer(pl);
        droneTrailsRef.current.delete(id);
      }
    });
  }, [mounted, droneData]);

  // === ALERTS with missile arcs ===
  useEffect(() => {
    if (!L || !alertLayerRef.current || !mapRef.current) return;

    // Only clear layers when transitioning states, not on every poll
    // This prevents missile arcs from being wiped after 5 seconds
    const wasActive = prevAlertStatusRef.current === 'ACTIVE';
    const isActive = alerts?.status === 'ACTIVE' && alerts.alerts.length > 0;

    if (!isActive) {
      // Cancel all looping arcs
      arcCancellersRef.current.forEach(cancel => cancel());
      arcCancellersRef.current = [];
      alertLayerRef.current.clearLayers();
    }

    if (isActive) {
      // Clear and redraw alert markers (but arcs persist from initial draw)
      if (!wasActive) {
        alertLayerRef.current.clearLayers();
      }
      const alertCircle = L.circle(cfg.alertFallbackCenter, {
        radius: 150000, color: '#ff3366', fillColor: '#ff3366', fillOpacity: 0.15,
        weight: 2, dashArray: '5, 10', className: 'alert-flash',
      });
      alertCircle.bindPopup(`
        <div style="font-family:monospace;font-size:11px;color:#000;">
          <strong style="color:red">ACTIVE ALERTS</strong><br/>
          ${alerts.alerts.map(a => `${esc(a.type)}: ${esc(a.threat)}`).join('<br/>')}
        </div>
      `);
      alertLayerRef.current.addLayer(alertCircle);

      alerts.alerts.forEach(alert => {
        alert.locations.forEach(loc => {
          const key = loc.toLowerCase().trim();
          const coords = cfg.alertCities[key];
          if (coords) {
            const sirens = L!.circleMarker(coords, {
              radius: 12, color: '#ff3366', fillColor: '#ff3366', fillOpacity: 0.4, weight: 2, className: 'alert-flash',
            });
            sirens.bindPopup(`<div style="font-family:monospace;font-size:11px;color:#000;"><strong style="color:red">${esc(alert.type)}</strong><br/>${esc(loc)}<br/>${esc(alert.threat)}</div>`);
            alertLayerRef.current!.addLayer(sirens);
          }
        });
      });

      // Draw missile arcs on NEW alerts — only to specific alert cities
      if (prevAlertStatusRef.current !== 'ACTIVE') {
        // Determine launch origin: match a threat keyword to a named origin,
        // else use the conflict's default origin.
        const threatText = alerts.alerts.map(a => a.threat.toLowerCase()).join(' ');
        const namedOrigin = cfg.missileOrigins.find(o => threatText.includes(o.match));
        const origin: [number, number] = namedOrigin ? namedOrigin.coords : cfg.defaultMissileOrigin;

        // Collect all unique alert city coordinates
        const targetCoords: [number, number][] = [];
        const seenCoords = new Set<string>();
        alerts.alerts.forEach(alert => {
          alert.locations.forEach(loc => {
            const coords = cfg.alertCities[loc.toLowerCase().trim()];
            if (coords) {
              const key = `${coords[0]},${coords[1]}`;
              if (!seenCoords.has(key)) {
                seenCoords.add(key);
                targetCoords.push(coords);
              }
            }
          });
        });

        // If no specific cities found, fall back to the theater center
        if (targetCoords.length === 0) {
          targetCoords.push(cfg.alertFallbackCenter);
        }

        // Draw one arc per target city
        targetCoords.forEach((coords, i) => {
          setTimeout(() => {
            if (alertLayerRef.current) {
              const c = drawMissileArc(mapRef.current!, origin, coords, '#ff3366', alertLayerRef.current);
              arcCancellersRef.current.push(c);
            }
          }, i * 500);
        });
      }
    }
    prevAlertStatusRef.current = alerts?.status || 'CLEAR';
  }, [mounted, alerts]);

  // === STORY MARKERS: stories in the window that name a known place ===
  // The position is the named place (plus a fixed offset per story), not an impact point.
  useEffect(() => {
    if (!L || !strikeLayerRef.current || !mapRef.current) return;
    strikeLayerRef.current.clearLayers();
    strikeMarkersRef.current.clear();
    for (const e of shown) {
      if (e.tags.every(t => t === 'REPORT')) continue;
      const geo = geocodeStrike(e.title, '', cfg.strikeTargets, cfg.strikeLocations);
      if (!geo) continue;
      const [dy, dx] = jitter(e.key);
      const { icon, color } = tagStyle(e.tags[0]);
      const time = new Date(e.t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const marker = L.marker([geo.coords[0] + dy, geo.coords[1] + dx], {
        title: `${e.tags[0].toLowerCase()} · ${geo.place}`,
        icon: L.divIcon({
          className: 'strike-marker',
          html: `<div class="story-dot" style="--c:${color}"><span>${icon}</span></div>`,
          iconSize: [22, 22], iconAnchor: [11, 11],
        }),
      }).addTo(strikeLayerRef.current);
      marker.bindPopup(`
        <div style="font-size:12px;color:#000;min-width:220px;max-width:300px;">
          <strong style="color:${color};">${esc(e.tags.map(t => t.toLowerCase()).join(' · '))} — ${esc(geo.place)}</strong>
          <div style="margin:4px 0;line-height:1.35;">${esc(e.title)}</div>
          <div style="color:#555;font-size:10px;">${esc(e.sources.join(', '))} · ${time}</div>
          <div style="color:#777;font-size:10px;margin-top:2px;">Reported, not verified. Pin at the named place.</div>
          ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer" style="font-size:10px;">Open the report</a>` : ''}
        </div>`, { autoPan: false });
      marker.on('click', () => select(e.key));
      strikeMarkersRef.current.set(e.key, marker);
    }
    setPins(strikeMarkersRef.current.size);
  }, [mounted, shown]);

  // A story selected in the drawer opens its marker, if it has one.
  useEffect(() => {
    const m = strikeMarkersRef.current.get(selected);
    if (m && mapRef.current?.hasLayer(m)) m.openPopup();
  }, [selected]);

  // === MISSILE RANGE RINGS ===
  useEffect(() => {
    if (!L || !rangeLayerRef.current || !mapRef.current) return;
    rangeLayerRef.current.clearLayers();

    if (!showRangeRings) return;

    cfg.launchSites.forEach(site => {
      // Range circle
      const circle = L!.circle([site.lat, site.lon], {
        radius: site.range * 1000,
        color: '#ff336644',
        fillColor: '#ff336611',
        fillOpacity: 0.1,
        weight: 1,
        dashArray: '10, 8',
      });
      circle.bindTooltip(`${esc(site.name)}<br/>${esc(site.range)}km range`, { className: 'city-label' });
      rangeLayerRef.current!.addLayer(circle);

      // Launch site marker
      const marker = L!.circleMarker([site.lat, site.lon], {
        radius: 4, color: '#ff3366', fillColor: '#ff3366', fillOpacity: 0.8, weight: 1,
      });
      marker.bindTooltip(esc(site.name), { className: 'city-label', direction: 'right', offset: [6, 0] });
      rangeLayerRef.current!.addLayer(marker);
    });
  }, [showRangeRings]);

  const toggle = (on: boolean) => `flex items-center gap-1.5 w-full px-2 py-1 rounded text-left text-[11px] hover:bg-[rgba(255,255,255,0.04)] ${on ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] opacity-60'}`;
  const swatch = (on: boolean, color: string) => <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: on ? color : 'transparent', border: `1px solid ${color}` }} />;
  const empty = sensors.filter(x => x.n === 0);
  const used = [...new Set(shown.map(e => e.tags[0]))].filter(t => t !== 'REPORT' && TAG_STYLE[t]);

  return (
    <div className={`${className || ''} relative bg-[var(--bg-primary)]`}>
      {!mounted ? <div className="loading-shimmer w-full h-full" /> : <div id="conflict-map" className="w-full h-full" role="region" aria-label="Theater map. The Events tab lists the same stories as text." />}
      <div className="absolute top-2 left-2 z-[1000] w-52 max-h-[calc(100%-1rem)] overflow-y-auto rounded-md border border-[var(--border-color)] bg-[rgba(17,24,39,0.92)] shadow-xl">
        <button onClick={() => setCardOpen(!cardOpen)} aria-expanded={cardOpen}
          className="flex w-full items-center gap-2 px-2.5 py-1.5 text-[11px] tracking-[1.5px] text-[var(--text-secondary)] uppercase">
          Layers <span className="ml-auto">{cardOpen ? '▾' : '▸'}</span>
        </button>
        {cardOpen && <div className="px-1 pb-2">
          <button onClick={() => setShowStrikes(!showStrikes)} aria-pressed={showStrikes} className={toggle(showStrikes)}>
            {swatch(showStrikes, '#ff6600')} Reported strikes <span className="ml-auto num">{pins}</span>
          </button>
          <button onClick={() => setShowMilAir(!showMilAir)} aria-pressed={showMilAir} className={toggle(showMilAir)}>
            {swatch(showMilAir, '#00aaff')} Military air <span className="ml-auto num">{flights?.military ?? '–'}</span>
          </button>
          <button onClick={() => setShowNaval(!showNaval)} aria-pressed={showNaval} className={toggle(showNaval)}>
            {swatch(showNaval, '#00d4ff')} Naval <span className="ml-auto num">{naval?.ships?.length ?? '–'}</span>
          </button>
          <button onClick={() => setShowGnss(!showGnss)} aria-pressed={showGnss} className={toggle(showGnss)}
            title="Latest gpsjam.org day: cells where 2-10 % (amber) or over 10 % (red) of aircraft reported low navigation accuracy">
            {swatch(showGnss, '#ffaa00')} GNSS interference <span className="ml-auto num">{gnssCells}</span>
          </button>
          <button onClick={() => setShowCities(!showCities)} aria-pressed={showCities} className={toggle(showCities)}>
            {swatch(showCities, '#94a3b8')} Cities
          </button>
          {!!cfg.launchSites.length && <button onClick={() => setShowRangeRings(!showRangeRings)} aria-pressed={showRangeRings} className={toggle(showRangeRings)}>
            {swatch(showRangeRings, '#ff3366')} Nominal ranges
          </button>}
          <button onClick={() => { setMeasureMode(!measureMode); if (measureMode && measureLayerRef.current) measureLayerRef.current.clearLayers(); }}
            aria-pressed={measureMode} className={toggle(measureMode)}>
            {swatch(measureMode, '#ffaa00')} Measure distance
          </button>
          {!!used.length && <div className="mt-2 px-2 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px]">
            {used.map(t => <span key={t} style={{ color: TAG_STYLE[t].color }}>{TAG_STYLE[t].icon} {t.toLowerCase()}</span>)}
          </div>}
          <p className="mt-2 px-2 text-[11px] leading-snug text-[var(--text-secondary)]">
            Stories {day ? `on ${day}` : `of the past ${hours} h`} that name a known place. Pins sit at the place named, not the impact point.
          </p>
          {!!empty.length && <div className="mt-2 px-2" aria-label="No data">
            <div className="text-[11px] uppercase tracking-[1.5px] text-[var(--text-secondary)] mb-1">No data</div>
            {empty.map(x => <div key={x.id} className="text-[11px] text-[var(--text-secondary)]">{x.label}: {x.empty}</div>)}
          </div>}
        </div>}
      </div>
      {measureMode && (
        <div className="absolute bottom-2 left-2 z-[1000] text-[11px] px-2 py-1 rounded" style={{ background: 'rgba(10,14,23,0.9)', border: '1px solid #ffaa00', color: '#ffaa00' }}>
          Click two points to measure. Click Measure distance again to stop.
        </div>
      )}

      <style jsx global>{`
        .city-label, .aircraft-label, .naval-label, .drone-label {
          background: rgba(10, 14, 23, 0.9) !important;
          border: 1px solid rgba(30, 58, 95, 0.5) !important;
          color: #cbd5e1 !important;
          font-family: 'JetBrains Mono', monospace !important;
          font-size: 11px !important;
          padding: 1px 4px !important;
          border-radius: 2px !important;
          box-shadow: none !important;
        }
        .city-label::before, .aircraft-label::before, .naval-label::before, .drone-label::before {
          border-right-color: rgba(30, 58, 95, 0.5) !important;
        }
        .aircraft-label { color: #00aaff !important; }
        .naval-label { color: #00d4ff !important; }
        .drone-label { color: #ff5588 !important; }
        .mil-aircraft-marker, .naval-marker, .strike-marker, .measure-label, .drone-marker { background: none !important; border: none !important; }
        .missile-arc { filter: drop-shadow(0 0 4px #ff3366); }
        .story-dot { width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border-radius: 50%;
          background: radial-gradient(circle, var(--c) 30%, color-mix(in srgb, var(--c) 30%, transparent) 60%, transparent 72%); font-size: 11px; cursor: pointer; }
        @media (prefers-reduced-motion: no-preference) { .story-dot { animation: pulse-dot 2.4s ease-in-out infinite; } }
      `}</style>
    </div>
  );
}
