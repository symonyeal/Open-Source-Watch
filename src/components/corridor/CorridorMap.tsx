'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import land from './land.json';

// Natural Earth 1:110m land (public domain). Keep polygons intersecting the
// African theatre, with coordinates rounded to 0.01 degrees in Leaflet order.
// https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson
const suez: L.LatLngTuple = [30, 32.5];
const mandeb: L.LatLngTuple = [12.6, 43.3];
const cape: L.LatLngTuple = [-34.4, 18.5];
const east: L.LatLngTuple = [12, 61];
const west: L.LatLngTuple = [36, -6];

export default function CorridorMap({ active }: { active: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current!;
    const map = L.map(element, {
      zoomSnap: 0, zoomControl: false, dragging: false, touchZoom: false,
      doubleClickZoom: false, scrollWheelZoom: false, keyboard: false,
      boxZoom: false, zoomAnimation: false, fadeAnimation: false,
      attributionControl: false,
    });
    const fit = () => {
      map.invalidateSize({ animate: false });
      map.fitBounds([[-40, -21], [42, 62]], { animate: false });
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(element);
    L.polygon(land as L.LatLngTuple[][][], {
      color: '#506477', weight: 1, fillColor: '#26384c', fillOpacity: 1, interactive: false,
    }).addTo(map);

    const path = { weight: 2.5, interactive: false };
    L.polyline([west, [37, 11], [34, 20], [32, 32], suez, [22, 38], mandeb, east],
      { ...path, color: active === 2 ? '#a5b6c9' : '#00d4ff' }).addTo(map);
    L.polyline([west, [18,-20], [3,-14], [-10,8], [-32,15], [-36,19], [-36,28], [-25,44], [-18,55], east],
      { ...path, color: active === 2 ? '#00d4ff' : '#a5b6c9', dashArray: '5 5' }).addTo(map);

    [suez, mandeb, cape].forEach((point, i) => {
      L.circleMarker(point, {
        radius: active === i ? 5 : 3, color: '#0a0e17', weight: 1,
        fillColor: active === i ? '#00d4ff' : '#fff', fillOpacity: 1, interactive: false,
      }).addTo(map).bindTooltip(['Suez', 'Bab el-Mandeb', 'Cape of Good Hope'][i], {
        permanent: true, direction: 'left', className: 'corridor-label',
      });
    });
    return () => { resize.disconnect(); map.remove(); };
  }, [active]);
  return (
    <figure>
      <div ref={ref} aria-hidden="true" className="corridor-map" />
      <figcaption>Route sketch · Solid through Suez and Bab el-Mandeb. Dashed around the Cape.
        Both paths are illustrative. Coastlines by Natural Earth.</figcaption>
    </figure>
  );
}
