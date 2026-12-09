'use client';

import 'leaflet/dist/leaflet.css';
import type { Circle, LeafletMouseEvent, Map as LMap, Marker } from 'leaflet';
import { useEffect, useRef } from 'react';
import { distanceM, GATE_SHORT, type Fence, type Fix, type GateKey, type GatePoint } from '@/lib/geo';

/** Gate colours on the map (ป้อม 1 blue, ป้อม 2 amber) — also used by the cards beside it. */
export const GATE_COLOR: Record<GateKey, string> = { ENTRANCE: '#2563eb', FACTORY: '#d97706' };

/** Rough default view when nothing is pinned yet (Surin). */
const DEFAULT_CENTER: [number, number] = [14.88, 103.49];

/**
 * Map for ตั้งค่าระบบ → ป้อม รปภ.: both gate circles; drag the centre pin to move a gate, drag the small handle on the
 * circle's edge to change the radius, click the map to put the selected gate there. Tiles from OpenStreetMap (needs internet).
 */
export default function GateMap({ gates, editing, me, onChange }: {
  gates: Fence['gates'];
  editing: GateKey | null;
  me: Fix | null;
  onChange: (gate: GateKey, point: GatePoint) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const L = useRef<typeof import('leaflet') | null>(null);
  const layers = useRef<(Circle | Marker)[]>([]);
  const fitted = useRef(false);
  // handlers read the latest props through refs (the map is created once)
  const latest = useRef({ gates, editing, onChange });
  latest.current = { gates, editing, onChange };

  useEffect(() => {
    let dead = false;
    void import('leaflet').then((mod) => {
      if (dead || !box.current || map.current) return;
      L.current = mod;
      const m = mod.map(box.current, { center: DEFAULT_CENTER, zoom: 15 });
      mod.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(m);
      m.on('click', (e: LeafletMouseEvent) => {
        const { gates: g, editing: ed, onChange: change } = latest.current;
        if (!ed) return;
        change(ed, { lat: e.latlng.lat, lng: e.latlng.lng, radius: g[ed]?.radius ?? 100 });
      });
      map.current = m;
      draw();
    });
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gates, editing, me]);

  function draw() {
    const m = map.current;
    const l = L.current;
    if (!m || !l) return;
    layers.current.forEach((x) => x.remove());
    layers.current = [];
    const pts: [number, number][] = [];
    for (const g of ['ENTRANCE', 'FACTORY'] as const) {
      const p = gates[g];
      if (!p) continue;
      pts.push([p.lat, p.lng]);
      const color = GATE_COLOR[g];
      const active = editing === g;
      const circle = l.circle([p.lat, p.lng], { radius: p.radius, color, weight: active ? 3 : 2, fillOpacity: active ? 0.18 : 0.1 }).addTo(m);
      const pin = l.marker([p.lat, p.lng], {
        draggable: true,
        icon: l.divIcon({
          className: '',
          iconSize: [0, 0],
          html: `<div style="width:max-content;transform:translate(-50%,-100%);white-space:nowrap;background:${color};color:#fff;font:600 12px/1 sans-serif;padding:6px 8px;border-radius:9999px;box-shadow:0 2px 6px rgba(0,0,0,.3);border:2px solid #fff">${GATE_SHORT[g]}</div>`,
        }),
      }).addTo(m);
      pin.on('drag', (e) => {
        const ll = (e.target as Marker).getLatLng();
        circle.setLatLng(ll);
        handle.setLatLng(edge(ll.lat, ll.lng, circle.getRadius()));
      });
      pin.on('dragend', (e) => {
        const ll = (e.target as Marker).getLatLng();
        latest.current.onChange(g, { lat: ll.lat, lng: ll.lng, radius: p.radius });
      });
      // the small round handle on the east edge sets the radius
      const handle = l.marker(edge(p.lat, p.lng, p.radius), {
        draggable: true,
        icon: l.divIcon({ className: '', iconSize: [0, 0], html: `<div title="ลากเพื่อปรับรัศมี" style="transform:translate(-50%,-50%);width:18px;height:18px;border-radius:9999px;background:#fff;border:3px solid ${color};box-shadow:0 1px 4px rgba(0,0,0,.35);cursor:ew-resize"></div>` }),
      }).addTo(m);
      handle.on('drag', (e) => circle.setRadius(Math.max(20, distanceM(p, (e.target as Marker).getLatLng()))));
      handle.on('dragend', (e) => {
        const r = Math.round(Math.min(2000, Math.max(20, distanceM(p, (e.target as Marker).getLatLng()))));
        latest.current.onChange(g, { ...p, radius: r });
      });
      layers.current.push(circle, pin, handle);
    }
    if (me) {
      const acc = l.circle([me.lat, me.lng], { radius: me.accuracy, color: '#16a34a', weight: 1, fillOpacity: 0.08, dashArray: '4 4' }).addTo(m);
      const dot = l.circle([me.lat, me.lng], { radius: 3, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).addTo(m);
      layers.current.push(acc, dot);
      pts.push([me.lat, me.lng]);
    }
    if (!fitted.current && pts.length) {
      fitted.current = true;
      if (pts.length === 1) m.setView(pts[0], 17);
      else m.fitBounds(pts, { padding: [60, 60], maxZoom: 18 });
    }
  }

  /** A point `r` metres east of the centre. */
  function edge(lat: number, lng: number, r: number): [number, number] {
    return [lat, lng + r / (111_320 * Math.cos((lat * Math.PI) / 180))];
  }

  /** Centre the map on a gate (used by the cards' "ดูบนแผนที่ในหน้านี้"). */
  useEffect(() => {
    if (!editing || !map.current) return;
    const p = gates[editing];
    if (p) map.current.setView([p.lat, p.lng], Math.max(map.current.getZoom(), 17));
    // only when the selected gate changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  return <div ref={box} className="isolate h-[420px] w-full overflow-hidden rounded-2xl ring-1 ring-slate-200" />;
}
