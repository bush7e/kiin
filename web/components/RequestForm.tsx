'use client';

import { Ban, Building2, CalendarClock, Car, Check, ClipboardList, FileText, GraduationCap, KeyRound, Paperclip, Plus, Save, Send, ShieldAlert, Tags, Trash2, UploadCloud, UserCheck, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ageOf, personKeyOf, nameKey } from '@/lib/person-key';
import { BirthDateInput } from './BirthDateInput';
import { api, useApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtIdCard, normalizeIdCard, validIdCard } from '@/lib/idcard';
import { fileSize, RISK_LABEL, todayIso } from '@/lib/format';
import type { Division, Master, RequestDetail } from '@/lib/types';
import { Alert, Button, cx, Field, Spinner } from './ui';
import { TrainingFormSection, type TrainingSetOption, validityLabel } from './training';
import { ZoneCardChip, ZonePicker } from './zone-card';
import { IdCardCopyField, type IdCardRead } from './idcard-copy';

interface VisitorRow {
  /** ชื่อเต็มที่ส่งไป API = คำนำหน้า + ชื่อ (สร้างจาก title/titleOther/name) */
  fullName: string;
  /** คำนำหน้าที่เลือก (TITLES), 'อื่นๆ' หรือ '' */
  title: string;
  titleOther: string;
  /** ชื่อ - สกุล ไม่รวมคำนำหน้า */
  name: string;
  position: string;
  /** kept from older requests only (the form no longer asks; the guard records it at ป้อม 1) */
  idCardNo: string;
  age: string;
  /** วันเกิด YYYY-MM-DD ('' = ยังไม่กรอก) */
  birthDate: string;
  /** รหัสอบรม 6 หลัก — มีหลังบันทึกแล้ว */
  code?: string | null;
  /** สำเนาบัตรประชาชนที่อัปโหลดแล้ว */
  copyId: number | null;
  /** UI only: fields just filled from the card (highlighted until edited) and the note shown under the copy */
  auto?: ('fullName' | 'idCardNo' | 'age')[];
  copyNote?: string | null;
  /** a card was attached before and removed — the next card replaces the values it filled */
  hadCopy?: boolean;
  /** รหัสรถใน `vehicles` ที่ผู้เข้าพื้นที่คนนี้นั่งมา, 'none' = ไม่ได้นำรถเข้ามา, '' = ยังไม่ได้เลือก */
  vehicle: string;
  /** โซนของคนที่ไม่ได้นำรถมา (คนในรถใช้โซนของรถ) */
  zone?: boolean | null;
}

/** รถหนึ่งคัน: กรอกทะเบียนครั้งเดียว แล้วให้ผู้เข้าพื้นที่แต่ละคนเลือกว่านั่งคันไหน (ทะเบียนถูกกระจายไปเก็บต่อคนตอนบันทึก) */
interface Vehicle {
  id: string;
  plate: string;
  /** โซนของรถคันนี้: true = บัตรเหลือง (เข้าโรงงาน), false = บัตรเขียว, null = ยังไม่เลือก */
  zone: boolean | null;
}

const NO_CAR = 'none';
const plateKey = (p: string) => p.replace(/\s+/g, '').toLowerCase();
const newVehicleId = () => `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

interface PendingFile {
  file: File;
  docSubject: string;
  docNo: string;
  docDate: string;
}

const MAX_FILE = 10 * 1024 * 1024;

/**
 * คำนำหน้าชื่อ (user, 12 ธ.ค. 2569): เลือกจากรายการ เพื่อให้ชื่อเขียนเหมือนกันทุกครั้ง — ระบบจำคนที่เคยมา/เคยอบรมด้วยชื่อเต็ม + วันเกิด.
 * ไทยต่อชื่อไม่เว้นวรรค (นายสมชาย), อังกฤษเว้นวรรค (Mr. John).
 */
export const TITLES = ['นาย', 'นาง', 'นางสาว', 'Mr.', 'Mrs.', 'Ms.'] as const;
export const OTHER_TITLE = 'อื่นๆ';
export function composeName(title: string, titleOther: string, name: string) {
  const t = (title === OTHER_TITLE ? titleOther : title).trim();
  const n = name.trim();
  if (!t || !n) return n;
  return /[A-Za-z.]$/.test(t) && /^[A-Za-z]/.test(n) ? `${t} ${n}` : `${t}${n}`;
}
/** Split a saved full name back into a known title + the rest (longest title first: นางสาว before นาง). */
function splitTitle(fullName: string): Pick<VisitorRow, 'title' | 'titleOther' | 'name'> {
  const s = fullName.trim();
  for (const t of [...TITLES].sort((a, b) => b.length - a.length)) {
    if (s.startsWith(t) && s.length > t.length) return { title: t, titleOther: '', name: s.slice(t.length).trim() };
  }
  return { title: '', titleOther: '', name: s };
}

const emptyVisitor = (vehicle = ''): VisitorRow => ({ fullName: '', title: '', titleOther: '', name: '', position: '', idCardNo: '', age: '', birthDate: '', copyId: null, vehicle });

const FIELD_TH = { fullName: 'ชื่อ', idCardNo: 'เลขบัตร', age: 'อายุ' } as const;

/**
 * Fill a visitor from what was read off the card. First card: only empty fields (or ones filled from a card before)
 * are filled, typed values are kept with a warning. Replacing the card: the new card wins — its values replace the old ones.
 */
function applyRead(row: VisitorRow, copyId: number | null, read: IdCardRead | null): VisitorRow {
  if (!copyId) return { ...row, copyId: null, copyNote: null, hadCopy: row.hadCopy || !!row.copyId };
  const replacing = (!!row.copyId && row.copyId !== copyId) || !!row.hadCopy;
  const next: VisitorRow = { ...row, copyId, auto: [], hadCopy: false };
  const found = { fullName: read?.fullName ?? null, idCardNo: read?.idCardNo ? fmtIdCard(read.idCardNo) : null, age: read?.age != null ? String(read.age) : null };
  const filled: (keyof typeof FIELD_TH)[] = [];
  const kept: (keyof typeof FIELD_TH)[] = [];
  for (const k of ['fullName', 'idCardNo', 'age'] as const) {
    const v = found[k];
    if (!v) continue;
    if (!(row[k] ?? '').trim() || replacing || row.auto?.includes(k)) {
      if ((row[k] ?? '').trim() === v) continue;
      next[k] = v;
      filled.push(k);
    } else if (normalizeIdCard(row[k]) !== normalizeIdCard(v) && row[k].trim() !== v) kept.push(k); // row[k] is non-empty here
  }
  next.auto = filled;
  const doc = read?.docType === 'passport' ? `พาสปอร์ต${read.nationality ? ` (${read.nationality})` : ''}: ` : '';
  const numWarn = read?.numberUncertain && filled.includes('idCardNo') ? ' — เลขพาสปอร์ตอาจอ่านผิด (เช่น O กับ 0) ตรวจทีละตัว' : '';
  const base = filled.length
    ? `กรอกให้แล้ว: ${filled.map((k) => FIELD_TH[k]).join(', ')} — กรุณาตรวจให้ตรงกับบัตร${kept.length ? ` (${kept.map((k) => FIELD_TH[k]).join(', ')} ที่กรอกไว้ไม่ตรงกับบัตร โปรดตรวจ)` : ''}`
    : kept.length
      ? `${kept.map((k) => FIELD_TH[k]).join(', ')} ที่กรอกไว้ไม่ตรงกับที่อ่านได้จากบัตร — โปรดตรวจ`
      : read && (read.fullName || read.idCardNo || read.age != null)
        ? null
        : 'อ่านข้อมูลจากรูปไม่ได้ — กรุณากรอกเอง (หรือถ่ายใหม่ให้ชัดและตรง; พาสปอร์ตให้เห็นแถบตัวอักษร 2 บรรทัดด้านล่างหน้าที่มีรูปครบ)';
  next.copyNote = base ? (filled.length ? doc : '') + base + numWarn : null;
  return next;
}

/** คำขอที่มีอยู่แล้ว (ร่าง/ส่งกลับ): คนที่ทะเบียนเหมือนกันถูกจัดเป็นรถคันเดียวกัน, คนที่ไม่มีทะเบียนคือไม่ได้นำรถเข้ามา */
function initialCars(existing?: RequestDetail): { vehicles: Vehicle[]; visitors: VisitorRow[] } {
  const vehicles: Vehicle[] = [];
  const visitors: VisitorRow[] = (existing?.visitors ?? []).map((v) => {
    const plate = (v.vehiclePlate ?? '').trim();
    let vehicle = NO_CAR;
    if (plate) {
      let car = vehicles.find((c) => plateKey(c.plate) === plateKey(plate));
      if (!car) {
        const saved = existing?.vehicles?.find((c) => plateKey(c.plate) === plateKey(plate));
        car = { id: `v${vehicles.length + 1}`, plate, zone: saved ? saved.factoryAccess : (v.factoryAccess ?? existing?.factoryAccess ?? null) };
        vehicles.push(car);
      }
      vehicle = car.id;
    }
    return { fullName: v.fullName, ...splitTitle(v.fullName), position: v.position ?? '', idCardNo: v.idCardNo ?? '', age: v.age != null ? String(v.age) : '', birthDate: v.birthDate?.slice(0, 10) ?? '', code: v.trainingCode ?? null, copyId: v.idCardCopyId ?? null, vehicle, zone: vehicle === NO_CAR ? (v.factoryAccess ?? existing?.factoryAccess ?? null) : null };
  });
  if (!visitors.length) {
    const first = emptyVisitor('v1');
    const head = existing?.applicantName?.trim() ? splitTitle(existing.applicantName) : null;
    return { vehicles: [{ id: 'v1', plate: '', zone: null }], visitors: [head ? { ...first, ...head, fullName: existing!.applicantName.trim() } : first] };
  }
  // หัวหน้าคณะ (ชื่อผู้ขออนุญาต) is always row 1 (user, 12 ธ.ค. 2569): move them up, or add them if an older request did not list them.
  const key = nameKey(existing?.applicantName ?? '');
  if (key) {
    const at = visitors.findIndex((v) => nameKey(v.fullName) === key);
    if (at > 0) visitors.unshift(...visitors.splice(at, 1));
    else if (at < 0) visitors.unshift({ ...emptyVisitor(NO_CAR), ...splitTitle(existing!.applicantName), fullName: existing!.applicantName.trim() });
  }
  return { vehicles, visitors };
}

/** Highlight for a field the card reader just filled — until the employee edits it. */
const autoCls = 'border-amber-300 bg-amber-50 ring-1 ring-amber-200';

/** Completion of one part of the form: shown in its header and in the step bar. */
type PartState = 'done' | 'todo' | 'optional';

function StatePill({ state }: { state: PartState }) {
  if (state === 'done') return <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700"><Check className="h-3.5 w-3.5" /> ครบแล้ว</span>;
  if (state === 'optional') return <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">ไม่บังคับ</span>;
  return <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700">ยังไม่ครบ</span>;
}

function Section({ id, no, title, hint, icon, state, right, children }: { id: string; no: number; title: string; hint?: string; icon?: ReactNode; state?: PartState; right?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-32 overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-gradient-to-r from-brand-50 to-white px-4 py-3.5 sm:px-6">
        <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-sm', state === 'done' ? 'bg-green-600' : 'bg-brand-600')}>
          {state === 'done' ? <Check className="h-5 w-5" /> : no}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold tracking-wide text-brand-600">ส่วนที่ {no}</div>
          <h2 className="flex items-center gap-2 font-semibold leading-snug text-navy-800">{icon}{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        </div>
        {state && <StatePill state={state} />}
        {right && <div className="flex w-full flex-wrap justify-end gap-2 lg:w-auto">{right}</div>}
      </header>
      <div className="space-y-5 p-4 sm:p-6">{children}</div>
    </section>
  );
}

/** A labelled box inside a section, to keep related fields together. */
function Group({ icon, title, note, children }: { icon: ReactNode; title: string; note?: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
      <h3 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-semibold text-navy-800">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-brand-600 ring-1 ring-slate-200">{icon}</span>
        {title} {note && <span className="text-xs font-normal text-slate-500">{note}</span>}
      </h3>
      {children}
    </div>
  );
}

/** Step bar at the top: every part with its state; a click scrolls to it. */
function StepBar({ parts }: { parts: { id: string; no: number; label: string; state: PartState }[] }) {
  const need = parts.filter((p) => p.state !== 'optional');
  const done = need.filter((p) => p.state === 'done').length;
  return (
    <nav className="sticky top-16 z-20 -mx-3 border-b border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
      <div className="mb-1.5 flex items-center gap-3 text-xs">
        <span className="font-semibold text-navy-800">กรอกแล้ว {done}/{need.length} ส่วน</span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
          <span className="block h-full rounded-full bg-green-500 transition-all" style={{ width: `${need.length ? (done / need.length) * 100 : 0}%` }} />
        </span>
      </div>
      <ol className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
        {parts.map((p) => (
          <li key={p.id} className="shrink-0">
            <button type="button" onClick={() => document.getElementById(p.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className={cx('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition hover:shadow-sm',
                p.state === 'done' ? 'border-green-200 bg-green-50 text-green-800' : p.state === 'optional' ? 'border-slate-200 bg-white text-slate-500' : 'border-amber-200 bg-amber-50 text-amber-800')}>
              <span className={cx('flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold text-white', p.state === 'done' ? 'bg-green-600' : p.state === 'optional' ? 'bg-slate-400' : 'bg-amber-500')}>
                {p.state === 'done' ? <Check className="h-3 w-3" /> : p.no}
              </span>
              {p.label}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function SubHead({ title, note, right }: { title: string; note?: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-navy-800">
        {title} {note && <span className="font-normal text-slate-500">{note}</span>}
      </h3>
      {right}
    </div>
  );
}

/** Training set fixed by the visitor type (user, 14 ธ.ค. 2569): the type's own set, or for "อื่นๆ" the chosen sub-choice. null = pick by hand. */
function autoTrainingSetId(types: { id: number; requiresOtherText: boolean; trainingSetId: number | null }[], sets: { id: number; name: string }[], typeId: number, other: string, custom: boolean) {
  const t = types.find((x) => x.id === typeId);
  if (!t) return null;
  if (t.requiresOtherText) {
    if (custom) return null;
    const mapped = new Set(types.map((x) => x.trainingSetId).filter(Boolean));
    return sets.find((s) => !mapped.has(s.id) && s.name === other)?.id ?? null;
  }
  return sets.some((s) => s.id === t.trainingSetId) ? t.trainingSetId : null;
}

export function RequestForm({ existing }: { existing?: RequestDetail }) {
  const router = useRouter();
  const { user, refreshTasks } = useAuth();
  const master = useApi<Master>('/master');
  const divisions = useApi<Division[]>('/master/divisions');
  const trainingSets = useApi<TrainingSetOption[]>('/training/sets');
  // Set by section 7: every visitor holds a valid pass for the chosen training set.
  const [trainingOk, setTrainingOk] = useState(false);
  // "อื่นๆ" → "ระบุเอง" was picked (free text, no training set chosen for them).
  const [otherCustom, setOtherCustom] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);
  const [hostConfirmed, setHostConfirmed] = useState(false);
  const [init] = useState(() => initialCars(existing));
  const [vehicles, setVehicles] = useState<Vehicle[]>(init.vehicles);

  const [f, setF] = useState(() => ({
    applicantName: existing?.applicantName ?? '',
    applicantOrg: existing?.applicantOrg ?? '',
    applicantAddress: existing?.applicantAddress ?? '',
    applicantPhone: existing?.applicantPhone ?? '',
    visitDateFrom: existing?.visitDateFrom.slice(0, 10) ?? todayIso(),
    visitDateTo: existing?.visitDateTo.slice(0, 10) ?? todayIso(),
    timeFrom: existing?.timeFrom ?? '08:30',
    timeTo: existing?.timeTo ?? '16:30',
    purpose: existing?.purpose ?? '',
    photoRequested: existing?.photoRequested ?? false,
    photoReason: existing?.photoReason ?? '',
    visitorTypeId: existing?.visitorTypeId ?? 0,
    approvalDepartmentId: existing?.approvalDepartmentId ?? 0,
    visitorTypeOther: existing?.visitorTypeOther ?? '',
    areaOther: existing?.areaOther ?? '',
    factoryAccess: (existing?.factoryAccess ?? null) as boolean | null,
    hasAttachment: existing?.hasAttachment ?? false,
    trainingSetId: existing?.trainingSetId ?? 0,
  }));
  // A draft saved with another set follows its visitor type's set once the lists are loaded.
  useEffect(() => {
    const id = autoTrainingSetId(master.data?.visitorTypes ?? [], trainingSets.data ?? [], f.visitorTypeId, f.visitorTypeOther, otherCustom);
    if (id && id !== f.trainingSetId) setF((p) => ({ ...p, trainingSetId: id }));
  }, [master.data, trainingSets.data, f.visitorTypeId, f.visitorTypeOther, f.trainingSetId, otherCustom]);
  const [areaOtherOn, setAreaOtherOn] = useState(!!existing?.areaOther);
  const [areaIds, setAreaIds] = useState<number[]>(existing?.areas.map((a) => a.area.id) ?? []);
  const [visitors, setVisitors] = useState<VisitorRow[]>(init.visitors);
  // หัวหน้าคณะ (user, 12 ธ.ค. 2569): typed once at the top (part 1) = visitor row 1 — takes the quiz, gets a QR and is row 1 on the FM form.
  const head = visitors[0];
  const headName = head?.fullName.trim() ?? '';
  // ประวัติพฤติกรรมที่ HR บันทึก (user, 14 ธ.ค. 2569): the host sees only "has a record, N times" per typed person.
  const [history, setHistory] = useState<Record<string, number>>({});
  const historyKey = visitors.filter((v) => v.fullName.trim() && v.birthDate).map((v) => `${v.fullName.trim()}|${v.birthDate}`).join('\n');
  useEffect(() => {
    if (!historyKey) return;
    const people = historyKey.split('\n').map((k) => ({ fullName: k.slice(0, k.lastIndexOf('|')), birthDate: k.slice(k.lastIndexOf('|') + 1) }));
    const t = setTimeout(() => {
      api<number[]>('/requests/history-check', { body: { people } })
        .then((counts) => setHistory(Object.fromEntries(people.map((p, i) => [`${p.fullName}|${p.birthDate}`, counts[i] ?? 0]))))
        .catch(() => undefined);
    }, 600);
    return () => clearTimeout(t);
  }, [historyKey]);
  const historyOf = (v: VisitorRow) => history[`${v.fullName.trim()}|${v.birthDate}`] ?? 0;
  const [attachments, setAttachments] = useState(existing?.attachments ?? []);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [dragging, setDragging] = useState(false);
  // Kept apart from `error` so the form-edit effect below doesn't wipe it as the file list changes.
  const [fileError, setFileError] = useState<string | null>(null);
  const fileCount = attachments.length + pending.length;

  function addFiles(files: File[]) {
    const tooBig = files.filter((x) => x.size > MAX_FILE);
    setFileError(tooBig.length ? `ไฟล์ใหญ่เกิน 10 MB: ${tooBig.map((x) => x.name).join(', ')}` : null);
    setPending((ps) => [...ps, ...files.filter((x) => x.size <= MAX_FILE).map((file) => ({ file, docSubject: '', docNo: '', docDate: '' }))]);
  }

  // A message from the last submit attempt is stale once the user edits the form.
  useEffect(() => setError(null), [f, areaIds, visitors, vehicles, pending, hostConfirmed]);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const setVisitor = (i: number, k: 'fullName' | 'position' | 'idCardNo' | 'age' | 'birthDate' | 'vehicle', v: string) =>
    setVisitors((rows) => rows.map((r, j) => (j === i ? { ...r, [k]: v, auto: r.auto?.filter((a) => a !== k) } : r)));
  const setNamePart = (i: number, patch: Partial<Pick<VisitorRow, 'title' | 'titleOther' | 'name'>>) =>
    setVisitors((rows) => rows.map((r, j) => {
      if (j !== i) return r;
      const n = { ...r, ...patch };
      return { ...n, fullName: composeName(n.title, n.titleOther, n.name), auto: r.auto?.filter((a) => a !== 'fullName') };
    }));
  const setCopy = (i: number, copyId: number | null, read: IdCardRead | null) =>
    setVisitors((rows) => rows.map((r, j) => (j === i ? (({ ...x }) => ({ ...x, ...splitTitle(x.fullName) }))(applyRead(r, copyId, read)) : r)));

  const setPlate = (id: string, plate: string) => setVehicles((cs) => cs.map((c) => (c.id === id ? { ...c, plate } : c)));
  const addVehicle = () => setVehicles((cs) => [...cs, { id: newVehicleId(), plate: '', zone: null }]);
  const setCarZone = (id: string, zone: boolean) => setVehicles((cs) => cs.map((c) => (c.id === id ? { ...c, zone } : c)));
  const removeVehicle = (id: string) => {
    setVehicles((cs) => cs.filter((c) => c.id !== id));
    setVisitors((rows) => rows.map((r) => (r.vehicle === id ? { ...r, vehicle: '' } : r)));
  };
  const noOneHasCar = () => {
    setVehicles([]);
    setVisitors((rows) => rows.map((r) => ({ ...r, vehicle: NO_CAR })));
  };
  const plateOf = (v: VisitorRow) => (v.vehicle === NO_CAR ? '' : (vehicles.find((c) => c.id === v.vehicle)?.plate.trim() ?? ''));

  if (!master.data) return <Spinner />;
  const types = master.data.visitorTypes;
  // Only switched-on sets need training; a set switched off after the draft was saved no longer blocks sending.
  const activeSet = trainingSets.data?.find((x) => x.id === f.trainingSetId) ?? null;
  // Visitor type → training set (user, 14 ธ.ค. 2569): each type points to its set; "อื่นๆ" offers the sets no type points to.
  const mappedSetIds = new Set(types.map((t) => t.trainingSetId).filter((x): x is number => !!x));
  const otherSets = (trainingSets.data ?? []).filter((s) => !mappedSetIds.has(s.id));
  const selectedType = types.find((t) => t.id === f.visitorTypeId) ?? null;
  const isOtherType = !!selectedType?.requiresOtherText;
  const otherIsCustom = isOtherType && (otherCustom || (!!f.visitorTypeOther.trim() && !otherSets.some((s) => s.name === f.visitorTypeOther)));
  const setAvailable = (id: number | null) => !!id && !!trainingSets.data?.some((s) => s.id === id);
  const pickType = (t: (typeof types)[number]) => {
    setOtherCustom(false);
    setF((p) => ({
      ...p,
      visitorTypeId: t.id,
      visitorTypeOther: t.requiresOtherText ? p.visitorTypeOther : '',
      trainingSetId: setAvailable(t.trainingSetId)
        ? t.trainingSetId!
        : t.requiresOtherText
          ? (otherSets.find((s) => s.name === p.visitorTypeOther)?.id ?? 0)
          : p.trainingSetId,
    }));
  };
  const pickOther = (s: TrainingSetOption | null) => {
    setOtherCustom(!s);
    setF((p) => ({ ...p, visitorTypeOther: s ? s.name : '', trainingSetId: s ? s.id : 0 }));
  };
  // The set decided by the type (or the "อื่นๆ" choice): shown alone (user, 14 ธ.ค. 2569). null = the requester picks from the list.
  const autoSetId = autoTrainingSetId(types, trainingSets.data ?? [], f.visitorTypeId, f.visitorTypeOther, otherCustom);
  const autoSet = (trainingSets.data ?? []).find((s) => s.id === autoSetId) ?? null;
  // Training is keyed by name + birth date (rows from before 12 ธ.ค. 2569 without a birth date: by ID number).
  const trainees = visitors.map((v) => ({ fullName: v.fullName, idCardNo: v.birthDate && v.fullName.trim() ? personKeyOf(v.fullName, v.birthDate) : v.idCardNo }));

  // Completion of each part (step bar + section headers). Mirrors the submit checks below.
  const used = (c: Vehicle) => visitors.some((v) => v.vehicle === c.id);
  const state: Record<'general' | 'cars' | 'people' | 'purpose' | 'type' | 'training', PartState> = {
    general: f.visitDateFrom && f.visitDateTo && f.timeFrom && f.timeTo && headName && head?.title && (head.title !== OTHER_TITLE || head.titleOther.trim())
      && f.applicantOrg.trim() && f.applicantAddress.trim() && f.applicantPhone.trim() ? 'done' : 'todo',
    cars: vehicles.every((c) => !used(c) || (c.plate.trim() && c.zone != null)) && visitors.every((v) => v.vehicle) ? 'done' : 'todo',
    people: visitors.length > 0 && visitors.every((v) => v.fullName.trim() && v.title && (v.title !== OTHER_TITLE || v.titleOther.trim()) && v.position.trim() && v.birthDate && v.vehicle && (v.vehicle !== NO_CAR || v.zone != null)) ? 'done' : 'todo',
    purpose: f.approvalDepartmentId && f.purpose.trim() && (areaIds.length || areaOtherOn) && (!areaOtherOn || f.areaOther.trim()) && (!f.photoRequested || f.photoReason.trim()) ? 'done' : 'todo',
    type: f.visitorTypeId && (!isOtherType || f.visitorTypeOther.trim()) ? 'done' : 'todo',
    training: trainingOk ? 'done' : 'optional',
  };
  const days = f.visitDateFrom && f.visitDateTo ? Math.round((Date.parse(f.visitDateTo) - Date.parse(f.visitDateFrom)) / 86400000) + 1 : 0;
  const parts: { id: string; no: number; label: string; state: PartState }[] = [
    { id: 'part-general', no: 1, label: 'วัน-เวลา / ผู้ขอ', state: state.general },
    { id: 'part-cars', no: 2, label: 'รถ / โซน', state: state.cars },
    { id: 'part-people', no: 3, label: 'รายชื่อ', state: state.people },
    { id: 'part-purpose', no: 4, label: 'วัตถุประสงค์', state: state.purpose },
    { id: 'part-type', no: 5, label: 'ประเภท', state: state.type },
    { id: 'part-files', no: 6, label: 'เอกสาร', state: 'optional' },
    ...(activeSet ? [{ id: 'part-training', no: 7, label: 'อบรม', state: state.training }] : []),
  ];

  async function save(e: FormEvent, mode: 'draft' | 'submit') {
    e.preventDefault();
    setError(null);
    // A draft only needs the visitor type (the database requires one); everything else is checked when submitting.
    if (!f.visitorTypeId) return setError('กรุณาเลือกประเภทบุคคลภายนอก (ส่วนที่ 5) — บันทึกร่างต้องเลือกประเภทก่อน');
    const rows = visitors.filter((v) => v.fullName.trim());
    if (mode === 'submit') {
      if (!f.applicantOrg.trim()) return setError('กรุณากรอกชื่อหน่วยงาน/บริษัท (ส่วนที่ 1)');
      if (!f.applicantAddress.trim()) return setError('กรุณากรอกที่อยู่ (ส่วนที่ 1)');
      if (!f.applicantPhone.trim()) return setError('กรุณากรอกเบอร์ติดต่อ (ส่วนที่ 1)');
      if (!rows.length) return setError('กรุณากรอกรายชื่อผู้เข้าพื้นที่อย่างน้อย 1 คน (ส่วนที่ 3)');
      if (!headName) return setError('กรุณากรอกชื่อผู้ขออนุญาต (หัวหน้าคณะ) ในส่วนที่ 1');
      const noTitle = rows.findIndex((v) => !v.title || (v.title === OTHER_TITLE && !v.titleOther.trim()));
      if (noTitle >= 0) return setError(`กรุณาเลือกคำนำหน้าชื่อของผู้เข้าพื้นที่คนที่ ${noTitle + 1}`);
      const noBirth = rows.findIndex((v) => !v.birthDate);
      if (noBirth >= 0) return setError(`กรุณาเลือกวันเกิดของผู้เข้าพื้นที่คนที่ ${noBirth + 1} (วัน เดือน ปี ให้ครบ)`);
      const noPosition = rows.findIndex((v) => !v.position.trim());
      if (noPosition >= 0) return setError(`กรุณากรอกตำแหน่งของผู้เข้าพื้นที่คนที่ ${noPosition + 1}`);
      const noCar = rows.findIndex((v) => !v.vehicle);
      if (noCar >= 0) return setError(`กรุณาเลือกรถของผู้เข้าพื้นที่คนที่ ${noCar + 1} (ถ้าไม่ได้นำรถเข้ามา ให้เลือก "ไม่ได้นำรถเข้ามา")`);
      const noPlate = vehicles.findIndex((c) => rows.some((v) => v.vehicle === c.id) && !c.plate.trim());
      if (noPlate >= 0) return setError(`กรุณากรอกทะเบียนรถคันที่ ${noPlate + 1} (ส่วนที่ 2)`);
      if (!f.approvalDepartmentId) return setError('กรุณาเลือกฝ่าย / ส่วนที่บุคคลภายนอกจะไปทำงาน เพื่อขออนุมัติจากผู้จัดการของหน่วยงานนั้น (ส่วนที่ 4)');
      if (!f.purpose.trim()) return setError('กรุณาระบุวัตถุประสงค์ (ส่วนที่ 4)');
      if (areaOtherOn && !f.areaOther.trim()) return setError('กรุณาระบุพื้นที่อื่นๆ ที่ต้องการเข้า (ส่วนที่ 4)');
      if (!areaIds.length && !areaOtherOn) return setError('กรุณาเลือกพื้นที่ที่จะเข้าอย่างน้อย 1 พื้นที่ (ส่วนที่ 4)');
      const noZoneCar = vehicles.findIndex((c) => rows.some((v) => v.vehicle === c.id) && c.zone == null);
      if (noZoneCar >= 0) return setError(`กรุณาเลือกโซนของรถคันที่ ${noZoneCar + 1} (บัตรเขียว โซนออฟฟิศ / บัตรเหลือง เข้าโซนโรงงาน) ในส่วนที่ 2`);
      const noZoneWalk = rows.findIndex((v) => v.vehicle === NO_CAR && v.zone == null);
      if (noZoneWalk >= 0) return setError(`กรุณาเลือกโซนของผู้เข้าพื้นที่คนที่ ${noZoneWalk + 1} (ไม่ได้นำรถมา)`);
      // Training no longer blocks submitting (user, 12 ธ.ค. 2569): visitors may finish it after the request is sent; จป. sees who has passed.
      if (!hostConfirmed) return setError('กรุณาติ๊กรับรองว่าคุณเป็นผู้พาบุคคลภายนอกเข้าพื้นที่ (ด้านล่าง)');
    }

    setSaving(mode);
    try {
      const saved = await persist();
      if (mode === 'submit') await api(`/requests/${saved.id}/submit`, { body: { hostConfirmed: true } });
      refreshTasks();
      router.push(`/requests/${saved.id}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(null);
    }
  }

  /** Save the form as it is (draft or the returned request) and upload the files waiting to go. */
  async function persist() {
    const rows = visitors.filter((v) => v.fullName.trim());
    // "เอกสารแนบ มี/ไม่มี" on the FM form follows the files actually attached.
    const body = { ...f, applicantName: headName, areaOther: areaOtherOn ? f.areaOther.trim() : '', hasAttachment: attachments.length + pending.length > 0, trainingSetId: f.trainingSetId || null, areaIds, visitors: rows.map((v) => ({ fullName: v.fullName, position: v.position.trim(), idCardNo: v.idCardNo.trim() ? normalizeIdCard(v.idCardNo) : '', birthDate: v.birthDate || null, age: !v.birthDate && /^\d{1,3}$/.test((v.age ?? '').trim()) && Number(v.age) <= 120 ? Number(v.age) : null, idCardCopyId: v.copyId, vehiclePlate: plateOf(v), factoryAccess: v.vehicle === NO_CAR ? (v.zone ?? null) : null })),
      // zone + pass per car (user, 14 ธ.ค. 2569); the request-level zone is worked out by the server
      vehicles: vehicles.filter((c) => c.plate.trim() && rows.some((v) => v.vehicle === c.id)).map((c) => ({ plate: c.plate.trim(), factoryAccess: c.zone })) };
    const saved = existing
      ? await api<{ id: number }>(`/requests/${existing.id}`, { method: 'PUT', body })
      : await api<{ id: number }>('/requests', { body });
    for (const p of pending) {
      const fd = new FormData();
      fd.append('file', p.file);
      if (p.docSubject) fd.append('docSubject', p.docSubject);
      if (p.docNo) fd.append('docNo', p.docNo);
      if (p.docDate) fd.append('docDate', p.docDate);
      await api(`/requests/${saved.id}/attachments`, { body: fd });
    }
    return saved;
  }

  /**
   * Section 7 "ส่งลิงก์ให้ผู้เข้าพื้นที่ทำเอง": the link works from the names and ID numbers stored on the request,
   * so the form is saved first. A new request moves to its edit page, which then opens the link dialog.
   */
  async function saveForLink(): Promise<number | null> {
    if (!f.visitorTypeId) throw new Error('กรุณาเลือกประเภทบุคคลภายนอก (ส่วนที่ 5) ก่อนส่งลิงก์อบรม');
    const saved = await persist();
    if (!existing) {
      router.replace(`/requests/${saved.id}/edit?link=1`);
      return null;
    }
    if (pending.length) {
      const fresh = await api<RequestDetail>(`/requests/${saved.id}`);
      setAttachments(fresh.attachments);
      setPending([]);
    }
    return saved.id;
  }

  async function removeExisting(id: number) {
    if (!existing || !confirm('ลบไฟล์แนบนี้?')) return;
    try {
      await api(`/requests/${existing.id}/attachments/${id}`, { method: 'DELETE' });
      setAttachments((a) => a.filter((x) => x.id !== id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form onSubmit={(e) => save(e, 'submit')} className="mx-auto max-w-5xl space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-3xl border border-brand-100 bg-gradient-to-r from-brand-50 to-white px-4 py-4 shadow-sm sm:gap-4 sm:px-6">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white shadow"><UserCheck className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-brand-700">พนักงานผู้พาเข้า (ผู้รับผิดชอบบุคคลภายนอก)</div>
          <div className="font-semibold text-navy-800">
            {user.fullName}
            {user.position && <span className="font-normal text-slate-600"> · {user.position}</span>}
            {user.department && <span className="font-normal text-slate-600"> · {user.department.name}</span>}
            {user.phone && <span className="font-normal text-slate-600"> · โทร {user.phone}</span>}
          </div>
        </div>
        <p className="w-full text-sm text-slate-600 md:w-auto md:max-w-md">
          บุคคลภายนอกเข้าพื้นที่ได้เฉพาะเมื่อมีพนักงานของบริษัทเป็นผู้พาเข้า ผู้ยื่นคำขอนี้จะถูกบันทึกเป็นผู้พาเข้าและผู้ติดต่อของ รปภ.
        </p>
      </div>

      <StepBar parts={parts} />

      <Section id="part-general" no={1} title="วัน-เวลา และผู้ขออนุญาต" hint="วันที่จะเข้า และข้อมูลหัวหน้าคณะ / บริษัทของบุคคลภายนอก" state={state.general}>
        <Group icon={<CalendarClock className="h-4 w-4" />} title="วัน-เวลาที่เข้าพื้นที่" note={days > 1 ? `(รวม ${days} วัน)` : undefined}>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Field label="วันที่เข้าพื้นที่" required>
              <input type="date" className="input bg-white" value={f.visitDateFrom} min={existing ? undefined : todayIso()}
                onChange={(e) => setF((p) => ({ ...p, visitDateFrom: e.target.value, visitDateTo: p.visitDateTo < e.target.value ? e.target.value : p.visitDateTo }))} required />
            </Field>
            <Field label="ถึงวันที่" required>
              <input type="date" className="input bg-white" value={f.visitDateTo} min={f.visitDateFrom} onChange={(e) => set('visitDateTo', e.target.value)} required />
            </Field>
            <Field label="เวลาเริ่ม" required>
              <input type="time" className="input bg-white" value={f.timeFrom} onChange={(e) => set('timeFrom', e.target.value)} required />
            </Field>
            <Field label="เวลาสิ้นสุด" required>
              <input type="time" className="input bg-white" value={f.timeTo} onChange={(e) => set('timeTo', e.target.value)} required />
            </Field>
          </div>
        </Group>

        <Group icon={<Building2 className="h-4 w-4" />} title="ผู้ขออนุญาต (หัวหน้าคณะบุคคลภายนอก)">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Field label="คำนำหน้า / ชื่อ - สกุล ของหัวหน้าคณะ" required className="col-span-2">
              <div className="flex gap-2">
                <select className="input w-28 shrink-0 bg-white" aria-label="คำนำหน้าผู้ขออนุญาต" value={head?.title ?? ''} onChange={(e) => setNamePart(0, { title: e.target.value })}>
                  <option value="">คำนำหน้า</option>
                  {TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
                  <option value={OTHER_TITLE}>{OTHER_TITLE}</option>
                </select>
                {head?.title === OTHER_TITLE && (
                  <input className="input w-24 shrink-0 bg-white" placeholder="เช่น ดร." aria-label="คำนำหน้าอื่นๆ ผู้ขออนุญาต" value={head.titleOther} onChange={(e) => setNamePart(0, { titleOther: e.target.value })} />
                )}
                <input className="input min-w-0 flex-1 bg-white" placeholder="ชื่อ  นามสกุล" aria-label="ชื่อผู้ขออนุญาต" value={head?.name ?? ''} onChange={(e) => setNamePart(0, { name: e.target.value })} />
              </div>
              <p className="mt-1 text-xs text-slate-500">หัวหน้าคณะเป็น<b>คนที่ 1</b> ในรายชื่อผู้เข้าพื้นที่ (ส่วนที่ 3) ให้อัตโนมัติ — กรอกตำแหน่ง วันเกิด และรถของเขาที่นั่น</p>
            </Field>
            <Field label="ชื่อหน่วยงาน / บริษัท" required className="col-span-2">
              <input className="input bg-white" value={f.applicantOrg} onChange={(e) => set('applicantOrg', e.target.value)} required />
            </Field>
            <Field label="ที่อยู่" required className="col-span-2 md:col-span-3">
              <input className="input bg-white" value={f.applicantAddress} onChange={(e) => set('applicantAddress', e.target.value)} required />
            </Field>
            <Field label="เบอร์ติดต่อ" required className="col-span-2 md:col-span-1">
              <input className="input bg-white" inputMode="tel" value={f.applicantPhone} onChange={(e) => set('applicantPhone', e.target.value)} required />
            </Field>
          </div>
        </Group>
      </Section>

      <Section id="part-cars" no={2} title="รถที่นำเข้ามา / โซน" icon={<Car className="h-4 w-4 text-brand-600" />} state={state.cars}
        hint="กรอกทะเบียนครั้งเดียวต่อคัน แล้วเลือกโซน — รถ 1 คัน ได้บัตรผ่าน 1 ใบ (สีตามโซน)"
        right={<>
          <Button type="button" variant="outline" size="sm" onClick={noOneHasCar}>ไม่มีใครนำรถเข้ามา</Button>
          <Button type="button" variant="outline" size="sm" onClick={addVehicle}><Plus className="h-4 w-4" /> เพิ่มรถ</Button>
        </>}>
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200">
          <ZoneCardChip factoryAccess={false} /> ทำงานเฉพาะโซนออฟฟิศ (ผ่านป้อม 1)
          <span className="text-slate-300">|</span>
          <ZoneCardChip factoryAccess /> เข้าโซนโรงงาน (ผ่านป้อม 2 · อยู่ได้ไม่เกิน 60 นาทีต่อครั้ง)
        </div>
        {!vehicles.length ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center text-sm text-slate-600">
            ไม่มีรถนำเข้ามา — กด “เพิ่มรถ” ถ้ามีรถเข้ามา (คนที่ไม่ได้นำรถมา เลือกโซนรายคนในส่วนที่ 3)
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {vehicles.map((c, ci) => {
              const members = visitors.map((v, i) => ({ v, i })).filter(({ v }) => v.vehicle === c.id);
              const dup = c.plate.trim() ? vehicles.findIndex((o) => plateKey(o.plate) === plateKey(c.plate)) : -1;
              const ok = !!c.plate.trim() && c.zone != null;
              return (
                <li key={c.id} className={cx('overflow-hidden rounded-2xl border bg-white', ok ? 'border-slate-200' : 'border-amber-300')}>
                  <div className={cx('flex items-center gap-2 px-3 py-2 text-sm font-semibold', c.zone === true ? 'bg-amber-50 text-amber-900' : c.zone === false ? 'bg-green-50 text-green-900' : 'bg-slate-50 text-slate-700')}>
                    <Car className="h-4 w-4" /> รถคันที่ {ci + 1}
                    {c.plate.trim() && <span className="rounded-md bg-navy-800 px-2 py-0.5 text-xs font-bold text-white">{c.plate.trim()}</span>}
                    <span className="flex-1" />
                    <button type="button" onClick={() => removeVehicle(c.id)} className="rounded-full p-1.5 text-red-500 hover:bg-red-50" aria-label="ลบรถคันนี้"><Trash2 className="h-4 w-4" /></button>
                  </div>
                  <div className="space-y-3 p-3 sm:p-4">
                    <Field label="ทะเบียนรถ" required={members.length > 0}>
                      <input className="input" value={c.plate} placeholder="กข 1234 สุรินทร์" onChange={(e) => setPlate(c.id, e.target.value)} />
                    </Field>
                    {dup >= 0 && dup !== ci && <p className="text-xs text-red-600">ทะเบียนนี้ซ้ำกับรถคันที่ {dup + 1} — ควรรวมเป็นคันเดียว (เลือกรถคันเดียวกันให้ผู้เข้าพื้นที่)</p>}
                    <div>
                      <span className="mb-1 block text-xs font-medium text-slate-700">โซนของรถคันนี้ / สีบัตรผ่าน{members.length > 0 && <span className="text-red-500"> *</span>}</span>
                      <ZonePicker value={c.zone} onChange={(z) => setCarZone(c.id, z)} />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      {members.length ? members.map(({ v, i }) => (
                        <span key={i} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{v.fullName.trim() || `คนที่ ${i + 1}`}</span>
                      )) : <span className="text-amber-700">ยังไม่มีใครเลือกรถคันนี้ (เลือกในส่วนที่ 3)</span>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section id="part-people" no={3} title="รายชื่อผู้เข้าพื้นที่" icon={<Users className="h-4 w-4 text-brand-600" />} state={state.people}
        hint={`${visitors.filter((v) => v.fullName.trim()).length} คน · ชื่อ ตำแหน่ง วันเกิด และรถที่นั่งมา (เลขบัตรประชาชน รปภ. บันทึกที่ป้อม 1)`}>
        <ul className="space-y-3">
          {visitors.map((v, i) => {
            const car = v.vehicle && v.vehicle !== NO_CAR ? vehicles.find((c) => c.id === v.vehicle) : undefined;
            const zone = v.vehicle === NO_CAR ? v.zone : car?.zone;
            return (
              <li key={i} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{i + 1}</span>
                  <span className="min-w-0 truncate text-sm font-semibold text-slate-800">{v.fullName.trim() || `คนที่ ${i + 1}`}</span>
                  {i === 0 && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-700">★ หัวหน้าคณะ</span>}
                  {zone != null && <ZoneCardChip factoryAccess={zone} />}
                  {historyOf(v) > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">มีประวัติ</span>}
                  <span className="flex-1" />
                  {i > 0 && (
                    <button type="button" onClick={() => setVisitors((rows) => rows.filter((_, j) => j !== i))} className="rounded-full p-1.5 text-red-500 hover:bg-red-50" aria-label="ลบรายชื่อ">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="grid gap-4 p-3 sm:p-4 md:grid-cols-2">
                  {/* ID card copy upload removed at the user's request (12 ธ.ค. 2569) — the employee types the details. Copies on older requests stay viewable. */}
                  <Field label="คำนำหน้า / ชื่อ - สกุล" required hint={i > 0 && v.title && v.name.trim() ? `ชื่อเต็ม: ${v.fullName}` : undefined}>
                    {i === 0 ? (
                      <div className="flex min-h-[2.75rem] items-center rounded-xl border border-slate-200 bg-slate-100 px-3 text-sm font-semibold text-slate-800">
                        {v.fullName.trim() || <span className="font-normal text-slate-400">กรอกที่ "ผู้ขออนุญาต" ในส่วนที่ 1</span>}
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <select className="input w-28 shrink-0" aria-label="คำนำหน้า" value={v.title} onChange={(e) => setNamePart(i, { title: e.target.value })}>
                          <option value="">คำนำหน้า</option>
                          {TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
                          <option value={OTHER_TITLE}>{OTHER_TITLE}</option>
                        </select>
                        {v.title === OTHER_TITLE && (
                          <input className="input w-24 shrink-0" placeholder="เช่น ดร." aria-label="คำนำหน้าอื่นๆ" value={v.titleOther} onChange={(e) => setNamePart(i, { titleOther: e.target.value })} />
                        )}
                        <input className={cx('input min-w-0 flex-1', v.auto?.includes('fullName') && autoCls)} placeholder="ชื่อ  นามสกุล" aria-label="ชื่อ - สกุล" value={v.name} onChange={(e) => setNamePart(i, { name: e.target.value })} />
                      </div>
                    )}
                  </Field>
                  <Field label="ตำแหน่ง" required><input className="input" value={v.position} onChange={(e) => setVisitor(i, 'position', e.target.value)} /></Field>
                  {/* 12 ธ.ค. 2569 (user): no ID number / age on the form — birth date only; the guard records the ID number at ป้อม 1. */}
                  <Field label="วันเดือนปีเกิด" required hint={v.birthDate ? `อายุ ${ageOf(v.birthDate)} ปี` : 'ปี พ.ศ.'}>
                    <BirthDateInput value={v.birthDate} onChange={(d) => setVisitor(i, 'birthDate', d)} />
                  </Field>
                  <Field label="นั่งรถคัน" required>
                    <select className="input" value={v.vehicle} onChange={(e) => setVisitor(i, 'vehicle', e.target.value)}>
                      <option value="">— เลือกรถ —</option>
                      {vehicles.map((c, ci) => <option key={c.id} value={c.id}>{`คันที่ ${ci + 1}${c.plate.trim() ? ' · ' + c.plate.trim() : ' (ยังไม่ใส่ทะเบียน)'}`}</option>)}
                      <option value={NO_CAR}>ไม่ได้นำรถเข้ามา</option>
                    </select>
                    {v.vehicle === NO_CAR && (
                      <div className="mt-2">
                        <span className="mb-1 block text-xs font-medium text-slate-700">โซนของคนนี้ (ได้บัตรผ่านรายคน) <span className="text-red-500">*</span></span>
                        <ZonePicker value={v.zone} onChange={(z) => setVisitors((rows) => rows.map((r, j) => (j === i ? { ...r, zone: z } : r)))} />
                      </div>
                    )}
                    {car && car.zone == null && <p className="mt-1.5 text-xs text-amber-700">ยังไม่ได้เลือกโซนของรถคันนี้ (ส่วนที่ 2)</p>}
                  </Field>
                </div>
                {historyOf(v) > 0 && (
                  <div className="mx-3 mb-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200 sm:mx-4">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span><b>คนนี้มีประวัติพฤติกรรมที่ HR บันทึกไว้ {historyOf(v)} ครั้ง</b> — ส่งคำขอได้ตามปกติ แต่ HR และผู้อนุมัติจะได้รับแจ้ง และอาจสอบถามเพิ่มเติม (สอบถามรายละเอียดได้ที่ HR)</span>
                  </div>
                )}
                {v.code && (
                  <div className="mx-3 mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800 ring-1 ring-brand-100 sm:mx-4">
                    <KeyRound className="h-4 w-4 shrink-0" />
                    รหัสอบรมของคนนี้ <span className="rounded-md bg-white px-2 py-0.5 font-mono text-base font-bold tracking-[0.2em] ring-1 ring-brand-200">{v.code}</span>
                    <span className="text-xs text-brand-700">ส่งรหัสนี้ให้เจ้าตัว พร้อมลิงก์อบรม (ส่วนที่ 7)</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => setVisitors((rows) => [...rows, emptyVisitor(rows[rows.length - 1]?.vehicle ?? vehicles[0]?.id ?? '')])}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/40 px-4 py-3 text-sm font-semibold text-brand-700 transition hover:bg-brand-50">
          <Plus className="h-4 w-4" /> เพิ่มรายชื่อผู้เข้าพื้นที่
        </button>
      </Section>

      <Section id="part-purpose" no={4} title="วัตถุประสงค์และพื้นที่" icon={<ClipboardList className="h-4 w-4 text-brand-600" />} state={state.purpose}
        hint="หน่วยงานที่ไปทำงาน (ผู้อนุมัติขั้นแรก) งานที่มาทำ พื้นที่ และการถ่ายภาพ">
        <div className="rounded-xl border border-brand-100 bg-brand-50 p-4">
          <Field label="ฝ่าย / ส่วนที่บุคคลภายนอกจะไปทำงาน (ขออนุมัติจากผู้จัดการของหน่วยงานนี้)" required>
            <select className="input bg-white" value={f.approvalDepartmentId || ''} onChange={(e) => set('approvalDepartmentId', Number(e.target.value))}>
              <option value="">— เลือกหน่วยงาน เช่น ส่วนวิศวกรรม —</option>
              {divisions.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          {(() => {
            const d = divisions.data?.find((x) => x.id === f.approvalDepartmentId);
            if (!d) return <p className="mt-2 text-xs text-slate-600">คำขอจะส่งให้ผู้จัดการของหน่วยงานที่เลือกนี้อนุมัติเป็นขั้นแรก (ไม่จำเป็นต้องเป็นหน่วยงานของคุณ)</p>;
            return d.approvers.length
              ? <p className="mt-2 text-sm text-slate-700">ผู้อนุมัติ: {d.approvers.map((a, i) => <span key={a.id}>{i > 0 && ' หรือ '}<b>{a.fullName}</b>{a.position && <span className="text-slate-500"> ({a.position})</span>}</span>)}{d.approvers.length > 1 && ' (คนใดคนหนึ่งอนุมัติได้)'}</p>
              : <p className="mt-2 text-sm text-amber-700">หน่วยงานนี้ยังไม่ได้กำหนดผู้อนุมัติในระบบ — ผู้มีสิทธิ์ผู้จัดการฝ่ายทุกคนจะเห็นคำขอนี้ (แจ้งผู้ดูแลระบบให้ตั้งผู้อนุมัติ)</p>;
          })()}
        </div>
        <Field label="โปรดระบุวัตถุประสงค์" required>
          <textarea className="input min-h-24" value={f.purpose} onChange={(e) => set('purpose', e.target.value)} required />
        </Field>
        <div>
          <span className="mb-2 block text-sm font-medium text-slate-700">พื้นที่ที่ต้องการเข้า <span className="text-red-500">*</span></span>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {master.data.areas.map((a) => (
              <label key={a.id} className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition', areaIds.includes(a.id) ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-brand-200 hover:bg-slate-50')}>
                <input type="checkbox" checked={areaIds.includes(a.id)}
                  onChange={(e) => setAreaIds((ids) => (e.target.checked ? [...ids, a.id] : ids.filter((x) => x !== a.id)))} />
                <span className="flex-1">{a.name}</span>
                {a.defaultRiskLevel !== 'LOW' && (
                  <span className={cx('text-xs', a.defaultRiskLevel === 'HIGH' ? 'text-red-600' : 'text-amber-600')}>
                    เสี่ยง{RISK_LABEL[a.defaultRiskLevel]}
                  </span>
                )}
              </label>
            ))}
            <label className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition', areaOtherOn ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-brand-200 hover:bg-slate-50')}>
              <input type="checkbox" checked={areaOtherOn} onChange={(e) => setAreaOtherOn(e.target.checked)} />
              <span className="flex-1">อื่นๆ (ระบุ)</span>
            </label>
          </div>
          {areaOtherOn && (
            <input className="input mt-2" placeholder="ระบุพื้นที่อื่นๆ ที่ต้องการเข้า" value={f.areaOther} onChange={(e) => set('areaOther', e.target.value)} required />
          )}
        </div>
        <div>
          <span className="mb-2 block text-sm font-medium text-slate-700">การขออนุญาตถ่ายภาพ</span>
          <div className="flex flex-wrap items-center gap-6 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={!f.photoRequested} onChange={() => set('photoRequested', false)} /> ไม่ต้องการ</label>
            <label className="flex items-center gap-2"><input type="radio" checked={f.photoRequested} onChange={() => set('photoRequested', true)} /> ต้องการ</label>
            {f.photoRequested && (
              <input className="input max-w-md flex-1" placeholder="ระบุเหตุผล" value={f.photoReason} onChange={(e) => set('photoReason', e.target.value)} required />
            )}
          </div>
        </div>
      </Section>

      <Section id="part-type" no={5} title="ประเภทบุคคลภายนอก และชุดอบรม" icon={<Tags className="h-4 w-4 text-brand-600" />} state={state.type} hint="เลือกได้ 1 ประเภท — ระบบเลือกชุดอบรมความปลอดภัยให้ตามประเภท">
        <div className="grid gap-2 sm:grid-cols-2">
          {types.map((t) => (
            <label key={t.id} className={cx('flex min-h-11 cursor-pointer flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm transition', f.visitorTypeId === t.id ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:bg-slate-50')}>
              <input type="radio" name="visitorType" checked={f.visitorTypeId === t.id} onChange={() => pickType(t)} />
              {t.name}
            </label>
          ))}
        </div>

        {isOtherType && (
          <div className="rounded-2xl border border-brand-200 bg-brand-50/50 p-3">
            <span className="mb-2 block text-sm font-medium text-slate-700">อื่นๆ — เข้ามาทำอะไร <span className="text-red-500">*</span></span>
            <div className="grid gap-2 sm:grid-cols-2">
              {otherSets.map((s) => (
                <label key={s.id} className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm transition', !otherIsCustom && f.visitorTypeOther === s.name ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200 hover:bg-slate-50')}>
                  <input type="radio" name="visitorTypeOther" checked={!otherIsCustom && f.visitorTypeOther === s.name} onChange={() => pickOther(s)} />
                  {s.name}
                </label>
              ))}
              <label className={cx('flex min-h-11 cursor-pointer flex-wrap items-center gap-2 rounded-xl border bg-white px-3 py-2 text-sm transition', otherIsCustom ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200 hover:bg-slate-50')}>
                <input type="radio" name="visitorTypeOther" checked={otherIsCustom} onChange={() => pickOther(null)} />
                อื่นๆ (ระบุเอง)
                {otherIsCustom && (
                  <input className="input mt-1 w-full" placeholder="โปรดระบุ" value={f.visitorTypeOther}
                    onChange={(e) => set('visitorTypeOther', e.target.value)} required />
                )}
              </label>
            </div>
          </div>
        )}

        <div className="border-t border-slate-100 pt-5">
          <SubHead
            title="ชุดอบรมความปลอดภัย"
            note="(ไม่พิมพ์ลงแบบฟอร์ม FM-51110-60)"
          />
          {autoSet ? (
            <div className="flex items-start gap-3 rounded-xl border border-brand-500 bg-brand-50 px-3 py-2.5 text-sm ring-1 ring-brand-500">
              <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
              <span className="min-w-0 flex-1">
                <b className="block text-slate-800">{autoSet.name}</b>
                <span className="text-xs text-slate-500">{[autoSet.hasRules && 'กฎระเบียบ', autoSet.hasVideo && 'คลิป', `แบบทดสอบ ${autoSet.questionCount} ข้อ`].filter(Boolean).join(' + ')} · ผลผ่านใช้ได้ {validityLabel(autoSet)}</span>
              </span>
            </div>
          ) : !selectedType || (isOtherType && !otherIsCustom) ? (
            <p className="rounded-xl border border-dashed border-slate-300 px-3 py-3 text-sm text-slate-500">
              {!selectedType ? 'เลือกประเภทบุคคลภายนอกด้านบนก่อน แล้วระบบจะเลือกชุดอบรมให้' : 'เลือกว่าเข้ามาทำอะไร (ข้อย่อยของ "อื่นๆ") แล้วระบบจะเลือกชุดอบรมให้'}
            </p>
          ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {[...(trainingSets.data ?? []), ...(existing?.trainingSet && !trainingSets.data?.some((x) => x.id === existing.trainingSet!.id) ? [{ id: existing.trainingSet.id, name: `${existing.trainingSet.name} (ปิดใช้แล้ว)`, description: null, hasRules: false, hasVideo: false, questionCount: 0, passScore: 0, validDays: 0 }] : [])].map((t) => (
              <label key={t.id} className={cx('flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition', f.trainingSetId === t.id ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-brand-200 hover:bg-slate-50')}>
                <input type="radio" name="trainingSet" className="mt-1" checked={f.trainingSetId === t.id} onChange={() => set('trainingSetId', t.id)} />
                <GraduationCap className={cx('mt-0.5 h-5 w-5 shrink-0', f.trainingSetId === t.id ? 'text-brand-600' : 'text-slate-400')} />
                <span className="min-w-0 flex-1">
                  <b className="block text-slate-800">{t.name}</b>
                  {t.questionCount > 0 && (
                    <span className="text-xs text-slate-500">{[t.hasRules && 'กฎระเบียบ', t.hasVideo && 'คลิป', `แบบทดสอบ ${t.questionCount} ข้อ`].filter(Boolean).join(' + ')} · ผลผ่านใช้ได้ {validityLabel(t)}</span>
                  )}
                </span>
              </label>
            ))}
            <label className={cx('flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition', !f.trainingSetId ? 'border-slate-400 bg-slate-50 ring-1 ring-slate-400' : 'border-slate-200 hover:bg-slate-50')}>
              <input type="radio" name="trainingSet" className="mt-1" checked={!f.trainingSetId} onChange={() => set('trainingSetId', 0)} />
              <Ban className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1"><b className="block text-slate-800">ไม่มีชุดอบรมสำหรับงานนี้</b><span className="text-xs text-slate-500">จป. จะเห็นตอนประเมิน และส่งกลับได้ถ้างานนี้ต้องอบรม</span></span>
            </label>
          </div>
          )}
        </div>
      </Section>

      <Section id="part-files" no={6} title="เอกสารประกอบ" icon={<Paperclip className="h-4 w-4 text-brand-600" />} state="optional"
        hint={`ถ้ามี เช่น หนังสือขออนุญาต ใบรับรองพนักงาน แผนงาน · ${fileCount ? `แนบแล้ว ${fileCount} ไฟล์` : 'ยังไม่มีไฟล์แนบ'}`}>
        <label
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files)); }}
          className={cx(
            'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition',
            dragging ? 'border-brand-500 bg-brand-50' : 'border-brand-200 bg-slate-50 hover:bg-brand-50',
          )}
        >
          <UploadCloud className="h-9 w-9 text-brand-500" />
          <span className="text-sm font-medium text-brand-700">คลิกหรือลากไฟล์มาวางที่นี่ เพื่อแนบเอกสาร</span>
          <span className="text-xs text-slate-500">รองรับ PDF, JPG, PNG, Word, Excel (ไม่เกิน 10 MB ต่อไฟล์)</span>
          <input type="file" className="hidden" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
            onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        </label>
        {fileError && <p className="mt-2 text-sm text-red-600">{fileError}</p>}

        {fileCount > 0 && (
          <ul className="mt-3 space-y-2">
            {attachments.map((a) => (
              <li key={a.id} className="flex items-center gap-3 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-200">
                <FileText className="h-5 w-5 shrink-0 text-red-500" />
                <span className="min-w-0 flex-1 truncate">{a.fileName}</span>
                <span className="hidden text-xs text-slate-500 sm:inline">{[a.docSubject, a.docNo && `เลขที่ ${a.docNo}`].filter(Boolean).join(' · ')}</span>
                <span className="text-xs text-slate-400">{fileSize(a.fileSize)}</span>
                <button type="button" onClick={() => removeExisting(a.id)} className="rounded p-1 text-red-500 hover:bg-red-50" aria-label="ลบไฟล์"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
            {pending.map((p, i) => (
              <li key={i} className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                <div className="flex items-center gap-3 text-sm">
                  <FileText className="h-5 w-5 shrink-0 text-red-500" />
                  <span className="min-w-0 flex-1 truncate">{p.file.name}</span>
                  <span className="text-xs text-slate-400">{fileSize(p.file.size)}</span>
                  <button type="button" onClick={() => setPending((ps) => ps.filter((_, j) => j !== i))} className="rounded p-1 text-red-500 hover:bg-red-50" aria-label="ลบไฟล์"><Trash2 className="h-4 w-4" /></button>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_160px_160px]">
                  <input className="input" placeholder="ระบุเรื่อง (ไม่บังคับ)" value={p.docSubject} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docSubject: e.target.value } : x)))} />
                  <input className="input" placeholder="เลขที่เอกสาร" value={p.docNo} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docNo: e.target.value } : x)))} />
                  <input type="date" className="input" title="ลงวันที่" value={p.docDate} onChange={(e) => setPending((ps) => ps.map((x, j) => (j === i ? { ...x, docDate: e.target.value } : x)))} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {activeSet && (
        <Section id="part-training" no={7} title="อบรมความปลอดภัย" icon={<GraduationCap className="h-4 w-4 text-brand-600" />} state={state.training}
          hint="อ่านกฎ → ดูคลิป → ทำแบบทดสอบทีละคน บนเครื่องนี้ หรือส่งลิงก์ให้ทำเองก่อนวันเข้า (ไม่ต้องรอผ่านก็ส่งคำขอได้)">
          <TrainingFormSection set={activeSet} people={trainees} requestId={existing?.id} onAllPassed={setTrainingOk} onPrepareLink={saveForLink} />
        </Section>
      )}

      <label className={cx('flex cursor-pointer items-start gap-3 rounded-3xl border-2 bg-white p-4 text-sm shadow-sm', hostConfirmed ? 'border-leaf-500' : 'border-amber-300')}>
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-green-600" checked={hostConfirmed} onChange={(e) => setHostConfirmed(e.target.checked)} />
        <span>
          <b>ข้าพเจ้า {user.fullName} เป็นผู้พาบุคคลภายนอกตามรายชื่อข้างต้นเข้าพื้นที่</b> รับรองว่าข้อมูลเป็นความจริง
          และจะดูแลให้ปฏิบัติตามระเบียบและมาตรการความปลอดภัยของบริษัทตลอดเวลาที่อยู่ในพื้นที่
        </span>
      </label>

      {error && <Alert>{error}</Alert>}

      <div className="sticky bottom-0 z-10 -mx-3 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pb-6 sm:backdrop-blur-none">
        <Button type="button" variant="outline" onClick={() => router.back()}>ยกเลิก</Button>
        <Button type="button" variant="outline" loading={saving === 'draft'} disabled={!!saving} onClick={(e) => save(e, 'draft')}>
          <Save className="h-4 w-4" /> บันทึกร่าง
        </Button>
        <Button type="submit" loading={saving === 'submit'} disabled={!!saving}>
          <Send className="h-4 w-4" /> ส่งคำขอ
        </Button>
      </div>
    </form>
  );
}

