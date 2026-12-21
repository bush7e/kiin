'use client';

/**
 * ยื่นขอเข้าพื้นที่ด้วยตัวเอง (user, 18 ธ.ค. 2569) — no login. For drivers of ส่งของ / พัสดุ, รับ-ส่งน้ำตาล / โมลาส / ไม้สับ and
 * ส่งน้ำมันและสารเคมี who arrive at ป้อม 1: fill in, get the QR at once (yellow card), the guard records the ID card at ป้อม 1;
 * ป้อม 2 opens after จป. has assessed and the person has passed the training. Reached from the login page button.
 */
import { ArrowLeft, Plus, Send, Trash2, Truck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { BirthDateInput } from '@/components/BirthDateInput';
import { Brand } from '@/components/Brand';
import { FindMyCard } from '@/components/find-my-card';
import { ManualLink } from '@/components/manual-link';
import { fullNameOf, nameProblem, NO_NAME, TitledNameInputs, type PersonName } from '@/components/name-input';
import { Alert, Button, cx, Field, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { cardNoteKey } from '@/lib/self';

interface Options { sets: { id: number; name: string; validDays: number }[]; today: string }
type Person = PersonName & { birthDate: string };
const NEW_PERSON: Person = { ...NO_NAME, birthDate: '' };

export default function SelfSubmitPage() {
  const router = useRouter();
  const [opts, setOpts] = useState<Options | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [setId, setSetId] = useState<number | null>(null);
  const [me, setMe] = useState<Person>(NEW_PERSON);
  const [phone, setPhone] = useState('');
  const [org, setOrg] = useState('');
  const [plate, setPlate] = useState('');
  const [purpose, setPurpose] = useState('');
  const [others, setOthers] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Options>('/self/options').then(setOpts).catch((e: Error) => setLoadError(e.message));
  }, []);

  // the message is at the top of the form: bring it into view on a phone
  const fail = (msg: string) => {
    setError(msg);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!setId) return fail('กรุณาเลือกประเภทงาน');
    const myName = nameProblem(me);
    if (myName) return fail(`${myName} (คนขับ)`);
    if (!me.birthDate) return fail('กรุณาเลือกวันเกิดให้ครบ (วัน / เดือน / ปี)');
    const bad = others.findIndex((p) => nameProblem(p) || !p.birthDate);
    if (bad >= 0) return fail(`กรุณากรอกคำนำหน้า ชื่อ นามสกุล และวันเกิดของผู้ร่วมเดินทางคนที่ ${bad + 1} ให้ครบ (หรือกดลบ)`);
    setBusy(true);
    try {
      const r = await api<{ token: string }>('/self/requests', {
        body: { setId, fullName: fullNameOf(me), birthDate: me.birthDate, phone: phone.replace(/\D/g, ''), org, plate, purpose, companions: others.map((p) => ({ fullName: fullNameOf(p), birthDate: p.birthDate })) },
      });
      // the card page shows the "อย่าลืมกดบันทึกบัตร" box (with the bring-your-ID reminder) after every sending
      try { localStorage.removeItem(cardNoteKey(r.token)); } catch {}
      router.replace(`/self/${r.token}`);
    } catch (err) {
      setBusy(false);
      fail((err as Error).message);
    }
  }

  // under the form on phones, beside it on a computer
  const notes = opts && (
    <>
      <Alert kind="success">
        <b>ยื่นครั้งเดียว ใช้ได้ {opts.sets.find((s) => s.id === setId)?.validDays ?? opts.sets[0]?.validDays ?? 30} วัน</b> — อบรมผ่านแล้ว ใช้บัตรใบเดิมเข้า-ออกได้ทุกวันจนการอบรมหมดอายุ ไม่ต้องยื่นใหม่ (ถ้ายังไม่อบรม บัตรใช้ได้เฉพาะวันนี้)
      </Alert>
      <Alert kind="info">
        ส่งแล้วจะได้ <b>QR Code</b> ให้ รปภ. ป้อม 1 สแกนและตรวจบัตรประชาชน · เข้า<b>โซนโรงงาน (ป้อม 2)</b> ได้เมื่อ จป. ประเมินแล้วและอบรมความปลอดภัยผ่าน
      </Alert>
    </>
  );

  return (
    <main className="min-h-screen bg-slate-50 pb-10">
      <header className="bg-gradient-to-br from-navy-900 via-navy-800 to-brand-700 px-4 pb-6 pt-4 text-white lg:pb-9 lg:pt-6">
        <div className="mx-auto max-w-xl md:max-w-2xl lg:max-w-6xl">
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3.5 gap-y-2 sm:grid-cols-[auto_1fr_auto] sm:gap-x-5 sm:gap-y-0">
            <span className="sm:row-span-2"><Brand onDark className="h-14 sm:h-16" /></span>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold leading-snug sm:self-end"><Truck className="h-7 w-7 shrink-0" /> ยื่นขอเข้าพื้นที่</h1>
            <p className="col-span-2 text-sm text-blue-100 sm:col-span-1 sm:self-start">สำหรับรถส่งของ / พัสดุ · รับ-ส่งน้ำตาล โมลาส ไม้สับ · ส่งน้ำมันและสารเคมี — กรอกแล้วได้ QR ทันที นำไปให้ รปภ. ป้อม 1 สแกน</p>
            <ManualLink file="driver" className="col-span-2 justify-self-start sm:col-span-1 sm:col-start-3 sm:row-span-2 sm:row-start-1" />
          </div>
        </div>
      </header>

      <div className="mx-auto -mt-3 max-w-xl items-start gap-5 space-y-3 px-3 md:max-w-2xl lg:grid lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_360px] lg:space-y-0 lg:px-0">
        {/* first on phones, right column on a computer (user, 21 ธ.ค. 2569) */}
        <aside className="space-y-4 lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1">
          <FindMyCard />
          <div className="hidden space-y-4 lg:block">{notes}</div>
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
        {loadError ? <Alert>{loadError}</Alert> : !opts ? <Spinner /> : (
          <form onSubmit={submit} className="space-y-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 lg:p-7">
            {error && <Alert>{error}</Alert>}
            {!opts.sets.length && <Alert kind="warning">ยังไม่เปิดให้ยื่นเอง กรุณาติดต่อ รปภ. ป้อม 1</Alert>}

            <div>
              <div className="mb-1.5 text-sm font-medium text-slate-700">ประเภทงาน <span className="text-red-500">*</span></div>
              <div className="grid gap-2 md:grid-cols-3">
                {opts.sets.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSetId(s.id)}
                    className={cx('rounded-2xl px-4 py-3 text-left text-base font-semibold ring-1 transition', setId === s.id ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-navy-800 ring-slate-300 hover:bg-slate-50')}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>

            <Field label="คำนำหน้า / ชื่อ / นามสกุล (คนขับ)" required>
              <TitledNameInputs value={me} onChange={(n) => setMe((p) => ({ ...p, ...n }))} who="คนขับ" autoFill />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
            <Field label="วันเกิด" required hint="ใช้ยืนยันตัวตนกับบัตรประชาชนที่ป้อม และเก็บผลอบรม">
              <BirthDateInput value={me.birthDate} onChange={(v) => setMe({ ...me, birthDate: v })} />
            </Field>
            <Field label="เบอร์โทรศัพท์" required>
              <input className="input text-base" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08xxxxxxxx" required maxLength={12} autoComplete="tel" />
            </Field>
            <Field label="บริษัท / หน่วยงาน" required>
              <input className="input text-base" value={org} onChange={(e) => setOrg(e.target.value)} placeholder="เช่น บริษัท ขนส่งสุรินทร์ จำกัด" required maxLength={200} autoComplete="organization" />
            </Field>
            <Field label="ทะเบียนรถ" required>
              <input className="input text-base" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="เช่น 70-1234 สุรินทร์" required maxLength={100} />
            </Field>
            </div>
            <Field label="มาส่ง / มารับอะไร" required>
              <input className="input text-base" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="เช่น ส่งน้ำมันดีเซล 12,000 ลิตร" required maxLength={500} />
            </Field>

            <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <div className="text-sm font-semibold text-slate-700">ผู้ร่วมเดินทางในรถ (ถ้ามี เช่น เด็กรถ)</div>
              {others.map((p, i) => (
                <div key={i} className="mt-3 space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-500">คนที่ {i + 1}</span>
                    <button type="button" className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-red-600 hover:bg-red-50" onClick={() => setOthers(others.filter((_, k) => k !== i))}>
                      <Trash2 className="h-4 w-4" /> ลบ
                    </button>
                  </div>
                  <TitledNameInputs value={p} onChange={(n) => setOthers((all) => all.map((x, k) => (k === i ? { ...x, ...n } : x)))} who={`ผู้ร่วมเดินทางคนที่ ${i + 1}`} />
                  <BirthDateInput value={p.birthDate} onChange={(v) => setOthers(others.map((x, k) => (k === i ? { ...x, birthDate: v } : x)))} />
                </div>
              ))}
              {others.length < 5 && (
                <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setOthers([...others, NEW_PERSON])}>
                  <Plus className="h-4 w-4" /> เพิ่มผู้ร่วมเดินทาง
                </Button>
              )}
            </div>

            <div className="space-y-4 lg:hidden">{notes}</div>
            <Button type="submit" className="w-full py-3.5 text-lg" loading={busy} disabled={!opts.sets.length}>
              <Send className="h-5 w-5" /> ส่งคำขอ
            </Button>
            <Link href="/login" className="flex items-center justify-center gap-1 text-sm text-slate-500 hover:text-brand-700"><ArrowLeft className="h-4 w-4" /> กลับหน้าเข้าสู่ระบบ (พนักงาน)</Link>
          </form>
        )}
        </div>
      </div>
    </main>
  );
}
