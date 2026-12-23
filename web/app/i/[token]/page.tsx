'use client';

/**
 * ผู้มาเยือนกรอกข้อมูลคณะเอง จากลิงก์ที่พนักงานส่งให้ (user, 21 ธ.ค. 2569) — no login, the token in the URL is the key.
 * The head of the party types everybody's details once; the employee then takes them into the request form. Dates, purpose and zone are
 * the employee's to fill in; ID numbers are not asked (the guard records the card at ป้อม 1).
 */
import { Car, CheckCircle2, Clock, GraduationCap, PlayCircle, Plus, Send, Trash2, UserRound, Users, XCircle } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BirthDateInput } from '@/components/BirthDateInput';
import { BRING_ID, showBringId } from '@/components/confirm';
import { Brand } from '@/components/Brand';
import { fullNameOf, nameProblem, NO_NAME, TitledNameInputs, type PersonName } from '@/components/name-input';
import { PassActions, PassCard, PassRow } from '@/components/pass-card';
import { TrainingLinkButtons } from '@/components/training-link-buttons';
import { Alert, Button, Field, Spinner } from '@/components/ui';
import { ZoneCardChip } from '@/components/zone-card';
import { api } from '@/lib/api';
import { withBase } from '@/lib/base-path';
import { fmtDate, fmtVisitDate, fmtWindow } from '@/lib/format';
import { buildPasses } from '@/lib/passes';
import type { RequestStatus, RiskLevel, SafetyState } from '@/lib/types';
import type { InviteData, InviteStatus } from '@/lib/invite';

type Pass = Parameters<typeof buildPasses>[0] & {
  applicantOrg: string; visitDateFrom: string; visitDateTo: string; timeFrom: string; timeTo: string; photoRequested: boolean;
  safetyState: SafetyState | null; areaOther: string | null; risk: RiskLevel | null;
  requester: { fullName: string; phone: string | null }; areas: { area: { id: number; name: string } }[];
};
interface InviteView {
  host: string;
  department: string | null;
  typeName: string;
  needsBirth: boolean;
  factoryAccess: boolean | null;
  status: InviteStatus;
  expired: boolean;
  expiresOn: string;
  message: string | null;
  data: InviteData | null;
  /** who has the safety training to do, once the list is sent; null = nothing to do */
  lanUrl: string | null;
  /** the request made from this link; pass = its QR passes while they are valid */
  visit: { status: RequestStatus; pass: Pass | null } | null;
  training: { until: string; people: { fullName: string; code: string | null; trained: boolean }[] } | null;
}
/** car = index in the plate list, NO_CAR = came without one */
type Person = PersonName & { key: number; position: string; birthDate: string; car: number };
const NO_CAR = -1;
let nextKey = 1;
const newPerson = (): Person => ({ ...NO_NAME, key: nextKey++, position: '', birthDate: '', car: 0 });

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const [view, setView] = useState<InviteView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [org, setOrg] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [cars, setCars] = useState<string[]>([]);
  const [people, setPeople] = useState<Person[]>(() => [newPerson()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const v = await api<InviteView>(`/invite/${encodeURIComponent(token)}`);
      setView(v);
      if (v.data) {
        const plates = [...new Set(v.data.people.map((p) => p.plate).filter(Boolean))];
        setOrg(v.data.org);
        setAddress(v.data.address);
        setPhone(v.data.phone);
        setCars(plates);
        setPeople(v.data.people.map((p) => ({ key: nextKey++, title: p.title, titleOther: p.titleOther, name: p.name, position: p.position, birthDate: p.birthDate ?? '', car: p.plate ? plates.indexOf(p.plate) : NO_CAR })));
      }
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [token]);
  useEffect(() => void load(), [load]);

  // after sending: companions may be training on their own phones, and the employee may take the list
  const watching = view?.status === 'SUBMITTED' || view?.status === 'USED';
  useEffect(() => {
    if (!watching) return;
    const t = setInterval(() => void load(), 20_000);
    return () => clearInterval(t);
  }, [watching, load]);

  const fail = (msg: string) => {
    setError(msg);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const setPerson = (key: number, patch: Partial<Person>) => setPeople((all) => all.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const removeCar = (i: number) => {
    setCars((cs) => cs.filter((_, k) => k !== i));
    setPeople((all) => all.map((p) => ({ ...p, car: p.car === i ? NO_CAR : p.car > i ? p.car - 1 : p.car })));
  };
  const addCar = () => {
    // the first car: everybody rides in it until told otherwise
    if (!cars.length) setPeople((all) => all.map((p) => ({ ...p, car: 0 })));
    setCars((cs) => [...cs, '']);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const tel = phone.replace(/\D/g, '');
    if (!/^0\d{8,9}$/.test(tel)) return fail('เบอร์โทรไม่ถูกต้อง (ตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0)');
    const noPlate = cars.findIndex((c) => !c.trim());
    if (noPlate >= 0) return fail(`กรุณากรอกทะเบียนรถคันที่ ${noPlate + 1} (หรือกดลบถ้าไม่ได้นำรถมา)`);
    const empty = cars.findIndex((_, i) => !people.some((p) => p.car === i));
    if (empty >= 0) return fail(`ยังไม่มีใครมากับรถ ${cars[empty].trim()} — เลือก “มากับรถคันไหน” ในรายชื่อ หรือกดลบรถคันนี้`);
    for (const [i, p] of people.entries()) {
      const who = i === 0 ? 'หัวหน้าคณะ' : `คนที่ ${i + 1}`;
      const name = nameProblem(p);
      if (name) return fail(`${name} (${who})`);
      if (!p.position.trim()) return fail(`กรุณากรอกตำแหน่ง / หน้าที่ (${who})`);
      if (view?.needsBirth && !p.birthDate) return fail(`กรุณาเลือกวันเกิดให้ครบ วัน / เดือน / ปี (${who})`);
    }
    setBusy(true);
    try {
      await api(`/invite/${encodeURIComponent(token)}`, {
        body: {
          org, address, phone: tel,
          people: people.map((p) => ({ fullName: fullNameOf(p), title: p.title, titleOther: p.titleOther, name: p.name, position: p.position, birthDate: p.birthDate || null, plate: cars[p.car]?.trim() ?? '' })),
        },
      });
      await load();
      window.scrollTo({ top: 0 });
      void showBringId('ส่งรายชื่อเรียบร้อยแล้ว');
    } catch (err) {
      fail((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const fill = view && ['OPEN', 'RETURNED'].includes(view.status) && !view.expired;

  return (
    <main className="min-h-screen bg-slate-50 pb-10">
      <header className="bg-gradient-to-br from-navy-900 via-navy-800 to-brand-700 px-4 pb-6 pt-4 text-white">
        <div className="mx-auto max-w-3xl">
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3.5 gap-y-2 sm:gap-x-5 sm:gap-y-0">
            <span className="sm:row-span-2"><Brand onDark className="h-14 sm:h-16" /></span>
            <h1 className="text-2xl font-extrabold leading-snug sm:self-end">{view?.visit?.pass ? 'บัตรผ่านเข้าพื้นที่' : 'ข้อมูลผู้มาเยือน'}</h1>
            <p className="col-span-2 text-sm text-blue-100 sm:col-span-1 sm:self-start">{view?.visit?.pass ? 'เก็บลิงก์นี้ไว้เปิดบัตรที่ป้อม รปภ.' : 'กรอกข้อมูลของทุกคนในคณะ เพื่อขออนุญาตเข้าพื้นที่'}</p>
          </div>
        </div>
      </header>

      <div className="mx-auto -mt-3 max-w-3xl px-3">
        {loadError ? <Alert>{loadError}</Alert> : !view ? <Spinner /> : !fill ? (
          <div className="space-y-4">
          {view.visit?.pass ? <Passes r={view.visit.pass} untrained={view.training?.people.filter((p) => !p.trained).length ?? 0} /> : (
          <div className="rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200">
            {view.expired ? (
              <Done bad title="ลิงก์หมดอายุแล้ว" text={`กรุณาขอลิงก์ใหม่จาก ${view.host}`} />
            ) : view.status === 'DECLINED' ? (
              <Done bad title="พนักงานไม่ได้รับข้อมูลนี้" text={view.message ?? ''} />
            ) : view.status === 'USED' ? (
              <Progress status={view.visit?.status} host={view.host} />
            ) : (
              <Done title="ส่งรายชื่อเรียบร้อย" text={`รอ ${view.host} ตรวจข้อมูลและขออนุญาตให้ เมื่ออนุมัติแล้ว บัตรผ่านจะขึ้นในลิงก์นี้`} />
            )}
            {(view.status === 'SUBMITTED' || ['DRAFT', 'RETURNED', 'PENDING_SAFETY', 'PENDING_APPROVAL', 'PENDING_HR'].includes(view.visit?.status ?? '')) && <p className="mt-3 text-sm font-medium text-brand-700">{BRING_ID}</p>}
            {view.status === 'SUBMITTED' && view.factoryAccess !== null && <CardNote zone={view.factoryAccess} center />}
          </div>
          )}
          {view.training && <TrainingPart token={token} training={view.training} lanUrl={view.lanUrl} />}
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="flex items-center gap-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white"><UserRound className="h-6 w-6" /></span>
              <div className="min-w-0 text-sm">
                <div className="text-slate-500">พนักงานที่พาเข้า</div>
                <div className="font-bold text-navy-800">{view.host}</div>
                <div className="text-slate-500">{[view.department, view.typeName].filter(Boolean).join(' · ')} · กรอกได้ถึง {fmtDate(view.expiresOn)}</div>
                {view.factoryAccess !== null && <CardNote zone={view.factoryAccess} />}
              </div>
            </div>
            {view.message && <Alert kind="info"><b>กรุณาแก้ไข:</b> {view.message}</Alert>}
            {error && <Alert>{error}</Alert>}

            <section className="grid gap-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:grid-cols-2">
              <h2 className="font-bold text-navy-800 sm:col-span-2">1. ข้อมูลติดต่อ</h2>
              <Field label="บริษัท / หน่วยงาน" required>
                <input className="input text-base" value={org} onChange={(e) => setOrg(e.target.value)} required minLength={2} maxLength={200} autoComplete="organization" />
              </Field>
              <Field label="เบอร์โทรหัวหน้าคณะ" required>
                <input className="input text-base" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08xxxxxxxx" required maxLength={12} autoComplete="tel" />
              </Field>
              <div className="sm:col-span-2">
              <Field label="ที่อยู่" required>
                <input className="input text-base" value={address} onChange={(e) => setAddress(e.target.value)} required minLength={2} maxLength={500} autoComplete="street-address" />
              </Field>
              </div>
            </section>

            <section className="space-y-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h2 className="flex items-center gap-2 font-bold text-navy-800"><Car className="h-5 w-5 text-brand-600" /> 2. รถที่นำเข้ามา</h2>
              {!cars.length && <p className="text-sm text-slate-500">ถ้าไม่ได้นำรถเข้ามา ข้ามข้อนี้ได้เลย</p>}
              {cars.map((c, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input className="input min-w-0 flex-1 text-base" aria-label={`ทะเบียนรถคันที่ ${i + 1}`} value={c} onChange={(e) => setCars((cs) => cs.map((x, k) => (k === i ? e.target.value : x)))} placeholder="เช่น กข 1234 สุรินทร์" maxLength={100} />
                  <button type="button" onClick={() => removeCar(i)} aria-label={`ลบรถคันที่ ${i + 1}`} className="rounded-xl p-2.5 text-red-600 hover:bg-red-50"><Trash2 className="h-5 w-5" /></button>
                </div>
              ))}
              {cars.length < 20 && <Button type="button" variant="outline" size="sm" onClick={addCar}><Plus className="h-4 w-4" /> เพิ่มรถ</Button>}
            </section>

            <section className="space-y-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h2 className="flex items-center gap-2 font-bold text-navy-800"><Users className="h-5 w-5 text-brand-600" /> 3. รายชื่อทุกคนที่จะมา ({people.length} คน)</h2>
              {people.map((p, i) => (
                <div key={p.key} className="grid gap-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200 sm:grid-cols-2 sm:p-4">
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <span className="text-sm font-semibold text-brand-700">{i === 0 ? 'คนที่ 1 · หัวหน้าคณะ' : `คนที่ ${i + 1}`}</span>
                    {i > 0 && (
                      <button type="button" className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-red-600 hover:bg-red-50" onClick={() => setPeople((all) => all.filter((x) => x.key !== p.key))}>
                        <Trash2 className="h-4 w-4" /> ลบ
                      </button>
                    )}
                  </div>
                  <div className="sm:col-span-2"><TitledNameInputs value={p} onChange={(n) => setPerson(p.key, { title: n.title, titleOther: n.titleOther, name: n.name })} who={`คนที่ ${i + 1}`} autoFill={i === 0} /></div>
                  <Field label="ตำแหน่ง / หน้าที่" required>
                    <input className="input text-base" value={p.position} onChange={(e) => setPerson(p.key, { position: e.target.value })} placeholder="เช่น วิศวกร, ช่างเชื่อม" maxLength={100} />
                  </Field>
                  {view.needsBirth && (
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-slate-700">วันเกิด <span className="text-red-500">*</span></span>
                      <BirthDateInput value={p.birthDate} onChange={(v) => setPerson(p.key, { birthDate: v })} />
                    </div>
                  )}
                  {cars.length > 0 && (
                    <Field label="มากับรถคันไหน">
                      <select className="input text-base" value={p.car} onChange={(e) => setPerson(p.key, { car: Number(e.target.value) })}>
                        {cars.map((c, k) => <option key={k} value={k}>{c.trim() || `คันที่ ${k + 1}`}</option>)}
                        <option value={NO_CAR}>ไม่ได้มากับรถ</option>
                      </select>
                    </Field>
                  )}
                </div>
              ))}
              {people.length < 50 && (
                <Button type="button" variant="outline" className="w-full" onClick={() => setPeople((all) => [...all, newPerson()])}><Plus className="h-4 w-4" /> เพิ่มคน</Button>
              )}
            </section>

            <p className="px-2 text-xs text-slate-500">ข้อมูลนี้ใช้เพื่อขออนุญาตเข้าพื้นที่และยืนยันตัวตนที่ป้อม รปภ. · วันที่มาจริงให้นำบัตรประชาชน / ใบขับขี่ตัวจริงมาด้วยทุกคน</p>
            <Button type="submit" className="w-full py-3.5 text-lg sm:mx-auto sm:flex sm:w-80" loading={busy}><Send className="h-5 w-5" /> ส่งข้อมูลให้พนักงาน</Button>
          </form>
        )}
      </div>
    </main>
  );
}

/** Which card the party is asking for, and whether that means training (user, 21 ธ.ค. 2569). */
function CardNote({ zone, center }: { zone: boolean; center?: boolean }) {
  return (
    <div className={`mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-700 ${center ? 'justify-center' : ''}`}>
      <ZoneCardChip factoryAccess={zone} /> {zone ? 'ต้องอบรมและทำข้อสอบให้ผ่านก่อนเข้าโซนโรงงาน' : 'ไม่ต้องอบรม'}
    </div>
  );
}

/** Where the request stands, in the visitor's words. */
function Progress({ status, host }: { status?: RequestStatus; host: string }) {
  const soon = 'เมื่ออนุมัติแล้ว บัตรผ่านจะขึ้นในลิงก์นี้ เก็บลิงก์ไว้เปิดดูได้';
  if (status === 'PENDING_APPROVAL') return <Done title="รอผู้จัดการฝ่ายอนุมัติ" text={`${host} ส่งคำขอให้แล้ว ${soon}`} />;
  if (status === 'PENDING_HR') return <Done title="ผู้จัดการฝ่ายอนุมัติแล้ว รอ HR" text={soon} />;
  if (status === 'COMPLETED') return <Done title="ออกจากพื้นที่ครบแล้ว" text="บัตรผ่านนี้ใช้เสร็จแล้ว ขอบคุณที่ให้ความร่วมมือ" />;
  if (status === 'REJECTED' || status === 'CANCELLED' || status === 'EXPIRED' || !status)
    return <Done bad title={status === 'EXPIRED' ? 'บัตรผ่านหมดอายุแล้ว' : status === 'REJECTED' ? 'คำขอไม่ได้รับอนุมัติ' : 'คำขอนี้ถูกยกเลิก'} text={`กรุณาติดต่อ ${host}`} />;
  return <Done title="พนักงานรับข้อมูลแล้ว" text={`${host} กำลังขออนุญาตให้ ${soon}`} />;
}

/** บัตรผ่านเขียว / เหลือง ในลิงก์เดิม (user, 21 ธ.ค. 2569) — the same cards as the employee's /print/<id>/passes. */
function Passes({ r, untrained }: { r: Pass; untrained: number }) {
  const passes = buildPasses(r);
  const factory = passes.some((p) => p.zone);
  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-white p-5 text-center shadow-sm ring-1 ring-slate-200">
        <h2 className="flex items-center justify-center gap-2 text-xl font-bold text-navy-800"><CheckCircle2 className="h-6 w-6 text-green-600" /> อนุมัติแล้ว นี่คือบัตรผ่านของคุณ</h2>
        <p className="mt-1 text-sm text-slate-600">โชว์ QR ให้ รปภ. สแกนทั้งตอนเข้าและออก พร้อมบัตรประชาชน / ใบขับขี่ตัวจริงของทุกคน{passes.length > 1 && ` · มี ${passes.length} ใบ บันทึกรูปส่งให้เจ้าของบัตรแต่ละใบ`}</p>
        {factory && r.safetyState && (
          <p className="mt-2 text-sm font-medium text-navy-800">โซนโรงงาน (ป้อม 2): {r.safetyState === 'WAIT' ? 'รอ จป. ประเมิน' : r.safetyState === 'REJECT' ? 'จป. ไม่อนุญาต เข้าได้เฉพาะป้อม 1' : 'จป. อนุญาตแล้ว'}</p>
        )}
        {factory && untrained > 0 && (
          <a href="#training" className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"><GraduationCap className="h-4 w-4" /> ยังไม่อบรม {untrained} คน — ไปทำอบรมก่อนเข้าป้อม 2</a>
        )}
      </div>
      <div className={passes.length > 1 ? 'grid justify-items-center gap-5 md:grid-cols-2' : 'grid justify-items-center'}>
        {passes.map((p) => (
          <div key={p.id} className="flex w-full flex-col items-center gap-2">
            <PassCard cardId={p.id} requestNo={r.requestNo} checkNo={p.checkNo} passLabel={p.passLabel} org={r.applicantOrg} note={p.note} token={p.token} zone={p.zone} plate={p.plate}
              people={p.people.map((v) => ({ key: v.id, fullName: v.fullName, position: v.position, code: v.trainingCode }))} photoRequested={r.photoRequested} risk={r.risk}
              rows={<>
                <PassRow label="วัน-เวลา">{fmtVisitDate(r)} · {fmtWindow(r)}</PassRow>
                <PassRow label="ผู้พาเข้า">{r.requester.fullName}{r.requester.phone && <span className="font-normal text-slate-500"> · โทร {r.requester.phone}</span>}</PassRow>
                <PassRow label="พื้นที่">{[...r.areas.map((a) => a.area.name), ...(r.areaOther ? [r.areaOther] : [])].join(', ') || '-'}</PassRow>
              </>} />
            <PassActions cardId={p.id} fileName={`บัตรผ่าน-${r.requestNo.replace('/', '-')}-${p.file}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** อบรมต่อเลย หรือไว้ทำวันหลัง (user, 21 ธ.ค. 2569) — only after the list is sent. The same link comes back here. */
function TrainingPart({ token, training, lanUrl }: { token: string; lanUrl: string | null; training: NonNullable<InviteView['training']> }) {
  const [later, setLater] = useState(false);
  const left = training.people.filter((p) => !p.trained).length;
  const today = training.until <= new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
  const path = (code: string) => `/t/${token}?code=${code}`;
  return (
    <section id="training" className="scroll-mt-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <h2 className="flex items-center gap-2 text-lg font-bold text-navy-800"><GraduationCap className="h-6 w-6 text-brand-600" /> อบรมความปลอดภัย</h2>
      {!left ? (
        <p className="mt-1 text-sm font-medium text-green-700">อบรมผ่านครบทุกคนแล้ว</p>
      ) : later ? (
        <div className="mt-2 space-y-3">
          <p className="flex items-start gap-2 text-sm text-slate-700"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /><span>รายชื่อส่งแล้ว <b>เปิดลิงก์เดิมนี้</b> กลับมาอบรมได้ถึง <b>{today ? 'วันนี้' : fmtDate(training.until)}</b></span></p>
          <Button type="button" variant="outline" className="w-full" onClick={() => setLater(false)}><PlayCircle className="h-4 w-4" /> อบรมตอนนี้</Button>
        </div>
      ) : (
        <p className="mt-1 text-sm text-slate-600">ดูคลิปแล้วทำแบบทดสอบ {today ? <>ทำได้ถึง<b>วันนี้</b></> : <>ทำเลยตอนนี้ หรือกลับมาทำวันหลังได้ถึง <b>{fmtDate(training.until)}</b></>} · ทำได้ทั้งบนคอมและมือถือ · แต่ละคนมีลิงก์ของตัวเอง <b>คัดลอก</b>ส่งให้ทำที่เครื่องของเขาได้</p>
      )}
      {!later && (
        <ul className="mt-3 space-y-2">
          {training.people.map((p, i) => (
            <li key={i} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-navy-800">{p.fullName}</div>
                {p.code && !p.trained && <div className="text-xs text-slate-500">รหัสอบรม <b className="font-mono text-sm tracking-widest text-slate-800">{p.code}</b></div>}
              </div>
              {p.trained ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-800"><CheckCircle2 className="h-4 w-4" /> อบรมผ่านแล้ว</span>
              ) : p.code && (
                <span className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                  <TrainingLinkButtons name={p.fullName} code={p.code} path={path(p.code)} qr lanUrl={lanUrl} />
                  <a href={withBase(`${path(p.code)}&from=i`)} className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"><PlayCircle className="h-4 w-4" /> เริ่มอบรม</a>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {left > 0 && !later && <Button type="button" variant="ghost" className="mt-3 w-full" onClick={() => setLater(true)}><Clock className="h-4 w-4" /> {today ? 'ข้ามไปก่อน' : 'ข้ามไปก่อน ไว้ทำวันหลัง'}</Button>}
    </section>
  );
}

function Done({ title, text, bad }: { title: string; text: string; bad?: boolean }) {
  const Icon = bad ? XCircle : CheckCircle2;
  return (
    <>
      <Icon className={`mx-auto h-16 w-16 ${bad ? 'text-slate-400' : 'text-green-600'}`} />
      <h2 className="mt-3 text-xl font-bold text-navy-800">{title}</h2>
      <p className="mt-1 text-slate-600">{text}</p>
    </>
  );
}
