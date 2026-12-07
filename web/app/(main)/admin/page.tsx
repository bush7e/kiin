'use client';

import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, cx, Empty, Field, Modal, PageHeader, Spinner, Table } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, RISK_LABEL, ROLE_LABEL } from '@/lib/format';
import type { Division, RiskLevel, RoleCode } from '@/lib/types';

const TABS = [
  ['users', 'ผู้ใช้งานและสิทธิ์'],
  ['departments', 'หน่วยงาน'],
  ['visitor-types', 'ประเภทบุคคลภายนอก'],
  ['areas', 'พื้นที่'],
  ['measures', 'มาตรการควบคุม'],
  ['risk-criteria', 'หัวข้อประเมินความเสี่ยง'],
  ['rules', 'หัวหน้าฝ่าย (สายอนุมัติ)'],
  ['news', 'ข่าวสาร'],
] as const;
type Tab = (typeof TABS)[number][0];

export default function AdminPage() {
  const [tab, setTab] = useState<Tab>('users');
  return (
    <>
      <PageHeader title="ตั้งค่าระบบ" subtitle="จัดการผู้ใช้งาน สิทธิ์ ข้อมูลพื้นฐาน สายการอนุมัติ และข่าวสาร" />
      <div className="mb-4 flex flex-wrap gap-1 rounded-lg bg-white p-1 text-sm shadow-sm ring-1 ring-slate-200">
        {TABS.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={cx('rounded-md px-3 py-1.5 font-medium', tab === k ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100')}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'departments' && <MasterTab entity="departments" extra={['code']} />}
      {tab === 'visitor-types' && <MasterTab entity="visitor-types" extra={['sortOrder', 'requiresOtherText']} />}
      {tab === 'areas' && <MasterTab entity="areas" extra={['defaultRiskLevel']} />}
      {tab === 'measures' && <MasterTab entity="measures" extra={[]} />}
      {tab === 'risk-criteria' && (
        <MasterTab
          entity="risk-criteria"
          extra={['sortOrder']}
          note="หัวข้อที่ จป. ต้องให้ระดับความเสี่ยงในหน้าประเมินความเสี่ยง เรียงตามลำดับ — ใช้ “ปิดใช้งาน” แทนการลบ คำขอที่ประเมินไปแล้วจะยังแสดงชื่อหัวข้อเดิม"
        />
      )}
      {tab === 'rules' && <><WorkflowSwitch /><RulesTab /></>}
      {tab === 'news' && <NewsTab />}
    </>
  );
}

// ---------- generic master data ----------

type Extra = 'code' | 'sortOrder' | 'requiresOtherText' | 'defaultRiskLevel';
interface MasterRow {
  id: number;
  name: string;
  isActive: boolean;
  code?: string;
  sortOrder?: number;
  requiresOtherText?: boolean;
  defaultRiskLevel?: RiskLevel;
}
const EXTRA_LABEL: Record<Extra, string> = { code: 'รหัส', sortOrder: 'ลำดับ', requiresOtherText: 'ต้องระบุเพิ่ม', defaultRiskLevel: 'ความเสี่ยงตั้งต้น' };

function MasterTab({ entity, extra, note }: { entity: string; extra: Extra[]; note?: string }) {
  const { data, reload } = useApi<MasterRow[]>(`/admin/master/${entity}`);
  const [editing, setEditing] = useState<Partial<MasterRow> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const body = {
      name: editing.name ?? '',
      isActive: editing.isActive ?? true,
      ...(extra.includes('code') && { code: editing.code }),
      ...(extra.includes('sortOrder') && { sortOrder: Number(editing.sortOrder ?? 0) }),
      ...(extra.includes('requiresOtherText') && { requiresOtherText: !!editing.requiresOtherText }),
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

  const show = (row: MasterRow, k: Extra) =>
    k === 'requiresOtherText' ? (row[k] ? 'ใช่' : '-') : k === 'defaultRiskLevel' ? RISK_LABEL[row[k] ?? 'LOW'] : String(row[k] ?? '-');

  return (
    <Card actions={<Button size="sm" onClick={() => { setError(null); setEditing({ isActive: true }); }}><Plus className="h-4 w-4" /> เพิ่ม</Button>}>
      {note && <div className="mb-3"><Alert kind="info">{note}</Alert></div>}
      {!data ? <Spinner /> : (
        <Table head={['ชื่อ', ...extra.map((k) => EXTRA_LABEL[k]), 'สถานะ', '']}>
          {data.map((row) => (
            <tr key={row.id} className={cx(!row.isActive && 'text-slate-400')}>
              <td className="px-3 py-2.5">{row.name}</td>
              {extra.map((k) => <td key={k} className="px-3 py-2.5">{show(row, k)}</td>)}
              <td className="px-3 py-2.5">{row.isActive ? 'ใช้งาน' : 'ปิดใช้งาน'}</td>
              <td className="px-3 py-2.5 text-right">
                <button onClick={() => { setError(null); setEditing(row); }} className="rounded p-1.5 text-brand-600 hover:bg-brand-50"><Pencil className="h-4 w-4" /></button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Modal open={!!editing} title={editing?.id ? 'แก้ไข' : 'เพิ่มข้อมูล'} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={save} className="space-y-3">
            <Field label="ชื่อ" required><input className="input" value={editing.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required /></Field>
            {extra.includes('code') && <Field label="รหัส" required><input className="input" value={editing.code ?? ''} onChange={(e) => setEditing({ ...editing, code: e.target.value })} required /></Field>}
            {extra.includes('sortOrder') && <Field label="ลำดับการแสดง"><input type="number" className="input" value={editing.sortOrder ?? 0} onChange={(e) => setEditing({ ...editing, sortOrder: Number(e.target.value) })} /></Field>}
            {extra.includes('defaultRiskLevel') && (
              <Field label="ระดับความเสี่ยงตั้งต้น">
                <select className="input" value={editing.defaultRiskLevel ?? 'LOW'} onChange={(e) => setEditing({ ...editing, defaultRiskLevel: e.target.value as RiskLevel })}>
                  {(['LOW', 'MEDIUM', 'HIGH'] as const).map((r) => <option key={r} value={r}>{RISK_LABEL[r]}</option>)}
                </select>
              </Field>
            )}
            {extra.includes('requiresOtherText') && (
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!editing.requiresOtherText} onChange={(e) => setEditing({ ...editing, requiresOtherText: e.target.checked })} /> ต้องให้ผู้ขอระบุรายละเอียดเพิ่ม (เช่น "อื่นๆ")</label>
            )}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.isActive ?? true} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} /> เปิดใช้งาน</label>
            {error && <Alert>{error}</Alert>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setEditing(null)}>ยกเลิก</Button><Button type="submit">บันทึก</Button></div>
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
  /** ฝ่ายที่คนนี้เป็นหัวหน้า (ผู้อนุมัติเข้าพื้นที่) */
  headOf: { id: number; name: string }[];
}

type GateKind = 'ENTRANCE' | 'FACTORY';
const GATE_NAME: Record<GateKind, string> = { ENTRANCE: 'ป้อม 1 (โซนออฟฟิศ)', FACTORY: 'ป้อม 2 (โซนโรงงาน)' };

/** Which gate a security guard works at; the guard's gate page is then fixed to it. */
function GatePicker({ value, onChange }: { value: GateKind | null; onChange: (g: GateKind | null) => void }) {
  return (
    <label className="block rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      <span className="mb-1 block font-medium text-slate-700">ป้อมที่ รปภ. คนนี้ประจำ</span>
      <select className="input bg-white" value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as GateKind | null)}>
        <option value="">ไม่กำหนด (เลือกเองหน้างาน)</option>
        <option value="ENTRANCE">{GATE_NAME.ENTRANCE} — ทุกคนต้องผ่านก่อน</option>
        <option value="FACTORY">{GATE_NAME.FACTORY}</option>
      </select>
    </label>
  );
}

const ALL_ROLES: RoleCode[] = ['REQUESTER', 'SAFETY', 'APPROVER', 'HR', 'SECURITY', 'ADMIN'];

function UsersTab() {
  // HR can view users, but only ADMIN may change accounts and roles (matches the API).
  const isAdmin = useAuth().user.roles.includes('ADMIN');
  const { data, reload } = useApi<UserRow[]>('/admin/users');
  const depts = useApi<{ id: number; name: string }[]>('/admin/master/departments');
  const divisions = useApi<Division[]>('/master/divisions');
  const [editing, setEditing] = useState<(Partial<UserRow> & { password?: string; roleCodes: RoleCode[]; headOfIds: number[] }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fromHrm = editing?.source === 'HRM';

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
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
      ...(editing.password && { password: editing.password }),
    };
    try {
      if (editing.id) await api(`/admin/users/${editing.id}`, { method: 'PUT', body });
      else await api('/admin/users', { body });
      setEditing(null);
      void reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card
      actions={isAdmin && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setImporting(true)}><Search className="h-4 w-4" /> เพิ่มพนักงานจาก HR</Button>
          <Button size="sm" variant="outline" onClick={() => { setError(null); setEditing({ isActive: true, roleCodes: ['REQUESTER'], headOfIds: [], source: 'LOCAL' }); }}>
            <Plus className="h-4 w-4" /> บัญชีภายใน
          </Button>
        </div>
      )}
    >
      {isAdmin && (
        <div className="mb-3">
          <Alert kind="info">
            พนักงาน login ด้วยรหัสพนักงานและรหัสผ่านของ CyberHRM ได้เลย (ได้สิทธิ์ผู้ขออนุญาตอัตโนมัติ) — ใช้ “เพิ่มพนักงานจาก HR” เพื่อกำหนดสิทธิ์ จป. / HR / หัวหน้าฝ่าย / รปภ. ล่วงหน้า
            ส่วน “บัญชีภายใน” สำหรับคนที่ไม่มีในระบบ HR เช่น รปภ. บริษัทภายนอก
          </Alert>
        </div>
      )}
      {!isAdmin && <div className="mb-3"><Alert kind="info">ดูได้อย่างเดียว — การเพิ่ม/แก้ไขผู้ใช้และสิทธิ์ทำได้เฉพาะผู้ดูแลระบบ</Alert></div>}
      {!data ? <Spinner /> : (
        <Table head={['รหัส', 'ชื่อ - สกุล', 'ชื่อผู้ใช้', 'หน่วยงาน', 'สิทธิ์', 'เข้าใช้ล่าสุด', '']}>
          {data.map((u) => (
            <tr key={u.id} className={cx(!u.isActive && 'text-slate-400')}>
              <td className="px-3 py-2.5">{u.employeeCode}</td>
              <td className="px-3 py-2.5">{u.fullName}<div className="text-xs text-slate-500">{u.position}</div></td>
              <td className="px-3 py-2.5">
                {u.username}
                <span className={cx('ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold', u.source === 'HRM' ? 'bg-green-50 text-green-700' : 'bg-slate-100 text-slate-600')}>
                  {u.source === 'HRM' ? 'HR' : 'ภายใน'}
                </span>
              </td>
              <td className="px-3 py-2.5">{u.department?.name ?? '-'}</td>
              <td className="px-3 py-2.5">
                <div className="flex flex-wrap gap-1">{u.roles.map((r) => <span key={r.role} className="rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700">{ROLE_LABEL[r.role]}</span>)}</div>
                {u.gate && <div className="mt-1 text-xs text-slate-600">ประจำ {GATE_NAME[u.gate]}</div>}
                {u.roles.some((r) => r.role === 'SECURITY') && !u.gate && <div className="mt-1 text-xs text-amber-700">ยังไม่ได้กำหนดป้อมที่ประจำ</div>}
                {u.headOf.length > 0 && <div className="mt-1 text-xs text-slate-600">หัวหน้า: {u.headOf.map((d) => d.name).join(', ')}</div>}
                {u.roles.some((r) => r.role === 'APPROVER') && u.headOf.length === 0 && <div className="mt-1 text-xs text-amber-700">ยังไม่ได้กำหนดว่าเป็นหัวหน้าฝ่ายไหน</div>}
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-xs">{fmtDateTime(u.lastLoginAt)}</td>
              <td className="px-3 py-2.5 text-right">
                {isAdmin && <button onClick={() => { setError(null); setEditing({ ...u, roleCodes: u.roles.map((r) => r.role), headOfIds: u.headOf.map((d) => d.id) }); }} className="rounded p-1.5 text-brand-600 hover:bg-brand-50"><Pencil className="h-4 w-4" /></button>}
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Modal open={!!editing} title={editing?.id ? 'แก้ไขผู้ใช้' : 'เพิ่มผู้ใช้'} onClose={() => setEditing(null)} wide>
        {editing && (
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            {fromHrm && <div className="sm:col-span-2"><Alert kind="info">ข้อมูลพนักงานและรหัสผ่านมาจาก CyberHRM (อัปเดตทุกครั้งที่ login) — แก้ไขได้เฉพาะสิทธิ์และการเปิด/ปิดบัญชี</Alert></div>}
            <Field label="รหัสพนักงาน" required><input className="input" disabled={fromHrm} value={editing.employeeCode ?? ''} onChange={(e) => setEditing({ ...editing, employeeCode: e.target.value })} required /></Field>
            <Field label="ชื่อผู้ใช้ (สำหรับเข้าระบบ)" required><input className="input" disabled={fromHrm} value={editing.username ?? ''} onChange={(e) => setEditing({ ...editing, username: e.target.value })} required /></Field>
            <Field label="ชื่อ - สกุล" required><input className="input" disabled={fromHrm} value={editing.fullName ?? ''} onChange={(e) => setEditing({ ...editing, fullName: e.target.value })} required /></Field>
            <Field label="ตำแหน่ง"><input className="input" disabled={fromHrm} value={editing.position ?? ''} onChange={(e) => setEditing({ ...editing, position: e.target.value })} /></Field>
            <Field label="หน่วยงาน">
              <select className="input" disabled={fromHrm} value={editing.departmentId ?? ''} onChange={(e) => setEditing({ ...editing, departmentId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">-</option>
                {depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="อีเมล"><input type="email" className="input" disabled={fromHrm} value={editing.email ?? ''} onChange={(e) => setEditing({ ...editing, email: e.target.value })} /></Field>
            <Field label="เบอร์โทร"><input className="input" disabled={fromHrm} value={editing.phone ?? ''} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></Field>
            {!fromHrm && (
              <Field label={editing.id ? 'รหัสผ่านใหม่ (เว้นว่างถ้าไม่เปลี่ยน)' : 'รหัสผ่าน'} required={!editing.id} hint="อย่างน้อย 8 ตัวอักษร">
                <input type="password" className="input" value={editing.password ?? ''} onChange={(e) => setEditing({ ...editing, password: e.target.value })} required={!editing.id} minLength={8} autoComplete="new-password" />
              </Field>
            )}
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">สิทธิ์การใช้งาน</span>
              <div className="grid gap-2 sm:grid-cols-3">
                {ALL_ROLES.map((r) => (
                  <label key={r} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={editing.roleCodes.includes(r)}
                      onChange={(e) => setEditing({ ...editing, roleCodes: e.target.checked ? [...editing.roleCodes, r] : editing.roleCodes.filter((x) => x !== r) })} />
                    {ROLE_LABEL[r]}
                  </label>
                ))}
              </div>
            </div>
            {editing.roleCodes.includes('SECURITY') && (
              <div className="sm:col-span-2"><GatePicker value={editing.gate ?? null} onChange={(gate) => setEditing({ ...editing, gate })} /></div>
            )}
            {editing.roleCodes.includes('APPROVER') && (
              <div className="sm:col-span-2">
                <HeadOfPicker divisions={divisions.data} selected={editing.headOfIds} userId={editing.id} onChange={(headOfIds) => setEditing({ ...editing, headOfIds })} />
              </div>
            )}
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={editing.isActive ?? true} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} /> เปิดใช้งานบัญชี</label>
            {error && <div className="sm:col-span-2"><Alert>{error}</Alert></div>}
            <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={() => setEditing(null)}>ยกเลิก</Button><Button type="submit">บันทึก</Button></div>
          </form>
        )}
      </Modal>
      <HrmImportModal open={importing} onClose={() => setImporting(false)} onDone={reload} />
    </Card>
  );
}

// ---------- approval routing ----------

interface Rule {
  id: number;
  departmentId: number | null;
  riskLevel: RiskLevel | null;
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
      ? 'เปิดขั้นตอน จป. อีกครั้ง? คำขอที่ HR อนุมัติหลังจากนี้จะไปรอ จป. ประเมินก่อนออก QR'
      : 'ข้ามขั้นตอน จป.? คำขอที่ HR อนุมัติหลังจากนี้จะได้รับอนุญาตและออก QR ทันที โดยไม่มีการประเมินความเสี่ยง')) return;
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
    <Card className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-navy-800">ขั้นตอน จป. ประเมินความเสี่ยง</div>
          <div className="mt-0.5 text-sm text-slate-600">
            {on
              ? 'เปิดอยู่ — หัวหน้าฝ่าย → HR → จป. (จป. อนุญาตแล้วจึงออก QR)'
              : 'ข้ามอยู่ — หัวหน้าฝ่าย → HR (HR อนุมัติแล้วออก QR ทันที ไม่มีการประเมินความเสี่ยง)'}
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

function RulesTab() {
  const { data, reload } = useApi<Rule[]>('/admin/approval-rules');
  const users = useApi<UserRow[]>('/admin/users');
  const depts = useApi<{ id: number; name: string }[]>('/admin/master/departments');
  const [form, setForm] = useState({ departmentId: '', riskLevel: '', approverUserId: '' });
  const [error, setError] = useState<string | null>(null);
  const approvers = users.data?.filter((u) => u.isActive && u.roles.some((r) => r.role === 'APPROVER')) ?? [];

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api('/admin/approval-rules', {
        body: {
          departmentId: form.departmentId ? Number(form.departmentId) : null,
          riskLevel: form.riskLevel || null,
          approverUserId: Number(form.approverUserId),
        },
      });
      setForm({ departmentId: '', riskLevel: '', approverUserId: '' });
      void reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card>
      <Alert kind="info">
        กำหนดผู้จัดการของแต่ละฝ่าย — เมื่อผู้จัดการฝ่าย HR อนุมัติ ระบบจะส่งคำขอให้ผู้จัดการของ "ฝ่ายที่บุคคลภายนอกจะไปทำงาน" (ที่ผู้ยื่นเลือกในฟอร์ม) ตามกฎที่ตรงที่สุด
        (หน่วยงาน + ระดับความเสี่ยง → หน่วยงาน → ระดับความเสี่ยง → ทุกกรณี) ถ้าไม่มีกฎ ระบบใช้ผู้อนุมัติที่อยู่หน่วยงานเดียวกับผู้ยื่น
        ถ้ายังไม่พบ ผู้ที่มีสิทธิ์ผู้อนุมัติทุกคนจะเห็นคำขอ
      </Alert>
      <form onSubmit={add} className="my-4 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <select className="input" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
          <option value="">ทุกหน่วยงาน</option>
          {depts.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select className="input" value={form.riskLevel} onChange={(e) => setForm({ ...form, riskLevel: e.target.value })}>
          <option value="">ทุกระดับความเสี่ยง</option>
          {(['LOW', 'MEDIUM', 'HIGH'] as const).map((r) => <option key={r} value={r}>ความเสี่ยง{RISK_LABEL[r]}</option>)}
        </select>
        <select className="input" value={form.approverUserId} onChange={(e) => setForm({ ...form, approverUserId: e.target.value })} required>
          <option value="">เลือกผู้อนุมัติ</option>
          {approvers.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
        </select>
        <Button type="submit"><Plus className="h-4 w-4" /> เพิ่มกฎ</Button>
      </form>
      {error && <Alert>{error}</Alert>}
      {!data ? <Spinner /> : !data.length ? <Empty>ยังไม่มีกฎ</Empty> : (
        <Table head={['หน่วยงานผู้ขอ', 'ระดับความเสี่ยง', 'ผู้อนุมัติ', '']}>
          {data.map((r) => (
            <tr key={r.id}>
              <td className="px-3 py-2.5">{r.department?.name ?? 'ทุกหน่วยงาน'}</td>
              <td className="px-3 py-2.5">{r.riskLevel ? RISK_LABEL[r.riskLevel] : 'ทุกระดับ'}</td>
              <td className="px-3 py-2.5">{r.approver.fullName}</td>
              <td className="px-3 py-2.5 text-right">
                <button onClick={async () => { if (confirm('ลบกฎนี้?')) { await api(`/admin/approval-rules/${r.id}`, { method: 'DELETE' }); void reload(); } }}
                  className="rounded p-1.5 text-red-500 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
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

  return (
    <Card actions={<Button size="sm" onClick={() => { setError(null); setEditing({ category: 'ANNOUNCE', isActive: true }); }}><Plus className="h-4 w-4" /> เพิ่มข่าว</Button>}>
      {!data ? <Spinner /> : (
        <Table head={['หัวข้อ', 'ประเภท', 'วันที่', 'สถานะ', '']}>
          {data.map((n) => (
            <tr key={n.id} className={cx(!n.isActive && 'text-slate-400')}>
              <td className="px-3 py-2.5">{n.title}</td>
              <td className="px-3 py-2.5">{NEWS_CAT[n.category]}</td>
              <td className="px-3 py-2.5">{fmtDate(n.publishedAt)}</td>
              <td className="px-3 py-2.5">{n.isActive ? 'แสดง' : 'ซ่อน'}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right">
                <button onClick={() => { setError(null); setEditing(n); }} className="rounded p-1.5 text-brand-600 hover:bg-brand-50" aria-label="แก้ไข"><Pencil className="h-4 w-4" /></button>
                <button
                  onClick={async () => {
                    if (!confirm(`ลบข่าว "${n.title}" ถาวร?\n(ถ้าแค่ไม่อยากให้แสดง ให้แก้ไขแล้วเอาติ๊ก "แสดงบนหน้าหลัก" ออกแทน)`)) return;
                    await api(`/news/${n.id}`, { method: 'DELETE' });
                    void reload();
                  }}
                  className="rounded p-1.5 text-red-500 hover:bg-red-50"
                  aria-label="ลบ"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Modal open={!!editing} title={editing?.id ? 'แก้ไขข่าว' : 'เพิ่มข่าว'} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={save} className="space-y-3">
            <Field label="หัวข้อ" required><input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} required /></Field>
            <Field label="รายละเอียด"><textarea className="input min-h-24" value={editing.body ?? ''} onChange={(e) => setEditing({ ...editing, body: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="ประเภท">
                <select className="input" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value as NewsRow['category'] })}>
                  {Object.entries(NEWS_CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              <Field label="วันที่ประกาศ"><input type="date" className="input" value={editing.publishedAt?.slice(0, 10) ?? ''} onChange={(e) => setEditing({ ...editing, publishedAt: e.target.value })} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.isActive ?? true} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} /> แสดงบนหน้าหลัก</label>
            {error && <Alert>{error}</Alert>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setEditing(null)}>ยกเลิก</Button><Button type="submit">บันทึก</Button></div>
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
}

function HrmImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<HrmEmployee[] | null>(null);
  const [picked, setPicked] = useState<Record<string, RoleCode[]>>({});
  const [headOf, setHeadOf] = useState<Record<string, number[]>>({});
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
      return setMessage({ kind: 'error', text: `เลือกฝ่ายที่ ${emp.fullName} เป็นหัวหน้าอย่างน้อย 1 ฝ่าย` });
    }
    setBusy(emp.code);
    setMessage(null);
    try {
      const u = await api<{ id: number }>('/admin/hrm/employees', { body: { code: emp.code, roles, gate: gates[emp.code] ?? null, headOfDepartmentIds: headOf[emp.code] ?? [] } });
      setRows((rs) => rs?.map((x) => (x.code === emp.code ? { ...x, userId: u.id, roles } : x)) ?? null);
      setMessage({ kind: 'success', text: `บันทึกสิทธิ์ของ ${emp.fullName} แล้ว` });
      onDone();
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const toggle = (emp: HrmEmployee, role: RoleCode, on: boolean) => {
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
        <input className="input" placeholder="พิมพ์รหัสพนักงาน หรือชื่อ-นามสกุล" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <Button type="submit" loading={busy === 'search'}><Search className="h-4 w-4" /> ค้นหา</Button>
      </form>
      {message && <div className="mt-3"><Alert kind={message.kind}>{message.text}</Alert></div>}
      {rows && !rows.length && <Empty>ไม่พบพนักงานที่ยังทำงานอยู่</Empty>}
      {rows && rows.length > 0 && (
        <ul className="mt-4 space-y-3">
          {rows.map((emp) => (
            <li key={emp.code} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-navy-800">{emp.fullName} <span className="font-normal text-slate-500">· {emp.code}</span></div>
                  <div className="text-sm text-slate-600">{emp.position ?? '-'}{emp.divisionName && ` · ฝ่าย${emp.divisionName}`}</div>
                </div>
                {emp.userId && <span className="rounded bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">มีในระบบแล้ว</span>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                {ALL_ROLES.map((r) => (
                  <label key={r} className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={picked[emp.code]?.includes(r) ?? false} onChange={(e) => toggle(emp, r, e.target.checked)} />
                    {ROLE_LABEL[r]}
                  </label>
                ))}
                {picked[emp.code]?.includes('SECURITY') && (
                  <div className="mt-2 w-full"><GatePicker value={gates[emp.code] ?? null} onChange={(g) => setGates((x) => ({ ...x, [emp.code]: g }))} /></div>
                )}
                {picked[emp.code]?.includes('APPROVER') && (
                  <div className="mt-2 w-full">
                    <HeadOfPicker divisions={divisions.data} selected={headOf[emp.code] ?? []} userId={emp.userId ?? undefined} onChange={(ids) => setHeadOf((h) => ({ ...h, [emp.code]: ids }))} />
                  </div>
                )}
                <Button size="sm" className="ml-auto" loading={busy === emp.code} disabled={!!busy} onClick={() => save(emp)}>
                  {emp.userId ? 'บันทึกสิทธิ์' : 'เพิ่มเป็นผู้ใช้'}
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
    <div className="rounded-lg border border-brand-100 bg-brand-50 p-3">
      <div className="mb-2 text-sm font-medium text-navy-800">เป็นหัวหน้า (ผู้อนุมัติเข้าพื้นที่) ของฝ่าย <span className="text-red-500">*</span></div>
      {!divisions ? (
        <span className="text-sm text-slate-500">กำลังโหลดรายชื่อฝ่าย...</span>
      ) : (
        <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
          {divisions.map((d) => {
            const on = selected.includes(d.id);
            const others = d.approvers.filter((a) => a.id !== userId).map((a) => a.fullName);
            return (
              <label key={d.id} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => onChange(e.target.checked ? [...selected, d.id] : selected.filter((x) => x !== d.id))} />
                <span>
                  {d.name}
                  {others.length > 0 && (
                    <span className="ml-1 text-xs text-slate-500">{on ? `(ร่วมกับ ${others.join(', ')})` : `(มีหัวหน้าแล้ว: ${others.join(', ')})`}</span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      )}
      <p className="mt-2 text-xs text-slate-600">แต่ละฝ่ายมีหัวหน้าได้หลายคน — คำขอที่เลือกฝ่ายนี้จะส่งถึงทุกคน และคนใดคนหนึ่งอนุมัติก็ผ่านหลังผู้จัดการฝ่าย HR อนุมัติ</p>
    </div>
  );
}
