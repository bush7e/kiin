'use client';

import {
  AlertTriangle, BadgeCheck, Building2, Check, ChevronRight, Eye, FileText, Gauge, HardHat, ListChecks, MapPin, Megaphone,
  Network, Pencil, Plus, Search, Settings, Shield, Tag, Trash2, UserPlus, Users, X, Truck } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { GeofenceTab } from '@/components/geofence-admin';
import { Alert, Button, Card, cx, Empty, Field, Modal, PageHeader, Spinner, Table } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, RISK_LABEL, ROLE_LABEL } from '@/lib/format';
import type { Division, RiskLevel, RoleCode } from '@/lib/types';

// ---------- tabs ----------

const TABS = [
  { key: 'users', label: 'ผู้ใช้งานและสิทธิ์', icon: Users, group: 'ผู้ใช้และการอนุมัติ' },
  { key: 'rules', label: 'ผู้จัดการฝ่าย (สายอนุมัติ)', icon: Network, group: 'ผู้ใช้และการอนุมัติ' },
  { key: 'gates', label: 'ป้อม รปภ. (พื้นที่ป้อม)', icon: Shield, group: 'ผู้ใช้และการอนุมัติ' },
  { key: 'departments', label: 'หน่วยงาน', icon: Building2, group: 'ตัวเลือกในแบบฟอร์ม' },
  { key: 'visitor-types', label: 'ประเภทบุคคลภายนอก', icon: Tag, group: 'ตัวเลือกในแบบฟอร์ม' },
  { key: 'areas', label: 'พื้นที่', icon: MapPin, group: 'ตัวเลือกในแบบฟอร์ม' },
  { key: 'measures', label: 'มาตรการควบคุม', icon: ListChecks, group: 'ตัวเลือกในแบบฟอร์ม' },
  { key: 'risk-criteria', label: 'หัวข้อประเมินความเสี่ยง', icon: Gauge, group: 'ตัวเลือกในแบบฟอร์ม' },
  { key: 'news', label: 'ข่าวสาร', icon: Megaphone, group: 'ประกาศ' },
] as const;
type Tab = (typeof TABS)[number]['key'];
const isTab = (k: string): k is Tab => TABS.some((t) => t.key === k);

export default function AdminPage() {
  const isAdmin = useAuth().user.roles.includes('ADMIN');
  // พื้นที่ป้อม is ADMIN only (HR opens this page too)
  const tabs = TABS.filter((t) => t.key !== 'gates' || isAdmin);
  const [tab, setTabState] = useState<Tab>('users');
  // Remember the open tab in the address (#areas) so a reload or the back button keeps it.
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (isTab(h)) setTabState(h);
  }, []);
  const setTab = (k: Tab) => {
    setTabState(k);
    window.history.replaceState(null, '', `#${k}`);
  };
  const groups = [...new Set(tabs.map((t) => t.group))];

  return (
    <>
      <PageHeader title="ตั้งค่าระบบ" subtitle="จัดการผู้ใช้งาน สิทธิ์ ข้อมูลพื้นฐาน สายการอนุมัติ และข่าวสาร" />
      <nav className="mb-4 overflow-x-auto rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200">
        <div className="flex min-w-max items-stretch gap-3">
          {groups.map((g, gi) => (
            <div key={g} className={cx('flex flex-col gap-1', gi > 0 && 'border-l border-slate-200 pl-3')}>
              <span className="px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g}</span>
              <div className="flex gap-1">
                {tabs.filter((t) => t.group === g).map(({ key, label, icon: Icon }) => (
                  <button key={key} onClick={() => setTab(key)}
                    className={cx('flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium transition',
                      tab === key ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>
                    <Icon className="h-4 w-4" /> {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </nav>
      {tab === 'users' && <UsersTab />}
      {tab === 'rules' && <><HeadsTab /><WorkflowSwitch /></>}
      {tab === 'departments' && (
        <MasterTab entity="departments" extra={['code']} noun="หน่วยงาน"
          intro="รายชื่อหน่วยงานในระบบ — ฝ่ายที่มีรหัสขึ้นต้นด้วย HRM- มาจาก CyberHRM อัตโนมัติ (ใช้เป็นตัวเลือก “หน่วยงานต้นสังกัดของผู้ขออนุญาต”)" />
      )}
      {tab === 'visitor-types' && (
        <MasterTab entity="visitor-types" extra={['sortOrder', 'requiresOtherText', 'requiresBirthDate']} noun="ประเภท"
          intro="ตัวเลือก “ประเภทบุคคลภายนอก” ในแบบฟอร์มคำขอ เรียงตามลำดับ" />
      )}
      {tab === 'areas' && (
        <MasterTab entity="areas" extra={['defaultRiskLevel']} noun="พื้นที่"
          intro="พื้นที่ที่ผู้ขอเลือกได้ในแบบฟอร์ม และแสดงให้ รปภ. เห็นตอนสแกน — ระดับความเสี่ยงตั้งต้นใช้แนะนำระดับในการประเมิน" />
      )}
      {tab === 'measures' && (
        <MasterTab entity="measures" extra={[]} noun="มาตรการ"
          intro="มาตรการควบคุมที่เลือกได้ตอนประเมินความเสี่ยง และแสดงให้ รปภ. แจ้งผู้เข้าพื้นที่" />
      )}
      {tab === 'risk-criteria' && (
        <MasterTab entity="risk-criteria" extra={['sortOrder']} noun="หัวข้อ"
          intro="หัวข้อที่ จป. ต้องให้ระดับความเสี่ยงในหน้าประเมินความเสี่ยง เรียงตามลำดับ — ใช้ “ปิดใช้งาน” แทนการลบ คำขอที่ประเมินไปแล้วจะยังแสดงชื่อหัวข้อเดิม" />
      )}
      {tab === 'news' && <NewsTab />}
      {tab === 'gates' && isAdmin && <GeofenceTab />}
    </>
  );
}

// ---------- small shared pieces ----------

function Intro({ children }: { children: ReactNode }) {
  return <p className="mb-4 rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-600 ring-1 ring-slate-200/70">{children}</p>;
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-0 flex-1 sm:max-w-xs">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input className="input pl-9" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button type="button" onClick={() => onChange('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="ล้าง">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Big on/off switch with a sentence explaining each state. */
function Toggle({ on, onChange, label, onText, offText }: { on: boolean; onChange: (v: boolean) => void; label: string; onText: string; offText: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className={cx('flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition', on ? 'border-green-200 bg-green-50/60' : 'border-slate-200 bg-slate-50')}>
      <span className={cx('relative h-6 w-11 shrink-0 rounded-full transition', on ? 'bg-leaf-600' : 'bg-slate-300')}>
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
      </span>
      <span>
        <span className="block text-sm font-semibold text-slate-800">{label}: {on ? 'เปิด' : 'ปิด'}</span>
        <span className="block text-xs text-slate-500">{on ? onText : offText}</span>
      </span>
    </button>
  );
}

function ActivePill({ on, onText = 'ใช้งาน', offText = 'ปิดใช้งาน' }: { on: boolean; onText?: string; offText?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
      on ? 'bg-green-50 text-green-700 ring-green-200' : 'bg-slate-100 text-slate-500 ring-slate-200')}>
      <span className={cx('h-1.5 w-1.5 rounded-full', on ? 'bg-green-500' : 'bg-slate-400')} />
      {on ? onText : offText}
    </span>
  );
}

function FormFooter({ onCancel, left }: { onCancel: () => void; left?: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-4 -mb-4 flex items-center justify-end gap-2 border-t border-slate-100 bg-white px-4 py-3 sm:-mx-5 sm:-mb-5 sm:px-5">
      {left && <div className="mr-auto">{left}</div>}
      <Button type="button" variant="outline" onClick={onCancel}>ยกเลิก</Button>
      <Button type="submit"><Check className="h-4 w-4" /> บันทึก</Button>
    </div>
  );
}

// ---------- generic master data ----------

type Extra = 'code' | 'sortOrder' | 'requiresOtherText' | 'requiresBirthDate' | 'defaultRiskLevel';
interface MasterRow {
  id: number;
  name: string;
  isActive: boolean;
  code?: string;
  sortOrder?: number;
  requiresOtherText?: boolean;
  requiresBirthDate?: boolean;
  defaultRiskLevel?: RiskLevel;
}
const EXTRA_LABEL: Record<Extra, string> = { code: 'รหัส', sortOrder: 'ลำดับ', requiresOtherText: 'ต้องระบุเพิ่ม', requiresBirthDate: 'วันเกิด', defaultRiskLevel: 'ความเสี่ยงตั้งต้น' };
const RISK_PILL: Record<RiskLevel, string> = {
  LOW: 'bg-green-50 text-green-700 ring-green-200',
  MEDIUM: 'bg-amber-50 text-amber-700 ring-amber-200',
  HIGH: 'bg-red-50 text-red-700 ring-red-200',
};

function MasterTab({ entity, extra, intro, noun }: { entity: string; extra: Extra[]; intro: string; noun: string }) {
  const { data, reload } = useApi<MasterRow[]>(`/admin/master/${entity}`);
  const [editing, setEditing] = useState<Partial<MasterRow> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? []).filter((r) => !s || r.name.toLowerCase().includes(s) || (r.code ?? '').toLowerCase().includes(s));
  }, [data, q]);
  const activeCount = data?.filter((r) => r.isActive).length ?? 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const body = {
      name: editing.name ?? '',
      isActive: editing.isActive ?? true,
      ...(extra.includes('code') && { code: editing.code }),
      ...(extra.includes('sortOrder') && { sortOrder: Number(editing.sortOrder ?? 0) }),
      ...(extra.includes('requiresOtherText') && { requiresOtherText: !!editing.requiresOtherText }),
      ...(extra.includes('requiresBirthDate') && { requiresBirthDate: editing.requiresBirthDate ?? true }),
      ...(extra.includes('defaultRiskLevel') && { defaultRiskLevel: editing.defaultRiskLevel ?? 'LOW' }),
    };
    try {
      if (editing.id) await api(`/admin/master/${entity}/${editing.id}`, { method: 'PUT', body });
      else await api(`/admin/master/${entity}`, { body });
      setEditing(null);
      void reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const show = (row: MasterRow, k: Extra): ReactNode => {
    if (k === 'requiresOtherText') return row[k] ? <span className="text-brand-700">ต้องพิมพ์รายละเอียด</span> : <span className="text-slate-400">-</span>;
    if (k === 'requiresBirthDate') return row[k] === false ? <span className="text-slate-400">ไม่ต้องกรอก</span> : <span className="text-brand-700">ต้องกรอก</span>;
    if (k === 'defaultRiskLevel') {
      const r = row[k] ?? 'LOW';
      return <span className={cx('rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', RISK_PILL[r])}>{RISK_LABEL[r]}</span>;
    }
    return String(row[k] ?? '-');
  };
  const open = (row: Partial<MasterRow>) => { setError(null); setEditing(row); };

  return (
    <Card>
      <Intro>{intro}</Intro>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder={`ค้นหา${noun}`} />
        {data && <span className="text-sm text-slate-500">ใช้งาน {activeCount} จาก {data.length} รายการ</span>}
        <Button size="sm" className="ml-auto" onClick={() => open({ isActive: true })}><Plus className="h-4 w-4" /> เพิ่ม{noun}</Button>
      </div>
      {!data ? <Spinner /> : !rows.length ? <Empty>{q ? `ไม่พบ${noun}ที่ค้นหา` : `ยังไม่มี${noun}`}</Empty> : (
        <Table head={['ชื่อ', ...extra.map((k) => EXTRA_LABEL[k]), 'สถานะ', '']}>
          {rows.map((row) => (
            <tr key={row.id} onClick={() => open(row)} className={cx('cursor-pointer hover:bg-brand-50/50', !row.isActive && 'text-slate-400')}>
              <td className="px-3 py-3 font-medium">{row.name}</td>
              {extra.map((k) => <td key={k} className="px-3 py-3">{show(row, k)}</td>)}
              <td className="px-3 py-3"><ActivePill on={row.isActive} /></td>
              <td className="px-3 py-3 text-right"><ChevronRight className="ml-auto h-4 w-4 text-slate-300" /></td>
            </tr>
          ))}
        </Table>
      )}
      <Modal open={!!editing} title={editing?.id ? `แก้ไข${noun}` : `เพิ่ม${noun}`} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={save} className="space-y-4">
            <Field label="ชื่อ" required><input className="input" value={editing.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required autoFocus /></Field>
            {extra.includes('code') && <Field label="รหัส" required><input className="input" value={editing.code ?? ''} onChange={(e) => setEditing({ ...editing, code: e.target.value })} required /></Field>}
            {extra.includes('sortOrder') && <Field label="ลำดับการแสดง" hint="เลขน้อยแสดงก่อน"><input type="number" className="input" value={editing.sortOrder ?? 0} onChange={(e) => setEditing({ ...editing, sortOrder: Number(e.target.value) })} /></Field>}
            {extra.includes('defaultRiskLevel') && (
              <div>
                <span className="mb-1.5 block text-sm font-medium text-slate-700">ระดับความเสี่ยงตั้งต้น</span>
                <div className="grid grid-cols-3 gap-2">
                  {(['LOW', 'MEDIUM', 'HIGH'] as const).map((r) => {
                    const on = (editing.defaultRiskLevel ?? 'LOW') === r;
                    return (
                      <button key={r} type="button" onClick={() => setEditing({ ...editing, defaultRiskLevel: r })}
                        className={cx('rounded-xl px-3 py-2.5 text-sm font-semibold ring-1 ring-inset transition', on ? cx(RISK_PILL[r], 'ring-2') : 'bg-white text-slate-500 ring-slate-200 hover:bg-slate-50')}>
                        {RISK_LABEL[r]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {extra.includes('requiresOtherText') && (
              <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 text-sm">
                <input type="checkbox" className="mt-0.5" checked={!!editing.requiresOtherText} onChange={(e) => setEditing({ ...editing, requiresOtherText: e.target.checked })} />
                <span>ต้องให้ผู้ขอพิมพ์รายละเอียดเพิ่ม<span className="block text-xs text-slate-500">เช่น ตัวเลือก “อื่นๆ” ที่ต้องระบุว่าเป็นอะไร</span></span>
              </label>
            )}
            {extra.includes('requiresBirthDate') && (
              <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 text-sm">
                <input type="checkbox" className="mt-0.5" checked={editing.requiresBirthDate ?? true} onChange={(e) => setEditing({ ...editing, requiresBirthDate: e.target.checked })} />
                <span>ต้องกรอกวันเดือนปีเกิดของผู้เข้าพื้นที่<span className="block text-xs text-slate-500">ไม่ติ๊ก = แบบคำขอไม่ถามวันเกิดของคนประเภทนี้ ผลอบรมจะผูกกับชื่ออย่างเดียว</span></span>
              </label>
            )}
            <Toggle on={editing.isActive ?? true} onChange={(isActive) => setEditing({ ...editing, isActive })} label="สถานะ"
              onText="แสดงเป็นตัวเลือกในระบบ" offText="ซ่อนจากตัวเลือก — ข้อมูลเดิมที่ใช้ไปแล้วยังอยู่" />
            {error && <Alert>{error}</Alert>}
            <FormFooter onCancel={() => setEditing(null)} />
          </form>
        )}
      </Modal>
    </Card>
  );
}

// ---------- users ----------

interface UserRow {
  id: number;
  employeeCode: string;
  username: string;
  fullName: string;
  position: string | null;
  departmentId: number | null;
  department: { name: string } | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  roles: { role: RoleCode }[];
  gate: GateKind | null;
  source: 'HRM' | 'LOCAL';
  /** ฝ่ายที่คนนี้เป็นผู้จัดการ (ผู้อนุมัติเข้าพื้นที่) */
  headOf: { id: number; name: string }[];
  /** หน่วยงานที่ผู้ติดตามคำขอ (TRACKER) ดูคำขอได้ */
  trackedUnitIds: number[];
}

type GateKind = 'ENTRANCE' | 'FACTORY';
const GATE_NAME: Record<GateKind, string> = { ENTRANCE: 'ป้อม 1 (โซนออฟฟิศ)', FACTORY: 'ป้อม 2 (โซนโรงงาน)' };

/** Which gate a security guard works at; the guard's gate page is then fixed to it. */
function GatePicker({ value, onChange }: { value: GateKind | null; onChange: (g: GateKind | null) => void }) {
  const opts: [GateKind | null, string, string][] = [
    ['ENTRANCE', GATE_NAME.ENTRANCE, 'ทางเข้าหลัก ทุกคนต้องผ่าน'],
    ['FACTORY', GATE_NAME.FACTORY, 'เข้า-ออกโซนโรงงาน'],
    [null, 'ไม่กำหนด', 'เลือกเองที่หน้าป้อม'],
  ];
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <div className="text-sm font-medium text-slate-700">ป้อมที่ รปภ. คนนี้ประจำ <span className="font-normal text-slate-500">(ไม่บังคับ)</span></div>
      <p className="mb-2 text-xs text-slate-500">ถ้าเปิดการตรวจตำแหน่ง (GPS) ไว้ ระบบจะใช้ป้อมที่ รปภ. ยืนอยู่จริงแทน ไม่ต้องตั้งค่านี้</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {opts.map(([g, name, sub]) => (
          <button key={name} type="button" onClick={() => onChange(g)}
            className={cx('rounded-xl border bg-white px-3 py-2 text-left text-sm transition', value === g ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-slate-200 hover:border-slate-300')}>
            <span className="block font-semibold text-slate-800">{name}</span>
            <span className="block text-xs text-slate-500">{sub}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Roles in workflow order, with a plain description of what each one can do. */
const ROLE_META: Record<RoleCode, { short: string; desc: string; icon: typeof Users; chip: string }> = {
  REQUESTER: { short: 'ผู้ขออนุญาต', desc: 'ยื่นคำขอพาบุคคลภายนอกเข้าพื้นที่', icon: FileText, chip: 'bg-sky-50 text-sky-700 ring-sky-200' },
  APPROVER: { short: 'ผู้จัดการฝ่าย', desc: 'อนุมัติคำขอของฝ่ายที่ตนเป็นผู้จัดการ', icon: BadgeCheck, chip: 'bg-violet-50 text-violet-700 ring-violet-200' },
  HR: { short: 'HR', desc: 'อนุมัติขั้น HR และดูแลปัญหาขาออก', icon: Users, chip: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  SAFETY: { short: 'จป.', desc: 'ประเมินความเสี่ยง อบรมความปลอดภัย', icon: HardHat, chip: 'bg-amber-50 text-amber-700 ring-amber-200' },
  SECURITY: { short: 'รปภ.', desc: 'สแกน QR บันทึกเข้า-ออกที่ป้อม', icon: Shield, chip: 'bg-slate-100 text-slate-700 ring-slate-300' },
  CLERK: { short: 'ธุรการ', desc: 'ดูรถเข้าพื้นที่รายวัน · รถอยู่โซนโรงงานเกิน 60 นาที (ไม่มีสิทธิ์อนุมัติ)', icon: Truck, chip: 'bg-teal-50 text-teal-700 ring-teal-200' },
  TRACKER: { short: 'ผู้ติดตามคำขอ', desc: 'ดูคำขอและสถานะของหน่วยงานที่กำหนด (ดูอย่างเดียว)', icon: Eye, chip: 'bg-cyan-50 text-cyan-700 ring-cyan-200' },
  ADMIN: { short: 'ผู้ดูแลระบบ', desc: 'ตั้งค่าระบบและกำหนดสิทธิ์ทุกอย่าง', icon: Settings, chip: 'bg-rose-50 text-rose-700 ring-rose-200' },
};
const ALL_ROLES = Object.keys(ROLE_META) as RoleCode[];

function RoleChip({ role }: { role: RoleCode }) {
  const m = ROLE_META[role];
  return <span className={cx('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', m.chip)}>{m.short}</span>;
}

/** Things an admin still has to fill in for this user before the role works. */
function missingSetup(u: UserRow): string[] {
  const out: string[] = [];
  if (!u.isActive) return out;
  if (u.roles.some((r) => r.role === 'APPROVER') && !u.headOf.length) out.push('ยังไม่กำหนดว่าเป็นผู้จัดการฝ่ายไหน');
  if (u.roles.some((r) => r.role === 'TRACKER') && !u.trackedUnitIds.length) out.push('ยังไม่เลือกหน่วยงานที่จะติดตาม');
  return out;
}

function Avatar({ name, muted }: { name: string; muted?: boolean }) {
  const ch = name.replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, '').trim().charAt(0) || '?';
  return (
    <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold', muted ? 'bg-slate-100 text-slate-400' : 'bg-brand-50 text-brand-700')}>
      {ch}
    </span>
  );
}

type RoleFilter = 'ALL' | RoleCode | 'SETUP';
type Editing = Partial<UserRow> & { password?: string; roleCodes: RoleCode[]; headOfIds: number[] };

function UsersTab() {
  // HR can view users, but only ADMIN may change accounts and roles (matches the API).
  const isAdmin = useAuth().user.roles.includes('ADMIN');
  const { data, reload } = useApi<UserRow[]>('/admin/users');
  const units = useApi<Division[]>('/master/divisions');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [importing, setImporting] = useState(false);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<RoleFilter>('ALL');
  const [showInactive, setShowInactive] = useState(false);

  const visible = useMemo(() => (data ?? []).filter((u) => showInactive || u.isActive), [data, showInactive]);
  const count = (f: RoleFilter) =>
    f === 'ALL' ? visible.length : f === 'SETUP' ? visible.filter((u) => missingSetup(u).length).length : visible.filter((u) => u.roles.some((r) => r.role === f)).length;
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return visible.filter((u) => {
      if (filter === 'SETUP' && !missingSetup(u).length) return false;
      if (filter !== 'ALL' && filter !== 'SETUP' && !u.roles.some((r) => r.role === filter)) return false;
      if (!s) return true;
      return [u.fullName, u.employeeCode, u.username, u.position ?? '', u.department?.name ?? ''].some((x) => x.toLowerCase().includes(s));
    });
  }, [visible, q, filter]);
  const inactiveCount = data?.filter((u) => !u.isActive).length ?? 0;
  const setupCount = count('SETUP');

  const edit = (u: UserRow) => isAdmin && setEditing({ ...u, roleCodes: u.roles.map((r) => r.role), headOfIds: u.headOf.map((d) => d.id) });

  return (
    <Card>
      <Intro>
        {isAdmin ? (
          <>พนักงานเข้าระบบด้วย<b>รหัสพนักงานและรหัสผ่าน CyberHRM</b>ได้เลย (ได้สิทธิ์ผู้ขออนุญาตอัตโนมัติ) · ให้สิทธิ์อื่นล่วงหน้าด้วยปุ่ม <b>“เพิ่มพนักงานจาก HR”</b> ·
            <b> “บัญชีภายใน”</b> สำหรับคนที่ไม่มีใน HR เช่น รปภ. บริษัทภายนอก · <b>กดที่แถวเพื่อแก้ไข</b></>
        ) : 'ดูได้อย่างเดียว — การเพิ่ม/แก้ไขผู้ใช้และสิทธิ์ทำได้เฉพาะผู้ดูแลระบบ'}
      </Intro>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="ค้นหาชื่อ รหัส ชื่อผู้ใช้ หน่วยงาน" />
        {isAdmin && (
          <div className="ml-auto flex gap-2">
            <Button size="sm" onClick={() => setImporting(true)}><UserPlus className="h-4 w-4" /> เพิ่มพนักงานจาก HR</Button>
            <Button size="sm" variant="outline" onClick={() => setEditing({ isActive: true, roleCodes: ['REQUESTER'], headOfIds: [], trackedUnitIds: [], source: 'LOCAL' })}>
              <Plus className="h-4 w-4" /> บัญชีภายใน
            </Button>
          </div>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {(['ALL', ...ALL_ROLES] as RoleFilter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={cx('rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset transition',
              filter === f ? 'bg-navy-800 text-white ring-navy-800' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}>
            {f === 'ALL' ? 'ทั้งหมด' : ROLE_META[f as RoleCode].short} <span className="opacity-70">{count(f)}</span>
          </button>
        ))}
        {setupCount > 0 && (
          <button onClick={() => setFilter('SETUP')}
            className={cx('flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset',
              filter === 'SETUP' ? 'bg-amber-500 text-white ring-amber-500' : 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100')}>
            <AlertTriangle className="h-3.5 w-3.5" /> ต้องตั้งค่าเพิ่ม {setupCount}
          </button>
        )}
        {inactiveCount > 0 && (
          <label className="ml-auto flex items-center gap-1.5 text-sm text-slate-600">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> แสดงบัญชีที่ปิดแล้ว ({inactiveCount})
          </label>
        )}
      </div>

      {!data ? <Spinner /> : !rows.length ? <Empty>ไม่พบผู้ใช้ที่ตรงกับการค้นหา</Empty> : (
        <Table head={['ผู้ใช้', 'หน่วยงาน', 'สิทธิ์', 'เข้าใช้ล่าสุด', '']}>
          {rows.map((u) => {
            const todo = missingSetup(u);
            return (
              <tr key={u.id} onClick={() => edit(u)} className={cx(isAdmin && 'cursor-pointer hover:bg-brand-50/50', !u.isActive && 'text-slate-400')}>
                <td className="px-3 py-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={u.fullName} muted={!u.isActive} />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800">
                        {u.fullName}
                        {!u.isActive && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">ปิดบัญชี</span>}
                      </div>
                      <div className="text-xs text-slate-500">
                        {u.employeeCode} · เข้าระบบด้วย <b className="font-medium text-slate-700">{u.username}</b>
                        <span className={cx('ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold', u.source === 'HRM' ? 'bg-green-50 text-green-700' : 'bg-slate-100 text-slate-600')}>
                          {u.source === 'HRM' ? 'จาก HR' : 'บัญชีภายใน'}
                        </span>
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <div>{u.department?.name ?? '-'}</div>
                  {u.position && <div className="text-xs text-slate-500">{u.position}</div>}
                </td>
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1">{u.roles.map((r) => <RoleChip key={r.role} role={r.role} />)}</div>
                  {u.gate && <div className="mt-1 text-xs text-slate-600">ประจำ {GATE_NAME[u.gate]}</div>}
                  {u.headOf.length > 0 && <div className="mt-1 text-xs text-slate-600">ผู้จัดการของ: {u.headOf.map((d) => d.name).join(', ')}</div>}
                  {u.trackedUnitIds.length > 0 && units.data && <div className="mt-1 text-xs text-slate-600">ติดตาม: {units.data.filter((d) => u.trackedUnitIds.includes(d.id)).map((d) => d.name).join(', ')}</div>}
                  {todo.map((t) => <div key={t} className="mt-1 flex items-center gap-1 text-xs font-medium text-amber-700"><AlertTriangle className="h-3 w-3" /> {t}</div>)}
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-xs">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : <span className="text-slate-400">ยังไม่เคยเข้า</span>}</td>
                <td className="px-3 py-3 text-right">{isAdmin && <ChevronRight className="ml-auto h-4 w-4 text-slate-300" />}</td>
              </tr>
            );
          })}
        </Table>
      )}
      {editing && <UserDialog initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void reload(); }} />}
      <HrmImportModal open={importing} onClose={() => setImporting(false)} onDone={reload} />
    </Card>
  );
}

function UserDialog({ initial, onClose, onSaved }: { initial: Editing; onClose: () => void; onSaved: () => void }) {
  const [editing, setEditing] = useState<Editing>(initial);
  const [error, setError] = useState<string | null>(null);
  const depts = useApi<{ id: number; name: string }[]>('/admin/master/departments');
  const divisions = useApi<Division[]>('/master/divisions');
  const fromHrm = editing.source === 'HRM';
  const isNew = !editing.id;
  const set = (patch: Partial<Editing>) => setEditing({ ...editing, ...patch });

  function toggleRole(r: RoleCode) {
    const on = !editing.roleCodes.includes(r);
    set({ roleCodes: on ? [...editing.roleCodes, r] : editing.roleCodes.filter((x) => x !== r) });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing.roleCodes.length) return setError('เลือกสิทธิ์อย่างน้อย 1 อย่าง');
    if (editing.roleCodes.includes('APPROVER') && !editing.headOfIds.length) return setError('เลือกฝ่ายที่คนนี้เป็นผู้จัดการอย่างน้อย 1 ฝ่าย');
    if (editing.roleCodes.includes('TRACKER') && !editing.trackedUnitIds?.length) return setError('เลือกหน่วยงานที่จะให้ติดตามอย่างน้อย 1 หน่วยงาน');
    const body = {
      employeeCode: editing.employeeCode ?? '',
      username: editing.username ?? '',
      fullName: editing.fullName ?? '',
      position: editing.position ?? undefined,
      departmentId: editing.departmentId ?? null,
      email: editing.email || undefined,
      phone: editing.phone ?? undefined,
      isActive: editing.isActive ?? true,
      roles: editing.roleCodes,
      gate: editing.gate ?? null,
      headOfDepartmentIds: editing.headOfIds,
      trackedUnitIds: editing.trackedUnitIds ?? [],
      ...(editing.password && { password: editing.password }),
    };
    try {
      if (editing.id) await api(`/admin/users/${editing.id}`, { method: 'PUT', body });
      else await api('/admin/users', { body });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const sectionTitle = (n: number, t: string, sub?: string) => (
    <div className="mb-3 flex items-baseline gap-2">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{n}</span>
      <span className="font-semibold text-navy-800">{t}</span>
      {sub && <span className="text-xs text-slate-500">{sub}</span>}
    </div>
  );

  return (
    <Modal open title={isNew ? 'เพิ่มบัญชีภายใน' : 'แก้ไขผู้ใช้'} onClose={onClose} wide>
      <form onSubmit={save} className="space-y-6">
        {/* 1. who */}
        {fromHrm ? (
          <section className="rounded-2xl bg-gradient-to-br from-brand-50 to-white p-4 ring-1 ring-brand-100">
            <div className="flex items-center gap-3">
              <Avatar name={editing.fullName ?? ''} />
              <div className="min-w-0">
                <div className="text-lg font-bold text-navy-800">{editing.fullName}</div>
                <div className="text-sm text-slate-600">{editing.position ?? '-'} · {editing.department?.name ?? '-'}</div>
              </div>
              <span className="ml-auto rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-semibold text-green-700 ring-1 ring-green-200">ข้อมูลจาก HR</span>
            </div>
            <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-slate-500">รหัสพนักงาน / ชื่อเข้าระบบ</dt><dd className="font-medium">{editing.employeeCode}</dd></div>
              <div><dt className="text-xs text-slate-500">เบอร์โทร</dt><dd className="font-medium">{editing.phone || '-'}</dd></div>
              <div><dt className="text-xs text-slate-500">อีเมล</dt><dd className="truncate font-medium">{editing.email || '-'}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-slate-500">ชื่อ ตำแหน่ง ฝ่าย และรหัสผ่านมาจาก CyberHRM (อัปเดตทุกครั้งที่ login) — ที่นี่แก้ได้เฉพาะสิทธิ์และการเปิด/ปิดบัญชี</p>
          </section>
        ) : (
          <section>
            {sectionTitle(1, 'ข้อมูลบัญชี', 'บัญชีภายใน — ไม่ได้มาจากระบบ HR')}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ชื่อ - สกุล" required><input className="input" value={editing.fullName ?? ''} onChange={(e) => set({ fullName: e.target.value })} required /></Field>
              <Field label="ตำแหน่ง"><input className="input" value={editing.position ?? ''} onChange={(e) => set({ position: e.target.value })} /></Field>
              <Field label="รหัสพนักงาน" required><input className="input" value={editing.employeeCode ?? ''} onChange={(e) => set({ employeeCode: e.target.value })} required /></Field>
              <Field label="หน่วยงาน">
                <select className="input" value={editing.departmentId ?? ''} onChange={(e) => set({ departmentId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">-</option>
                  {depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </Field>
              <Field label="เบอร์โทร"><input className="input" value={editing.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} /></Field>
              <Field label="อีเมล"><input type="email" className="input" value={editing.email ?? ''} onChange={(e) => set({ email: e.target.value })} /></Field>
            </div>
            <div className="mt-3 grid gap-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200 sm:grid-cols-2">
              <Field label="ชื่อผู้ใช้ (ใช้เข้าระบบ)" required><input className="input bg-white" value={editing.username ?? ''} onChange={(e) => set({ username: e.target.value })} required autoComplete="off" /></Field>
              <Field label={isNew ? 'รหัสผ่าน' : 'ตั้งรหัสผ่านใหม่'} required={isNew} hint={isNew ? 'อย่างน้อย 8 ตัวอักษร' : 'เว้นว่างไว้ถ้าไม่เปลี่ยน · อย่างน้อย 8 ตัวอักษร'}>
                <input type="password" className="input bg-white" value={editing.password ?? ''} onChange={(e) => set({ password: e.target.value })} required={isNew} minLength={8} autoComplete="new-password" />
              </Field>
            </div>
          </section>
        )}

        {/* 2. roles */}
        <section>
          {sectionTitle(fromHrm ? 1 : 2, 'สิทธิ์การใช้งาน', 'แตะเพื่อเลือก · เลือกได้หลายอย่าง')}
          <div className="grid gap-2 sm:grid-cols-2">
            {ALL_ROLES.map((r) => {
              const m = ROLE_META[r];
              const on = editing.roleCodes.includes(r);
              const Icon = m.icon;
              return (
                <button key={r} type="button" onClick={() => toggleRole(r)} aria-pressed={on}
                  className={cx('flex items-center gap-3 rounded-2xl border p-3 text-left transition',
                    on ? 'border-brand-500 bg-brand-50/60 ring-2 ring-brand-500/20' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50')}>
                  <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset', on ? m.chip : 'bg-slate-50 text-slate-400 ring-slate-200')}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cx('block text-sm font-semibold', on ? 'text-navy-800' : 'text-slate-700')}>{ROLE_LABEL[r]}</span>
                    <span className="block text-xs text-slate-500">{m.desc}</span>
                  </span>
                  <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white')}>
                    {on && <Check className="h-3.5 w-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>
          {editing.roleCodes.includes('SECURITY') && <div className="mt-3"><GatePicker value={editing.gate ?? null} onChange={(gate) => set({ gate })} /></div>}
          {editing.roleCodes.includes('APPROVER') && (
            <div className="mt-3"><HeadOfPicker divisions={divisions.data} selected={editing.headOfIds} userId={editing.id} onChange={(headOfIds) => set({ headOfIds })} /></div>
          )}
          {editing.roleCodes.includes('TRACKER') && (
            <div className="mt-3"><TrackedUnitsPicker divisions={divisions.data} selected={editing.trackedUnitIds ?? []} roles={editing.roleCodes} onChange={(trackedUnitIds) => set({ trackedUnitIds })} /></div>
          )}
        </section>

        {/* 3. account */}
        <section>
          {sectionTitle(fromHrm ? 2 : 3, 'สถานะบัญชี')}
          <Toggle on={editing.isActive ?? true} onChange={(isActive) => set({ isActive })} label="บัญชี"
            onText="เข้าระบบได้ตามสิทธิ์ที่เลือก" offText="เข้าระบบไม่ได้ — ประวัติและคำขอเดิมยังอยู่ครบ" />
        </section>

        {error && <Alert>{error}</Alert>}
        <FormFooter onCancel={onClose} />
      </form>
    </Modal>
  );
}

// ---------- approval routing: who heads each ฝ่าย ----------

interface Rule {
  id: number;
  departmentId: number | null;
  riskLevel: RiskLevel | null;
  approverUserId: number;
  priority: number;
  department: { name: string } | null;
  approver: { fullName: string };
}

/** Switch the จป. step of the approval chain on/off (ADMIN only; HR sees the state). */
function WorkflowSwitch() {
  const { hasRole } = useAuth();
  const { data, reload } = useApi<{ safetyStep: boolean }>('/master/workflow');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = hasRole('ADMIN');
  if (!data) return null;
  const on = data.safetyStep;

  async function toggle() {
    const next = !on;
    if (!confirm(next
      ? 'เปิดขั้นตอน จป. อีกครั้ง? คำขอที่ HR อนุมัติหลังจากนี้ จะเข้าป้อม 2 ได้เมื่อ จป. อนุญาตแล้วเท่านั้น (ป้อม 1 เข้าได้ทันที)'
      : 'ข้ามขั้นตอน จป.? คำขอที่ HR อนุมัติหลังจากนี้จะเข้าป้อม 2 ได้โดยไม่ต้องรอ จป. (ยังต้องอบรมผ่าน)')) return;
    setBusy(true);
    setError(null);
    try {
      await api('/admin/workflow', { method: 'PUT', body: { safetyStep: next } });
      void reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-navy-800">ขั้นตอน จป. ประเมินความเสี่ยง</div>
          <div className="mt-0.5 text-sm text-slate-600">
            {on
              ? 'เปิดอยู่ — HR อนุมัติแล้วออก QR เข้าป้อม 1 ได้ทันที · ป้อม 2 ต้องอบรมผ่านและ จป. อนุญาตก่อน'
              : 'ข้ามอยู่ — HR อนุมัติแล้วออก QR ทันที · ป้อม 2 ต้องอบรมผ่านเท่านั้น ไม่ต้องรอ จป.'}
          </div>
          {!on && <div className="mt-1 text-xs text-amber-700">คำขอที่ค้างรอ จป. อยู่ก่อนปิด ยังรอ จป. ประเมินตามเดิม</div>}
        </div>
        {isAdmin ? (
          <Button variant={on ? 'warning' : 'success'} onClick={toggle} disabled={busy}>
            {on ? 'ข้ามขั้นตอน จป.' : 'เปิดขั้นตอน จป.'}
          </Button>
        ) : (
          <span className="text-xs text-slate-500">เปลี่ยนได้เฉพาะผู้ดูแลระบบ</span>
        )}
      </div>
      {error && <Alert>{error}</Alert>}
    </Card>
  );
}

/**
 * One row per ฝ่าย with its heads. Adding/removing a head here writes the same approval_rules rows
 * (department, no risk level) as the "เป็นผู้จัดการของฝ่าย" picker in the user dialog.
 */
function HeadsTab() {
  // ADMIN and HR may add / rename / close ฝ่าย and add or remove heads (user, 14 ธ.ค. 2569).
  const isAdmin = useAuth().hasRole('HR');
  const [unitDialog, setUnitDialog] = useState<{ id?: number; name: string } | null>(null);
  const [headFor, setHeadFor] = useState<Division | null>(null);
  const divisions = useApi<Division[]>('/master/divisions');
  const rules = useApi<Rule[]>('/admin/approval-rules');
  const users = useApi<UserRow[]>('/admin/users');
  const [q, setQ] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const approvers = users.data?.filter((u) => u.isActive && u.roles.some((r) => r.role === 'APPROVER')) ?? [];

  // /master/divisions asks CyberHRM and can take seconds: wait for all three so a row never shows half-updated data.
  const reloadAll = () => Promise.all([divisions.reload(), rules.reload(), users.reload()]);
  const plainRule = (deptId: number, userId: number) => rules.data?.find((r) => r.departmentId === deptId && r.riskLevel === null && r.approverUserId === userId);
  const missing = divisions.data?.filter((d) => !d.approvers.length) ?? [];
  const shown = (divisions.data ?? []).filter((d) => (!onlyMissing || !d.approvers.length) && (!q.trim() || d.name.includes(q.trim())));
  // Rules the simple list can't show: risk-level rules or "any ฝ่าย" rules (kept from the old setup).
  const advanced = rules.data?.filter((r) => r.riskLevel !== null || r.departmentId === null) ?? [];

  async function run(deptId: number, fn: () => Promise<unknown>) {
    setBusy(deptId);
    setError(null);
    try {
      await fn();
      await reloadAll();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const removeHead = (d: Division, a: { id: number; fullName: string }) => {
    const rule = plainRule(d.id, a.id);
    if (!rule || !confirm(`เอา ${a.fullName} ออกจากผู้จัดการของ${d.name}?`)) return;
    void run(d.id, () => api(`/admin/approval-rules/${rule.id}`, { method: 'DELETE' }));
  };

  const closeUnit = (d: Division) => {
    if (!confirm(`ปิด "${d.name}"?\n\nฝ่ายนี้จะหายจากรายการในฟอร์มคำขอ (คำขอเก่าที่เลือกฝ่ายนี้ยังอยู่ครบ) — เพิ่มชื่อเดิมอีกครั้งเพื่อเปิดกลับได้`)) return;
    void run(d.id, () => api(`/admin/units/${d.id}`, { method: 'DELETE' }));
  };

  return (
    <Card>
      <Intro>
        คำขอจะส่งไปให้<b>ผู้จัดการของ “หน่วยงานต้นสังกัดของผู้ขออนุญาต”</b> (ผู้ยื่นเลือกในฟอร์ม) — ฝ่ายหนึ่งมีผู้จัดการได้หลายคน ทุกคนได้รับแจ้ง และคนใดคนหนึ่งอนุมัติก็ผ่าน
        · กด <b>“เพิ่มคน”</b> เพื่อเลือกพนักงาน (จากในระบบ หรือค้นจาก HR) — ระบบให้สิทธิ์ “ผู้จัดการฝ่าย” ให้เอง
      </Intro>
      {isAdmin && (
        <div className="mb-3 flex justify-end">
          <Button type="button" onClick={() => setUnitDialog({ name: '' })}><Plus className="h-4 w-4" /> เพิ่มฝ่าย / ส่วน</Button>
        </div>
      )}
      {divisions.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-green-50 p-3 ring-1 ring-green-200">
            <div className="text-2xl font-extrabold text-green-700">{divisions.data.length - missing.length}</div>
            <div className="text-sm text-green-800">ฝ่ายที่มีผู้จัดการแล้ว</div>
          </div>
          <button type="button" onClick={() => setOnlyMissing((v) => !v)} disabled={!missing.length}
            className={cx('rounded-2xl p-3 text-left ring-1 transition', missing.length ? 'bg-amber-50 ring-amber-200 hover:bg-amber-100' : 'bg-slate-50 ring-slate-200',
              onlyMissing && 'ring-2 ring-amber-500')}>
            <div className={cx('text-2xl font-extrabold', missing.length ? 'text-amber-700' : 'text-slate-400')}>{missing.length}</div>
            <div className={cx('text-sm', missing.length ? 'text-amber-800' : 'text-slate-500')}>
              ฝ่ายที่ยังไม่มีผู้จัดการ {missing.length > 0 && <span className="text-xs">({onlyMissing ? 'แสดงทั้งหมด' : 'กดเพื่อดู'})</span>}
            </div>
          </button>
          <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <div className="text-2xl font-extrabold text-navy-800">{approvers.length}</div>
            <div className="text-sm text-slate-600">คนที่มีสิทธิ์ผู้จัดการฝ่าย</div>
          </div>
        </div>
      )}
      {missing.length > 0 && (
        <div className="mb-3"><Alert kind="warning">ฝ่ายที่ยังไม่มีผู้จัดการ: คำขอที่เลือกฝ่ายนั้น<b>ผู้จัดการฝ่ายทุกคนในบริษัท</b>จะเห็นและอนุมัติได้ — ควรกำหนดผู้จัดการให้ครบ</Alert></div>
      )}
      <div className="mb-3"><SearchBox value={q} onChange={setQ} placeholder="ค้นหาฝ่าย" /></div>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      {!divisions.data || !rules.data ? <Spinner /> : !shown.length ? <Empty>ไม่พบฝ่าย</Empty> : (
        <ul className="divide-y divide-slate-100 rounded-2xl ring-1 ring-slate-200">
          {shown.map((d) => {
            return (
              <li key={d.id} className={cx('flex flex-col gap-2 p-3 transition sm:flex-row sm:items-center', !d.approvers.length && 'bg-amber-50/40', busy === d.id && 'opacity-50')}>
                <div className="flex min-w-0 items-center gap-2 sm:w-72 sm:shrink-0">
                  <Building2 className={cx('h-4 w-4 shrink-0', d.approvers.length ? 'text-brand-600' : 'text-amber-600')} />
                  <span className="font-medium text-slate-800">{d.name}</span>
                  {(divisions.data?.filter((x) => x.name === d.name).length ?? 0) > 1 && <span className="text-xs text-slate-400">({d.code})</span>}
                  {isAdmin && d.code.startsWith('APV-') && (
                    <span className="ml-auto flex shrink-0 sm:ml-1">
                      <button type="button" onClick={() => setUnitDialog({ id: d.id, name: d.name })} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-700" aria-label={`แก้ชื่อ ${d.name}`}><Pencil className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => closeUnit(d)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`ปิด ${d.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  {!d.approvers.length && <span className="text-sm font-medium text-amber-700">ยังไม่มีผู้จัดการ</span>}
                  {d.approvers.map((a) => {
                    const removable = isAdmin && !!plainRule(d.id, a.id);
                    return (
                      <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-violet-50 py-1 pl-3 pr-1.5 text-sm font-medium text-violet-800 ring-1 ring-inset ring-violet-200">
                        {a.fullName}
                        {!plainRule(d.id, a.id) && <span className="text-[11px] font-normal text-violet-500">(ตามสังกัด)</span>}
                        {removable && (
                          <button type="button" onClick={() => removeHead(d, a)} disabled={busy === d.id}
                            className="rounded-full p-0.5 text-violet-400 hover:bg-violet-100 hover:text-red-600" aria-label={`เอา ${a.fullName} ออก`}>
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
                {isAdmin && (
                  <Button type="button" variant="outline" size="sm" disabled={busy === d.id} onClick={() => setHeadFor(d)}>
                    <UserPlus className="h-4 w-4" /> {busy === d.id ? 'กำลังบันทึก…' : 'เพิ่มคน'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {unitDialog && <UnitDialog initial={unitDialog} onClose={() => setUnitDialog(null)} onSaved={() => { setUnitDialog(null); void reloadAll(); }} />}
      {headFor && (
        <AddHeadDialog unit={headFor} users={users.data ?? []} onClose={() => setHeadFor(null)}
          onSaved={() => { void reloadAll(); }} />
      )}
      <p className="mt-2 text-xs text-slate-500">“(ตามสังกัด)” = ยังไม่ได้กำหนดผู้จัดการของฝ่ายนี้ ระบบจึงใช้ผู้มีสิทธิ์ผู้จัดการฝ่ายที่สังกัดฝ่ายนี้ใน HR แทน — กด “เพิ่มผู้จัดการ” เพื่อกำหนดให้ชัดเจน</p>

      {advanced.length > 0 && (
        <details className="mt-4 rounded-2xl border border-slate-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-600">กฎแบบเก่า ({advanced.length}) — แยกตามระดับความเสี่ยง หรือใช้กับทุกฝ่าย</summary>
          <p className="mt-2 text-xs text-slate-500">ตั้งแต่ จป. ประเมินเป็นขั้นสุดท้าย กฎที่ระบุระดับความเสี่ยงจะไม่ถูกใช้แล้ว ลบทิ้งได้</p>
          <div className="mt-2">
            <Table head={['ฝ่าย', 'ระดับความเสี่ยง', 'ผู้อนุมัติ', '']}>
              {advanced.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2.5">{r.department?.name ?? 'ทุกฝ่าย'}</td>
                  <td className="px-3 py-2.5">{r.riskLevel ? RISK_LABEL[r.riskLevel] : 'ทุกระดับ'}</td>
                  <td className="px-3 py-2.5">{r.approver.fullName}</td>
                  <td className="px-3 py-2.5 text-right">
                    {isAdmin && (
                      <button onClick={async () => { if (confirm('ลบกฎนี้?')) { await api(`/admin/approval-rules/${r.id}`, { method: 'DELETE' }); reloadAll(); } }}
                        className="rounded p-1.5 text-red-500 hover:bg-red-50" aria-label="ลบ"><Trash2 className="h-4 w-4" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        </details>
      )}
    </Card>
  );
}

/** Add or rename an approval unit (ฝ่าย / ส่วน). */
function UnitDialog({ initial, onClose, onSaved }: { initial: { id?: number; name: string }; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(initial.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(initial.id ? `/admin/units/${initial.id}` : '/admin/units', { method: initial.id ? 'PUT' : 'POST', body: { name } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal open title={initial.id ? 'แก้ชื่อฝ่าย / ส่วน' : 'เพิ่มฝ่าย / ส่วน'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="ชื่อ (ตามที่จะแสดงในฟอร์มคำขอ)" required hint="เช่น ฝ่ายบริหารคลังสินค้า, ส่วนวิศวกรรม">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus required minLength={2} maxLength={120} />
        </Field>
        {!initial.id && <p className="text-xs text-slate-500">เพิ่มแล้วกด “เพิ่มคน” ที่แถวของฝ่ายนี้ เพื่อกำหนดผู้จัดการ — ระหว่างที่ยังไม่มีผู้จัดการ ผู้จัดการฝ่ายทุกคนในบริษัทจะเห็นคำขอของฝ่ายนี้</p>}
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" loading={busy}>บันทึก</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Pick a head for a unit: a user already in the system, or an employee searched in CyberHRM. */
function AddHeadDialog({ unit, users, onClose, onSaved }: { unit: Division; users: UserRow[]; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState('');
  const [hrRows, setHrRows] = useState<HrmEmployee[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [added, setAdded] = useState<number[]>([]);
  const isHead = (id: number | null) => !!id && (unit.approvers.some((a) => a.id === id) || added.includes(id));
  const term = q.trim().toLowerCase();
  const local = users
    .filter((u) => u.isActive && (!term || u.fullName.toLowerCase().includes(term) || u.employeeCode.toLowerCase().includes(term)))
    .sort((a, b) => Number(b.roles.some((r) => r.role === 'APPROVER')) - Number(a.roles.some((r) => r.role === 'APPROVER')) || a.fullName.localeCompare(b.fullName, 'th'))
    .slice(0, term ? 30 : 12);

  async function add(key: string, body: { userId?: number; employeeCode?: string }) {
    setBusy(key);
    setMessage(null);
    try {
      const r = await api<{ user: { id: number; fullName: string }; grantedRole: boolean }>(`/admin/units/${unit.id}/heads`, { body });
      setAdded((a) => [...a, r.user.id]);
      setHrRows((rs) => rs?.map((x) => (x.code === body.employeeCode ? { ...x, userId: r.user.id } : x)) ?? null);
      setMessage({ kind: 'success', text: `เพิ่ม ${r.user.fullName} เป็นผู้จัดการของ${unit.name}แล้ว${r.grantedRole ? ' (ให้สิทธิ์ “ผู้จัดการฝ่าย” แล้ว)' : ''}` });
      onSaved();
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }
  async function searchHr(e?: FormEvent) {
    e?.preventDefault();
    if (term.length < 2) return setMessage({ kind: 'error', text: 'พิมพ์ชื่อหรือรหัสพนักงานอย่างน้อย 2 ตัวอักษร' });
    setBusy('search');
    setMessage(null);
    try {
      setHrRows(await api<HrmEmployee[]>(`/admin/hrm/employees?q=${encodeURIComponent(q.trim())}`));
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }
  const row = (key: string, name: string, sub: string, already: boolean, onAdd: () => void, badge?: ReactNode) => (
    <li key={key} className="flex items-center gap-3 px-3 py-2.5">
      <Avatar name={name} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-slate-800">{name} {badge}</div>
        <div className="truncate text-xs text-slate-500">{sub}</div>
      </div>
      {already
        ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700"><Check className="h-3.5 w-3.5" /> เป็นผู้จัดการแล้ว</span>
        : <Button type="button" size="sm" loading={busy === key} disabled={!!busy} onClick={onAdd}><Plus className="h-4 w-4" /> เพิ่ม</Button>}
    </li>
  );

  return (
    <Modal open title={`เพิ่มผู้จัดการ — ${unit.name}`} onClose={onClose} wide>
      <form onSubmit={searchHr} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="พิมพ์ชื่อ หรือรหัสพนักงาน" value={q} onChange={(e) => { setQ(e.target.value); setHrRows(null); }} autoFocus />
        </div>
        <Button type="submit" variant="outline" loading={busy === 'search'}><Search className="h-4 w-4" /> ค้นใน HR</Button>
      </form>
      {message && <div className="mt-3"><Alert kind={message.kind}>{message.text}</Alert></div>}

      <h4 className="mb-1.5 mt-4 text-xs font-semibold text-slate-500">ผู้ใช้ในระบบ{!term && ' (ผู้มีสิทธิ์ผู้จัดการฝ่ายก่อน)'}</h4>
      {!local.length ? <p className="rounded-xl bg-slate-50 px-3 py-3 text-sm text-slate-500">ไม่พบในระบบ — กด “ค้นใน HR” เพื่อค้นพนักงานทั้งบริษัท</p> : (
        <ul className="divide-y divide-slate-100 rounded-2xl ring-1 ring-slate-200">
          {local.map((u) => row(`u${u.id}`, u.fullName, [u.employeeCode, u.position, u.department?.name].filter(Boolean).join(' · '), isHead(u.id),
            () => void add(`u${u.id}`, { userId: u.id }),
            u.roles.some((r) => r.role === 'APPROVER') ? <span className="ml-1 rounded-full bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-700">ผู้จัดการฝ่าย</span> : undefined))}
        </ul>
      )}

      {hrRows && (
        <>
          <h4 className="mb-1.5 mt-4 text-xs font-semibold text-slate-500">พบใน HR (CyberHRM) {hrRows.length} คน</h4>
          {!hrRows.length ? <p className="rounded-xl bg-slate-50 px-3 py-3 text-sm text-slate-500">ไม่พบพนักงานที่ยังทำงานอยู่</p> : (
            <ul className="divide-y divide-slate-100 rounded-2xl ring-1 ring-slate-200">
              {hrRows.map((e) => row(`h${e.code}`, e.fullName, [e.code, e.position, e.divisionName].filter(Boolean).join(' · '), isHead(e.userId),
                () => void add(`h${e.code}`, { employeeCode: e.code }),
                !e.userId ? <span className="ml-1 rounded-full bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-700">ยังไม่มีบัญชี — เพิ่มให้เลย</span> : undefined))}
            </ul>
          )}
        </>
      )}
      <div className="mt-4 flex justify-end"><Button type="button" variant="outline" onClick={onClose}>เสร็จแล้ว</Button></div>
    </Modal>
  );
}

// ---------- news ----------

interface NewsRow {
  id: number;
  title: string;
  body: string | null;
  category: 'ANNOUNCE' | 'GUIDELINE' | 'WARNING';
  publishedAt: string;
  isActive: boolean;
}
const NEWS_CAT = { ANNOUNCE: 'ประกาศ', GUIDELINE: 'แนวทางปฏิบัติ', WARNING: 'ข้อควรระวัง' };
const NEWS_CAT_STYLE = {
  ANNOUNCE: 'bg-sky-50 text-sky-700 ring-sky-200',
  GUIDELINE: 'bg-green-50 text-green-700 ring-green-200',
  WARNING: 'bg-amber-50 text-amber-700 ring-amber-200',
};

function NewsTab() {
  const { data, reload } = useApi<NewsRow[]>('/news/all');
  const [editing, setEditing] = useState<Partial<NewsRow> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const body = {
      title: editing.title ?? '',
      body: editing.body ?? '',
      category: editing.category ?? 'ANNOUNCE',
      publishedAt: editing.publishedAt?.slice(0, 10),
      isActive: editing.isActive ?? true,
    };
    try {
      if (editing.id) await api(`/news/${editing.id}`, { method: 'PUT', body });
      else await api('/news', { body });
      setEditing(null);
      void reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(n: NewsRow) {
    if (!confirm(`ลบข่าว "${n.title}" ถาวร?\n(ถ้าแค่ไม่อยากให้แสดง ให้ปิด "แสดงบนหน้าหลัก" แทน)`)) return;
    await api(`/news/${n.id}`, { method: 'DELETE' });
    setEditing(null);
    void reload();
  }

  return (
    <Card>
      <Intro>ข่าวที่ “แสดง” จะขึ้นบนหน้าหลักของทุกคน (5 ข่าวล่าสุดหมุนในแบนเนอร์) และหน้าข่าวสาร · กดที่แถวเพื่อแก้ไขหรือลบ</Intro>
      <div className="mb-3 flex">
        <Button size="sm" className="ml-auto" onClick={() => { setError(null); setEditing({ category: 'ANNOUNCE', isActive: true }); }}><Plus className="h-4 w-4" /> เพิ่มข่าว</Button>
      </div>
      {!data ? <Spinner /> : !data.length ? <Empty>ยังไม่มีข่าว</Empty> : (
        <Table head={['หัวข้อ', 'ประเภท', 'วันที่', 'สถานะ', '']}>
          {data.map((n) => (
            <tr key={n.id} onClick={() => { setError(null); setEditing(n); }} className={cx('cursor-pointer hover:bg-brand-50/50', !n.isActive && 'text-slate-400')}>
              <td className="px-3 py-3 font-medium">{n.title}</td>
              <td className="px-3 py-3"><span className={cx('rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', NEWS_CAT_STYLE[n.category])}>{NEWS_CAT[n.category]}</span></td>
              <td className="whitespace-nowrap px-3 py-3">{fmtDate(n.publishedAt)}</td>
              <td className="px-3 py-3"><ActivePill on={n.isActive} onText="แสดง" offText="ซ่อน" /></td>
              <td className="px-3 py-3 text-right"><ChevronRight className="ml-auto h-4 w-4 text-slate-300" /></td>
            </tr>
          ))}
        </Table>
      )}
      <Modal open={!!editing} title={editing?.id ? 'แก้ไขข่าว' : 'เพิ่มข่าว'} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={save} className="space-y-4">
            <Field label="หัวข้อ" required><input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} required autoFocus /></Field>
            <Field label="รายละเอียด"><textarea className="input min-h-28" value={editing.body ?? ''} onChange={(e) => setEditing({ ...editing, body: e.target.value })} /></Field>
            <div>
              <span className="mb-1.5 block text-sm font-medium text-slate-700">ประเภท</span>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(NEWS_CAT) as NewsRow['category'][]).map((k) => (
                  <button key={k} type="button" onClick={() => setEditing({ ...editing, category: k })}
                    className={cx('rounded-xl px-3 py-2 text-sm font-semibold ring-1 ring-inset transition',
                      editing.category === k ? cx(NEWS_CAT_STYLE[k], 'ring-2') : 'bg-white text-slate-500 ring-slate-200 hover:bg-slate-50')}>
                    {NEWS_CAT[k]}
                  </button>
                ))}
              </div>
            </div>
            <Field label="วันที่ประกาศ"><input type="date" className="input" value={editing.publishedAt?.slice(0, 10) ?? ''} onChange={(e) => setEditing({ ...editing, publishedAt: e.target.value })} /></Field>
            <Toggle on={editing.isActive ?? true} onChange={(isActive) => setEditing({ ...editing, isActive })} label="แสดงบนหน้าหลัก"
              onText="ทุกคนเห็นข่าวนี้" offText="ซ่อนไว้ ยังไม่ลบ" />
            {error && <Alert>{error}</Alert>}
            <FormFooter onCancel={() => setEditing(null)}
              left={editing.id && (
                <Button type="button" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => remove(editing as NewsRow)}>
                  <Trash2 className="h-4 w-4" /> ลบข่าว
                </Button>
              )} />
          </form>
        )}
      </Modal>
    </Card>
  );
}

// ---------- import employees from CyberHRM ----------

interface HrmEmployee {
  code: string;
  fullName: string;
  position: string | null;
  divisionId: number | null;
  divisionName: string | null;
  userId: number | null;
  roles: RoleCode[];
  gate: GateKind | null;
  headOfDepartmentIds: number[];
  trackedUnitIds: number[];
}

function HrmImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<HrmEmployee[] | null>(null);
  const [picked, setPicked] = useState<Record<string, RoleCode[]>>({});
  const [headOf, setHeadOf] = useState<Record<string, number[]>>({});
  const [tracked, setTracked] = useState<Record<string, number[]>>({});
  const [gates, setGates] = useState<Record<string, GateKind | null>>({});
  const divisions = useApi<Division[]>(open ? '/master/divisions' : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  async function search(e: FormEvent) {
    e.preventDefault();
    setBusy('search');
    setMessage(null);
    try {
      const found = await api<HrmEmployee[]>(`/admin/hrm/employees?q=${encodeURIComponent(q.trim())}`);
      setRows(found);
      setPicked(Object.fromEntries(found.map((x) => [x.code, x.roles.length ? x.roles : (['REQUESTER'] as RoleCode[])])));
      setHeadOf(Object.fromEntries(found.map((x) => [x.code, x.headOfDepartmentIds])));
      setTracked(Object.fromEntries(found.map((x) => [x.code, x.trackedUnitIds])));
      setGates(Object.fromEntries(found.map((x) => [x.code, x.gate])));
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function save(emp: HrmEmployee) {
    const roles = picked[emp.code] ?? [];
    if (!roles.length) return setMessage({ kind: 'error', text: 'เลือกสิทธิ์อย่างน้อย 1 อย่าง' });
    if (roles.includes('APPROVER') && !(headOf[emp.code] ?? []).length) {
      return setMessage({ kind: 'error', text: `เลือกฝ่ายที่ ${emp.fullName} เป็นผู้จัดการอย่างน้อย 1 ฝ่าย` });
    }
    if (roles.includes('TRACKER') && !(tracked[emp.code] ?? []).length) {
      return setMessage({ kind: 'error', text: `เลือกหน่วยงานที่จะให้ ${emp.fullName} ติดตามอย่างน้อย 1 หน่วยงาน` });
    }
    setBusy(emp.code);
    setMessage(null);
    try {
      const u = await api<{ id: number }>('/admin/hrm/employees', { body: { code: emp.code, roles, gate: gates[emp.code] ?? null, headOfDepartmentIds: headOf[emp.code] ?? [], trackedUnitIds: tracked[emp.code] ?? [] } });
      setRows((rs) => rs?.map((x) => (x.code === emp.code ? { ...x, userId: u.id, roles } : x)) ?? null);
      setMessage({ kind: 'success', text: `บันทึกสิทธิ์ของ ${emp.fullName} แล้ว` });
      onDone();
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const toggle = (emp: HrmEmployee, role: RoleCode) => {
    const on = !(picked[emp.code] ?? []).includes(role);
    setPicked((p) => ({ ...p, [emp.code]: on ? [...(p[emp.code] ?? []), role] : (p[emp.code] ?? []).filter((r) => r !== role) }));
    // First time APPROVER is ticked, suggest the employee's own ฝ่าย (they can change it).
    if (role === 'APPROVER' && on && !(headOf[emp.code] ?? []).length && emp.divisionId !== null) {
      const own = divisions.data?.find((d) => d.code === `HRM-${emp.divisionId}`);
      if (own) setHeadOf((h) => ({ ...h, [emp.code]: [own.id] }));
    }
  };

  return (
    <Modal open={open} title="เพิ่มพนักงานจากระบบ HR (CyberHRM)" onClose={onClose} wide>
      <form onSubmit={search} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="พิมพ์รหัสพนักงาน หรือชื่อ-นามสกุล แล้วกดค้นหา" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
        <Button type="submit" loading={busy === 'search'}>ค้นหา</Button>
      </form>
      {!rows && <p className="mt-3 text-sm text-slate-500">ค้นหาพนักงานที่ยังทำงานอยู่ แล้วแตะเลือกสิทธิ์ที่ต้องการ กด “เพิ่มเป็นผู้ใช้” — คนนั้นเข้าระบบด้วยรหัส HR ของตัวเองได้ทันที</p>}
      {message && <div className="mt-3"><Alert kind={message.kind}>{message.text}</Alert></div>}
      {rows && !rows.length && <Empty>ไม่พบพนักงานที่ยังทำงานอยู่</Empty>}
      {rows && rows.length > 0 && (
        <ul className="mt-4 space-y-3">
          {rows.map((emp) => (
            <li key={emp.code} className="rounded-2xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-3">
                <Avatar name={emp.fullName} />
                <div className="min-w-0">
                  <div className="font-semibold text-navy-800">{emp.fullName} <span className="font-normal text-slate-500">· {emp.code}</span></div>
                  <div className="text-sm text-slate-600">{emp.position ?? '-'}{emp.divisionName && ` · ฝ่าย${emp.divisionName}`}</div>
                </div>
                {emp.userId && <span className="ml-auto rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-medium text-green-700 ring-1 ring-green-200">มีในระบบแล้ว</span>}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {ALL_ROLES.map((r) => {
                  const on = picked[emp.code]?.includes(r) ?? false;
                  const Icon = ROLE_META[r].icon;
                  return (
                    <button key={r} type="button" onClick={() => toggle(emp, r)} aria-pressed={on}
                      className={cx('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ring-1 ring-inset transition',
                        on ? ROLE_META[r].chip : 'bg-white text-slate-500 ring-slate-200 hover:bg-slate-50')}>
                      {on ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />} {ROLE_META[r].short}
                    </button>
                  );
                })}
              </div>
              {picked[emp.code]?.includes('SECURITY') && (
                <div className="mt-3"><GatePicker value={gates[emp.code] ?? null} onChange={(g) => setGates((x) => ({ ...x, [emp.code]: g }))} /></div>
              )}
              {picked[emp.code]?.includes('APPROVER') && (
                <div className="mt-3">
                  <HeadOfPicker divisions={divisions.data} selected={headOf[emp.code] ?? []} userId={emp.userId ?? undefined} onChange={(ids) => setHeadOf((h) => ({ ...h, [emp.code]: ids }))} />
                </div>
              )}
              {picked[emp.code]?.includes('TRACKER') && (
                <div className="mt-3">
                  <TrackedUnitsPicker divisions={divisions.data} selected={tracked[emp.code] ?? []} roles={picked[emp.code]} onChange={(ids) => setTracked((t) => ({ ...t, [emp.code]: ids }))} />
                </div>
              )}
              <div className="mt-3 flex justify-end">
                <Button size="sm" loading={busy === emp.code} disabled={!!busy} onClick={() => save(emp)}>
                  <Check className="h-4 w-4" /> {emp.userId ? 'บันทึกสิทธิ์' : 'เพิ่มเป็นผู้ใช้'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// ---------- which ฝ่าย a manager heads ----------

/** Checklist of ฝ่าย for an approver. A ฝ่าย can have several managers; any one of them can approve. */
function HeadOfPicker({ divisions, selected, userId, onChange }: {
  divisions: Division[] | null;
  selected: number[];
  userId?: number;
  onChange: (ids: number[]) => void;
}) {
  return (
    <div className="rounded-2xl border border-violet-200 bg-violet-50/50 p-3">
      <div className="mb-2 text-sm font-medium text-navy-800">เป็นผู้จัดการ (ผู้อนุมัติเข้าพื้นที่) ของฝ่าย <span className="text-red-500">*</span></div>
      {!divisions ? (
        <span className="text-sm text-slate-500">กำลังโหลดรายชื่อฝ่าย...</span>
      ) : (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {divisions.map((d) => {
            const on = selected.includes(d.id);
            const others = d.approvers.filter((a) => a.id !== userId).map((a) => a.fullName);
            return (
              <label key={d.id} className={cx('flex cursor-pointer items-start gap-2 rounded-xl px-2 py-1.5 text-sm transition', on ? 'bg-white ring-1 ring-violet-300' : 'hover:bg-white/70')}>
                <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => onChange(e.target.checked ? [...selected, d.id] : selected.filter((x) => x !== d.id))} />
                <span>
                  <span className={cx(on && 'font-medium text-navy-800')}>{d.name}</span>
                  {others.length > 0 && (
                    <span className="block text-xs text-slate-500">{on ? `ร่วมกับ ${others.join(', ')}` : `มีผู้จัดการแล้ว: ${others.join(', ')}`}</span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      )}
      <p className="mt-2 text-xs text-slate-600">แต่ละฝ่ายมีผู้จัดการได้หลายคน — คำขอที่เลือกฝ่ายนี้จะส่งถึงทุกคน และคนใดคนหนึ่งอนุมัติก็ผ่าน</p>
    </div>
  );
}

/** Units whose requests a ผู้ติดตามคำขอ may follow (read-only; user, 17 ธ.ค. 2569). */
function TrackedUnitsPicker({ divisions, selected, roles, onChange }: {
  divisions: Division[] | null;
  selected: number[];
  roles: RoleCode[];
  onChange: (ids: number[]) => void;
}) {
  const seesAll = roles.filter((r) => ['SAFETY', 'APPROVER', 'HR', 'CLERK', 'ADMIN'].includes(r));
  return (
    <div className="rounded-2xl border border-cyan-200 bg-cyan-50/50 p-3">
      <div className="mb-2 text-sm font-medium text-navy-800">ติดตามคำขอของหน่วยงาน <span className="text-red-500">*</span></div>
      {!divisions ? (
        <span className="text-sm text-slate-500">กำลังโหลดรายชื่อหน่วยงาน...</span>
      ) : (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {divisions.map((d) => {
            const on = selected.includes(d.id);
            return (
              <label key={d.id} className={cx('flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-sm transition', on ? 'bg-white font-medium text-navy-800 ring-1 ring-cyan-300' : 'hover:bg-white/70')}>
                <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? [...selected, d.id] : selected.filter((x) => x !== d.id))} />
                {d.name}
              </label>
            );
          })}
        </div>
      )}
      <p className="mt-2 text-xs text-slate-600">เห็นคำขอที่ผู้ยื่นเลือกหน่วยงานเหล่านี้ พร้อมสถานะ — อนุมัติ แก้ไข หรือลบของคนอื่นไม่ได้ และไม่เห็นเลขบัตรประชาชนเต็ม</p>
      {seesAll.length > 0 && (
        <p className="mt-1 text-xs font-medium text-amber-700">คนนี้มีสิทธิ์ {seesAll.map((r) => ROLE_META[r].short).join(', ')} ด้วย ซึ่งเห็นคำขอของทุกหน่วยงานอยู่แล้ว</p>
      )}
    </div>
  );
}
