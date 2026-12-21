import ExcelJS from 'exceljs';
import { dateOnly, parseDateOnly, timeBkk, todayBkk } from '../common/dates';
import { PrismaService } from '../common/prisma.service';
import { typeLabels } from '../common/visitor-type';
import { FACTORY_LIMIT_MIN, minutesSince } from '../gate/factory-timer';

/** Longest range of one file. */
export const EXPORT_MAX_DAYS = 366;
const DAY_MS = 24 * 3600 * 1000;
const FONT = 'Tahoma';
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
/** Bangkok calendar day of a moment, YYYY-MM-DD */
const bkkDay = (d: Date) => dateOnly(new Date(d.getTime() + 7 * 3600 * 1000));
const thDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${Number(iso.slice(0, 4)) + 543}`;
const bkkStart = (iso: string) => new Date(`${iso}T00:00:00+07:00`);

interface Col { header: string; key: string; width: number; center?: boolean }
type Row = Record<string, string | number>;

/**
 * ธุรการ Excel (user, 19 ธ.ค. 2569): the cars, the people in them and the overstays of a date range — the same data as the
 * /vehicles page, no ID numbers. A request that covers several days gives one line per car per day, like the day view.
 */
export async function buildVehiclesXlsx(prisma: PrismaService, from: string, to: string) {
  const today = todayBkk();
  const range = { gte: bkkStart(from), lt: new Date(bkkStart(to).getTime() + DAY_MS) };
  const [cars, overs, byPlate, byOrg] = await Promise.all([
    prisma.requestVehicle.findMany({
      where: { request: { status: { in: ['APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED'] }, visitDateFrom: { lte: parseDateOnly(to) }, visitDateTo: { gte: parseDateOnly(from) } } },
      orderBy: [{ requestId: 'asc' }, { seq: 'asc' }],
      include: {
        visitors: { orderBy: { seq: 'asc' }, select: { id: true, fullName: true, position: true, visitorType: { select: { name: true } }, visitorTypeOther: true } },
        request: {
          select: {
            requestNo: true, applicantName: true, applicantOrg: true, applicantPhone: true, purpose: true, visitDateFrom: true, visitDateTo: true, timeFrom: true, timeTo: true,
            visitorTypeOther: true, visitorType: { select: { name: true } }, requester: { select: { fullName: true, phone: true } },
            approvalDepartment: { select: { name: true } }, areas: { select: { area: { select: { name: true } } } }, areaOther: true,
          },
        },
      },
    }),
    prisma.factoryOverstay.findMany({ where: { enteredAt: range }, orderBy: { enteredAt: 'asc' }, include: { vehicle: { select: { factoryInAt: true } } } }),
    prisma.factoryOverstay.groupBy({ by: ['plateKey'], _count: true }),
    prisma.factoryOverstay.groupBy({ by: ['orgKey'], _count: true }),
  ]);
  const logs = cars.length
    ? await prisma.gateLog.findMany({
        where: { loggedAt: range, visitor: { vehicleId: { in: cars.map((c) => c.id) } } },
        orderBy: { loggedAt: 'asc' },
        select: { visitorId: true, direction: true, gate: true, gateName: true, loggedAt: true },
      })
    : [];
  type Log = (typeof logs)[number];
  const isFactory = (l: Log) => l.gate === 'FACTORY' || (!l.gate && !!l.gateName?.includes('ป้อม 2'));
  const logsOf = new Map<string, Log[]>();
  for (const l of logs) {
    const k = `${l.visitorId}|${bkkDay(l.loggedAt)}`;
    logsOf.set(k, [...(logsOf.get(k) ?? []), l]);
  }
  const times = (list: Log[]) => {
    const first = list.find((l) => l.direction === 'IN');
    const last = [...list].reverse().find((l) => l.direction === 'OUT');
    return { in: first ? timeBkk(first.loggedAt) : '-', out: last ? timeBkk(last.loggedAt) : '-' };
  };
  const stillIn = (o: (typeof overs)[number]) => !o.exitedAt && o.vehicle?.factoryInAt?.getTime() === o.enteredAt.getTime();
  const minutesOf = (o: (typeof overs)[number]) => (stillIn(o) ? minutesSince(o.enteredAt) : o.minutes);

  const carRows: (Row & { day: string })[] = [];
  const riderRows: (Row & { day: string })[] = [];
  for (const c of cars) {
    const r = c.request;
    const start = Math.max(parseDateOnly(from).getTime(), r.visitDateFrom.getTime());
    const end = Math.min(parseDateOnly(to).getTime(), r.visitDateTo.getTime());
    const zone = c.factoryAccess ? 'โซนโรงงาน' : c.factoryAccess === false ? 'โซนออฟฟิศ' : '-';
    for (let t = start; t <= end; t += DAY_MS) {
      const day = dateOnly(new Date(t));
      const mine = c.visitors.flatMap((v) => logsOf.get(`${v.id}|${day}`) ?? []).sort((a, b) => a.loggedAt.getTime() - b.loggedAt.getTime());
      const p1 = times(mine.filter((l) => !isFactory(l)));
      const p2 = times(mine.filter(isFactory));
      const over = overs.filter((o) => o.vehicleId === c.id && bkkDay(o.enteredAt) === day);
      const absent = day < today ? 'ไม่ได้เข้า' : 'ยังไม่เข้า';
      carRows.push({
        day, date: thDay(day), plate: c.plate, zone, org: r.applicantOrg, no: r.requestNo,
        type: typeLabels({ ...r, visitors: c.visitors }).join(' · ') || '-', purpose: r.purpose,
        areas: [...r.areas.map((a) => a.area.name), ...(r.areaOther ? [`อื่นๆ: ${r.areaOther}`] : [])].join(', ') || '-',
        people: c.visitors.length, time: `${r.timeFrom}–${r.timeTo}`, status: mine.some((l) => l.direction === 'IN') ? 'เข้าแล้ว' : absent,
        in1: p1.in, out1: p1.out, in2: p2.in, out2: p2.out,
        over: over.length ? Math.max(...over.map(minutesOf)) : '-',
        contact: r.applicantName, phone: r.applicantPhone ?? '-', host: r.requester.fullName, hostPhone: r.requester.phone ?? '-', dept: r.approvalDepartment?.name ?? '-',
      });
      for (const v of c.visitors) {
        const own = logsOf.get(`${v.id}|${day}`) ?? [];
        const a = times(own.filter((l) => !isFactory(l)));
        const b = times(own.filter(isFactory));
        riderRows.push({
          day, date: thDay(day), name: v.fullName, position: v.position ?? '-', plate: c.plate, org: r.applicantOrg, no: r.requestNo, zone,
          status: own.some((l) => l.direction === 'IN') ? 'เข้าแล้ว' : absent, in1: a.in, out1: a.out, in2: b.in, out2: b.out,
        });
      }
    }
  }
  // by day, requests keep their order within it (sort is stable)
  const byDay = (a: { day: string }, b: { day: string }) => a.day.localeCompare(b.day);
  carRows.sort(byDay);
  riderRows.sort(byDay);
  const nPlate = new Map(byPlate.map((x) => [x.plateKey, x._count]));
  const nOrg = new Map(byOrg.map((x) => [x.orgKey, x._count]));
  const overRows: Row[] = overs.map((o) => ({
    date: thDay(bkkDay(o.enteredAt)), plate: o.plate, org: o.applicantOrg, no: o.requestNo, in2: timeBkk(o.enteredAt),
    out2: !o.exitedAt ? (stillIn(o) ? 'ยังอยู่ข้างใน' : '-') : bkkDay(o.exitedAt) === bkkDay(o.enteredAt) ? timeBkk(o.exitedAt) : `${thDay(bkkDay(o.exitedAt))} ${timeBkk(o.exitedAt)}`,
    minutes: minutesOf(o), extra: Math.max(0, minutesOf(o) - FACTORY_LIMIT_MIN), nPlate: nPlate.get(o.plateKey) ?? 1, nOrg: nOrg.get(o.orgKey) ?? 1,
  }));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'ระบบขออนุญาตเข้าพื้นที่';
  const period = from === to ? `วันที่ ${thDay(from)}` : `${thDay(from)} ถึง ${thDay(to)}`;
  const date: Col = { header: 'วันที่', key: 'date', width: 14, center: true };
  const plate: Col = { header: 'ทะเบียนรถ', key: 'plate', width: 20 };
  const org: Col = { header: 'บริษัท / หน่วยงาน', key: 'org', width: 34 };
  const no: Col = { header: 'เลขที่คำขอ', key: 'no', width: 14, center: true };
  const zone: Col = { header: 'โซน', key: 'zone', width: 14, center: true };
  const status: Col = { header: 'สถานะ', key: 'status', width: 13, center: true };
  const gates: Col[] = [
    { header: 'ป้อม 1 เข้า', key: 'in1', width: 12, center: true }, { header: 'ป้อม 1 ออก', key: 'out1', width: 12, center: true },
    { header: 'ป้อม 2 เข้า', key: 'in2', width: 12, center: true }, { header: 'ป้อม 2 ออก', key: 'out2', width: 12, center: true },
  ];
  addSheet(wb, 'รถเข้าพื้นที่', 'รถที่ขออนุญาตเข้าพื้นที่', `${period}  ·  ${carRows.length} รายการ`, [
    date, plate, zone, org, no, { header: 'ประเภท', key: 'type', width: 26 }, { header: 'วัตถุประสงค์', key: 'purpose', width: 34 }, { header: 'พื้นที่', key: 'areas', width: 26 },
    { header: 'คนในรถ', key: 'people', width: 10, center: true }, { header: 'เวลาที่ขอ', key: 'time', width: 15, center: true }, status, ...gates,
    { header: `เกิน ${FACTORY_LIMIT_MIN} นาที (อยู่กี่นาที)`, key: 'over', width: 18, center: true },
    { header: 'ผู้ขออนุญาต', key: 'contact', width: 26 }, { header: 'โทรผู้ขออนุญาต', key: 'phone', width: 16, center: true },
    { header: 'พนักงานผู้พาเข้า', key: 'host', width: 26 }, { header: 'โทรพนักงาน', key: 'hostPhone', width: 16, center: true }, { header: 'ฝ่ายที่รับผิดชอบ', key: 'dept', width: 28 },
  ], carRows);
  addSheet(wb, 'คนในรถ', 'รายชื่อคนในรถ', `${period}  ·  ${riderRows.length} รายการ`, [
    date, { header: 'ชื่อ - สกุล', key: 'name', width: 28 }, { header: 'ตำแหน่ง / หน้าที่', key: 'position', width: 22 }, plate, org, no, zone, status, ...gates,
  ], riderRows);
  addSheet(wb, `เกิน ${FACTORY_LIMIT_MIN} นาที`, `รถที่อยู่โซนโรงงานเกิน ${FACTORY_LIMIT_MIN} นาที`, `${period}  ·  ${overRows.length} ครั้ง`, [
    date, plate, org, no, { header: 'เข้าป้อม 2', key: 'in2', width: 12, center: true }, { header: 'ออกป้อม 2', key: 'out2', width: 20, center: true },
    { header: 'อยู่ทั้งหมด (นาที)', key: 'minutes', width: 16, center: true }, { header: 'เกินไป (นาที)', key: 'extra', width: 14, center: true },
    { header: 'รถคันนี้เกินรวม (ครั้ง)', key: 'nPlate', width: 18, center: true }, { header: 'บริษัทนี้เกินรวม (ครั้ง)', key: 'nOrg', width: 18, center: true },
  ], overRows);
  return { file: Buffer.from(await wb.xlsx.writeBuffer()), cars: carRows.length, people: riderRows.length, overstays: overRows.length };
}

function addSheet(wb: ExcelJS.Workbook, name: string, title: string, sub: string, cols: Col[], rows: Row[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 4, xSplit: 2, showGridLines: false }] });
  ws.columns = cols.map((c) => ({ key: c.key, width: c.width }));
  const band = (n: number, text: string, height: number, font: Partial<ExcelJS.Font>) => {
    ws.mergeCells(n, 1, n, cols.length);
    const cell = ws.getCell(n, 1);
    cell.value = text;
    cell.font = { name: FONT, ...font };
    cell.fill = solid('FF0F2A5C');
    cell.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(n).height = height;
  };
  band(1, title, 32, { size: 16, bold: true, color: { argb: 'FFFFFFFF' } });
  band(2, `บริษัท น้ำตาลสุรินทร์ จำกัด  ·  ${sub}  ·  ออกรายงานวันที่ ${thDay(todayBkk())} ${timeBkk()} น.  ·  ใช้ภายในเท่านั้น`, 22, { size: 10, color: { argb: 'FFDBEAFE' } });
  ws.getRow(3).height = 8;
  const head = ws.getRow(4);
  head.height = 30;
  cols.forEach((c, n) => {
    const h = head.getCell(n + 1);
    h.value = c.header;
    h.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = solid('FF0369A1');
    h.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  rows.forEach((data, i) => {
    const row = ws.addRow(Object.fromEntries(cols.map((c) => [c.key, data[c.key]])));
    cols.forEach((c, n) => {
      const cell = row.getCell(n + 1);
      const v = data[c.key];
      const red = (c.key === 'over' && v !== '-') || c.key === 'minutes' || c.key === 'extra' || ((c.key === 'nPlate' || c.key === 'nOrg') && Number(v) > 1);
      const color = red ? 'FFB91C1C' : c.key === 'plate' ? 'FF0F2A5C' : v === 'เข้าแล้ว' ? 'FF15803D' : v === '-' || v === 'ไม่ได้เข้า' || v === 'ยังไม่เข้า' ? 'FF94A3B8' : 'FF1E293B';
      cell.font = { name: FONT, size: 10, bold: red || c.key === 'plate', color: { argb: color } };
      cell.fill = solid(i % 2 ? 'FFF8FAFC' : 'FFFFFFFF');
      cell.alignment = { vertical: 'middle', horizontal: c.center ? 'center' : 'left', wrapText: true, indent: c.center ? 0 : 1 };
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } };
    });
  });
  if (!rows.length) {
    const cell = ws.getCell(5, 1);
    cell.value = 'ไม่มีข้อมูลในช่วงวันที่เลือก';
    cell.font = { name: FONT, size: 10, color: { argb: 'FF94A3B8' } };
  }
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols.length } };
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' };
  ws.headerFooter = { oddFooter: `&8${title} — ใช้ภายในเท่านั้น&Rหน้า &P / &N` };
}
