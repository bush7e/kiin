'use client';

import { askConfirm } from '@/components/confirm';
import { Crosshair, ExternalLink, LocateFixed, MapPin, Save, Trash2, Undo2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, cx, Spinner } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { bestFix, fmtDistance, GATE_SHORT, locate, parseLatLng, type Fence, type Fix, type GateKey, type GatePoint } from '@/lib/geo';
import { GATE_COLOR } from './gate-map';

const GateMap = dynamic(() => import('./gate-map'), {
  ssr: false,
  loading: () => <div className="flex h-[420px] items-center justify-center rounded-2xl bg-slate-50 ring-1 ring-slate-200"><Spinner /></div>,
});

type Saved = Fence & { history: { at: string; by: string; enabled: boolean; switched: boolean }[] };

const GATE_TITLE: Record<GateKey, string> = { ENTRANCE: 'ป้อม 1 (โซนออฟฟิศ)', FACTORY: 'ป้อม 2 (โซนโรงงาน)' };
const same = (a: Fence, b: Fence) => JSON.stringify(a) === JSON.stringify(b);

/** ตั้งค่าระบบ → ป้อม รปภ. (ADMIN): pin both gates, set the radius, switch the location check on/off. */
export function GeofenceTab() {
  const { data, error, reload } = useApi<Saved>('/admin/geofence');
  const [draft, setDraft] = useState<Fence | null>(null);
  const [editing, setEditing] = useState<GateKey | null>(null);
  const [me, setMe] = useState<Fix | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    if (data) setDraft({ enabled: data.enabled, gates: data.gates });
  }, [data]);

  if (error) return <Alert>{error}</Alert>;
  if (!data || !draft) return <Spinner />;
  const saved: Fence = { enabled: data.enabled, gates: data.gates };
  const dirty = !same(saved, draft);
  const bothPinned = !!draft.gates.ENTRANCE && !!draft.gates.FACTORY;

  const setGate = (g: GateKey, p: GatePoint | null) => setDraft((d) => d && { ...d, gates: { ...d.gates, [g]: p } });

  async function save(next: Fence) {
    setBusy(true);
    setMsg(null);
    try {
      await api('/admin/geofence', { method: 'PUT', body: next });
      await reload();
      setMsg({ kind: 'success', text: 'บันทึกแล้ว' });
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function toggle() {
    const next = { ...draft!, enabled: !draft!.enabled };
    if (next.enabled && !bothPinned) return setMsg({ kind: 'error', text: 'ปักหมุดทั้งป้อม 1 และป้อม 2 ก่อน แล้วจึงเปิดการตรวจตำแหน่ง' });
    if (!(await askConfirm(next.enabled
      ? 'เปิดการตรวจตำแหน่ง? จากนี้ รปภ. จะบันทึกเข้า-ออกได้เฉพาะเมื่อมือถืออยู่ในรัศมีป้อม 1 หรือป้อม 2 และระบบจะบันทึกป้อมตามตำแหน่งจริง'
      : 'ปิดการตรวจตำแหน่ง? รปภ. จะบันทึกได้จากทุกที่ และใช้ป้อมประจำ / ป้อมที่เลือกบนหน้าจอเหมือนเดิม'))) return;
    setDraft(next);
    await save(next);
  }

  const here = me ? locate(draft, me) : null;

  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-600 ring-1 ring-slate-200/70">
        กำหนดพื้นที่ของป้อม 1 และป้อม 2 เป็นวงกลม (จุดกลาง + รัศมี) — เมื่อเปิดการตรวจตำแหน่ง รปภ. ทุกคนบันทึกเข้า-ออกได้เฉพาะตอนมือถืออยู่ในวงกลมของป้อมใดป้อมหนึ่ง
        และระบบบันทึกว่าสแกนที่ป้อมไหนจากตำแหน่งจริง (สลับเวรไปป้อมไหนก็ได้) · ผู้ดูแลระบบไม่ถูกตรวจ
      </p>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" role="switch" aria-checked={draft.enabled} onClick={toggle} disabled={busy}
            className={cx('flex min-w-0 flex-1 items-center gap-3 rounded-2xl border p-3 text-left transition', draft.enabled ? 'border-green-200 bg-green-50/60' : 'border-slate-200 bg-slate-50')}>
            <span className={cx('relative h-6 w-11 shrink-0 rounded-full transition', draft.enabled ? 'bg-leaf-600' : 'bg-slate-300')}>
              <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', draft.enabled ? 'left-[22px]' : 'left-0.5')} />
            </span>
            <span>
              <span className="block text-sm font-semibold text-slate-800">บังคับตรวจตำแหน่ง รปภ.: {data.enabled ? 'เปิด' : 'ปิด'}</span>
              <span className="block text-xs text-slate-500">
                {data.enabled
                  ? 'รปภ. ต้องอยู่ในรัศมีป้อมจึงบันทึกเข้า-ออกได้ ป้อมที่บันทึกมาจากตำแหน่งจริง'
                  : 'ยังไม่ตรวจ — รปภ. บันทึกได้จากทุกที่ ใช้ป้อมประจำ / ป้อมที่เลือกบนหน้าจอ'}
              </span>
            </span>
          </button>
          <Button variant="outline" onClick={async () => {
            setMsg(null);
            try { setMe(await bestFix(6000, setMe)); } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
          }}>
            <LocateFixed className="h-4 w-4" /> ทดสอบตำแหน่งของฉัน
          </Button>
        </div>
        {me && here && (
          <div className={cx('mt-3 rounded-xl px-4 py-2.5 text-sm ring-1', here.inside ? 'bg-green-50 text-green-800 ring-green-200' : 'bg-red-50 text-red-700 ring-red-200')}>
            {here.inside
              ? <>ตอนนี้คุณอยู่ใน <b>{GATE_SHORT[here.inside.gate]}</b> (ห่างหมุด {fmtDistance(here.inside.distance)})</>
              : here.nearest
                ? <>ตอนนี้คุณอยู่<b>นอกพื้นที่ป้อม</b> — ห่าง{GATE_SHORT[here.nearest.gate]} {fmtDistance(here.nearest.distance)}</>
                : 'ยังไม่ได้ปักหมุดป้อม'}
            <span className="ml-1 text-xs opacity-75">· GPS คลาดประมาณ {Math.round(me.accuracy)} ม.</span>
          </div>
        )}
        {msg && <div className="mt-3"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      </Card>

      <div className="grid gap-4 xl:grid-cols-[360px_1fr]">
        <div className="space-y-4">
          {(['ENTRANCE', 'FACTORY'] as const).map((g) => (
            <GateCard key={g} gate={g} point={draft.gates[g]} editing={editing === g} onEdit={() => setEditing(editing === g ? null : g)}
              onChange={(p) => setGate(g, p)} onError={(t) => setMsg({ kind: 'error', text: t })} />
          ))}
        </div>
        <Card>
          <div className="mb-2 text-sm text-slate-600">
            {editing
              ? <>กำลังแก้ <b style={{ color: GATE_COLOR[editing] }}>{GATE_SHORT[editing]}</b> — คลิกบนแผนที่เพื่อวางหมุด, ลากหมุดเพื่อย้าย, ลากวงกลมเล็กที่ขอบเพื่อปรับรัศมี</>
              : 'ลากหมุดเพื่อย้ายป้อม ลากวงกลมเล็กที่ขอบเพื่อปรับรัศมี — กด “เลือกบนแผนที่” ที่การ์ดป้อมเพื่อวางหมุดด้วยการคลิก'}
          </div>
          <GateMap gates={draft.gates} editing={editing} me={me} onChange={(g, p) => setGate(g, p)} />
          <div className="mt-2 text-xs text-slate-500">วงสีเขียวประ = ตำแหน่งของคุณจากปุ่ม “ทดสอบตำแหน่งของฉัน” (ขนาดวง = ความคลาดเคลื่อนของ GPS)</div>
        </Card>
      </div>

      {dirty && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl bg-white p-3 shadow-lg ring-1 ring-brand-200">
          <span className="mr-auto text-sm font-medium text-amber-700">ยังไม่ได้บันทึกการแก้ไขพิกัด / รัศมี</span>
          <Button variant="outline" onClick={() => setDraft(saved)} disabled={busy}><Undo2 className="h-4 w-4" /> ยกเลิกการแก้ไข</Button>
          <Button onClick={() => save(draft)} loading={busy}><Save className="h-4 w-4" /> บันทึก</Button>
        </div>
      )}

      <Card title="ประวัติการแก้ไข">
        {data.history.length === 0 ? (
          <div className="text-sm text-slate-500">ยังไม่มีการแก้ไข</div>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {data.history.map((h, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{h.by} · {h.switched ? (h.enabled ? 'เปิดการตรวจตำแหน่ง' : 'ปิดการตรวจตำแหน่ง') : 'แก้พิกัด / รัศมี'}</span>
                <span className="text-slate-500">{fmtDateTime(h.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function GateCard({ gate, point, editing, onEdit, onChange, onError }: {
  gate: GateKey;
  point: GatePoint | null;
  editing: boolean;
  onEdit: () => void;
  onChange: (p: GatePoint | null) => void;
  onError: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [reading, setReading] = useState<Fix | null>(null);
  const [locating, setLocating] = useState(false);
  const coords = point ? `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}` : '';
  useEffect(() => setText(coords), [coords]);

  async function useMine() {
    setLocating(true);
    setReading(null);
    try {
      const f = await bestFix(10_000, setReading);
      onChange({ lat: f.lat, lng: f.lng, radius: point?.radius ?? 100 });
      if (f.accuracy > 50) onError(`ปักหมุด${GATE_SHORT[gate]}แล้ว แต่ GPS คลาดประมาณ ${Math.round(f.accuracy)} ม. — ตรวจบนแผนที่ว่าหมุดตรงป้อม ถ้าไม่ตรงให้ลากแก้`);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setLocating(false);
    }
  }

  return (
    <div className={cx('rounded-2xl bg-white p-4 shadow-sm ring-1', editing ? 'ring-2' : 'ring-slate-200')} style={editing ? { boxShadow: `0 0 0 2px ${GATE_COLOR[gate]}` } : undefined}>
      <div className="mb-3 flex items-center gap-2">
        <span className="h-3 w-3 rounded-full" style={{ background: GATE_COLOR[gate] }} />
        <span className="font-semibold text-navy-800">{GATE_TITLE[gate]}</span>
        {!point && <span className="ml-auto rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200">ยังไม่ปักหมุด</span>}
      </div>

      <Button className="w-full" onClick={useMine} loading={locating}>
        <Crosshair className="h-4 w-4" /> ใช้ตำแหน่งที่ฉันยืนอยู่ตอนนี้
      </Button>
      {locating && reading && <div className="mt-1 text-center text-xs text-slate-500">กำลังอ่าน GPS… คลาดประมาณ {Math.round(reading.accuracy)} ม.</div>}

      <label className="mt-3 block text-xs font-medium text-slate-600">พิกัด (วางจาก Google Maps ได้ เช่น 14.881200, 103.493100)</label>
      <input className="input mt-1 font-mono text-sm" value={text} placeholder="ละติจูด, ลองจิจูด" onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (!text.trim()) return setText(coords);
          const p = parseLatLng(text);
          if (!p) { onError('พิกัดไม่ถูกต้อง — ใส่เป็น ละติจูด, ลองจิจูด เช่น 14.881200, 103.493100'); return setText(coords); }
          onChange({ ...p, radius: point?.radius ?? 100 });
        }} />

      <label className="mt-3 block text-xs font-medium text-slate-600">รัศมี (เมตร) — แนะนำ 100, ไม่ควรต่ำกว่า 50</label>
      <input className="input mt-1" type="number" min={20} max={2000} step={10} disabled={!point} value={point?.radius ?? ''}
        onChange={(e) => point && onChange({ ...point, radius: Math.min(2000, Math.max(20, Number(e.target.value) || 20)) })} />

      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant={editing ? 'primary' : 'outline'} onClick={onEdit}><MapPin className="h-4 w-4" /> {editing ? 'เลือกบนแผนที่อยู่' : 'เลือกบนแผนที่'}</Button>
        {point && (
          <a className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            href={`https://www.google.com/maps?q=${point.lat},${point.lng}`} target="_blank" rel="noreferrer">
            <ExternalLink className="h-4 w-4" /> Google Maps
          </a>
        )}
        {point && <Button size="sm" variant="ghost" onClick={async () => { if (await askConfirm(`ลบหมุด${GATE_SHORT[gate]}?`)) onChange(null); }}><Trash2 className="h-4 w-4" /> ลบหมุด</Button>}
      </div>
    </div>
  );
}
