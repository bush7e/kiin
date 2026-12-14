/**
 * Seed: master data and one demo user per role. Sample news + requests only with SEED_SAMPLES=1.
 * Every demo account uses the password below — change or remove them before going live.
 */
import { PrismaClient, RequestStatus, RoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

const prisma = new PrismaClient();
const DEMO_PASSWORD = '0000';

const day = (offset: number) => {
  const d = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date()) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};

async function main() {
  if (await prisma.user.count()) {
    console.log('Database already has users — skipping seed.');
    return;
  }

  const [hrDept, prodDept, engDept, safetyDept, secDept, itDept] = await Promise.all(
    [
      ['HR', 'ฝ่ายบริหารทรัพยากรมนุษย์'],
      ['PROD', 'ฝ่ายผลิต'],
      ['ENG', 'ฝ่ายวิศวกรรมและซ่อมบำรุง'],
      ['SHE', 'ฝ่ายความปลอดภัยและสิ่งแวดล้อม'],
      ['SEC', 'แผนกรักษาความปลอดภัย'],
      ['IT', 'ผู้ดูแลระบบ (IT)'], // kept apart from HR so admin is not mistaken for HR staff
    ].map(([code, name]) => prisma.department.create({ data: { code, name } })),
  );

  const types = await Promise.all(
    [
      'กลุ่มหน่วยงานภาครัฐและองค์กรอิสระ',
      'กลุ่มสื่อมวลชนและผู้ผลิตสื่อประชาสัมพันธ์',
      'กลุ่มคณะผู้เยี่ยมชมและศึกษาดูงาน',
      'กลุ่มคณะผู้ตรวจประเมินภายนอก',
      'อื่นๆ',
    ].map((name, i) =>
      prisma.visitorType.create({ data: { name, sortOrder: i + 1, requiresOtherText: name === 'อื่นๆ' } }),
    ),
  );

  const areas = await Promise.all(
    [
      ['อาคารสำนักงาน', 'LOW'],
      ['ห้องประชุม', 'LOW'],
      ['โรงหีบอ้อย', 'HIGH'],
      ['หม้อไอน้ำ (Boiler)', 'HIGH'],
      ['คลังสารเคมี', 'HIGH'],
      ['โกดังน้ำตาล', 'MEDIUM'],
      ['ลานอ้อย', 'MEDIUM'],
      ['ระบบบำบัดน้ำเสีย', 'MEDIUM'],
    ].map(([name, defaultRiskLevel]) =>
      prisma.area.create({ data: { name, defaultRiskLevel: defaultRiskLevel as 'LOW' | 'MEDIUM' | 'HIGH' } }),
    ),
  );

  const measures = await Promise.all(
    [
      'สวมหมวกนิรภัยและรองเท้านิรภัยตลอดเวลา',
      'สวมเสื้อสะท้อนแสง',
      'ต้องมีพนักงานนำทางตลอดเวลา',
      'รับฟังการชี้แจงความปลอดภัยก่อนเข้าพื้นที่',
      'ห้ามเข้าพื้นที่อันตรายที่มีป้ายห้ามเข้า',
      'ห้ามสูบบุหรี่และห้ามใช้เปลวไฟ',
      'สวมหน้ากากกันฝุ่น/สารเคมี',
      'ขออนุญาตทำงานกับความร้อน (Hot Work Permit)',
    ].map((name) => prisma.controlMeasure.create({ data: { name } })),
  );

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const user = (
    employeeCode: string,
    username: string,
    fullName: string,
    position: string,
    departmentId: number,
    roles: RoleCode[],
  ) =>
    prisma.user.create({
      data: {
        employeeCode,
        username,
        fullName,
        position,
        departmentId,
        passwordHash: hash,
        email: `${username}@example.com`,
        roles: { create: roles.map((role) => ({ role })) },
      },
    });

  const admin = await user('E0001', 'ad', 'ผู้ดูแลระบบ', 'ผู้ดูแลระบบ', itDept.id, ['ADMIN']);
  const hr = await user('E0002', 'h', 'นางสาวสมใจ ใจดี', 'ผู้จัดการฝ่ายบริหารทรัพยากรบุคคล', hrDept.id, ['HR', 'REQUESTER']);
  const safety = await user('E0003', 's', 'นายปลอดภัย มั่นคง', 'เจ้าหน้าที่ความปลอดภัยวิชาชีพ (จป.)', safetyDept.id, ['SAFETY']);
  const approver = await user('E0004', 'ap', 'นายอนุมัติ เห็นชอบ', 'ผู้จัดการฝ่ายวิศวกรรมและซ่อมบำรุง', engDept.id, ['APPROVER']);
  const requester = await user('E0005', 'r', 'นายวิศวะ ซ่อมเก่ง', 'วิศวกรซ่อมบำรุง', engDept.id, ['REQUESTER']);
  // One guard per gate: g1 = ป้อม 1 (ENTRANCE), g2 = ป้อม 2 (FACTORY).
  const guard = await user('E0006', 'g1', 'นายเฝ้าประตู ตรวจดี', 'เจ้าหน้าที่รักษาความปลอดภัย (ป้อม 1)', secDept.id, ['SECURITY']);
  await prisma.user.update({ where: { id: guard.id }, data: { gate: 'ENTRANCE' } });
  const guard2 = await user('E0007', 'g2', 'นายเฝ้าโรงงาน ระวังภัย', 'เจ้าหน้าที่รักษาความปลอดภัย (ป้อม 2)', secDept.id, ['SECURITY']);
  await prisma.user.update({ where: { id: guard2.id }, data: { gate: 'FACTORY' } });
  // ธุรการ: sees cars coming in and cars over 60 minutes in the factory zone; no approval step (user, 14 ธ.ค. 2569).
  await user('E0008', 'c', 'นางสาวธุรการ จัดระเบียบ', 'เจ้าหน้าที่ธุรการ', hrDept.id, ['CLERK']);
  void admin;

  // หัวหน้าฝ่ายของผู้ยื่นคำขอ: requests from ENG go to the ENG manager.
  await prisma.approvalRule.create({ data: { departmentId: engDept.id, approverUserId: approver.id } });

  // Sample news + sample requests only on request (SEED_SAMPLES=1): a real install starts with no demo data, only the demo users.
  const withSamples = process.env.SEED_SAMPLES === '1';
  if (withSamples) await prisma.news.createMany({
    data: [
      { title: 'ประกาศปรับปรุงระเบียบการเข้าพื้นที่โรงงาน ฉบับปรับปรุง พ.ศ. 2569', category: 'ANNOUNCE', createdBy: hr.id, publishedAt: day(-3) },
      { title: 'แนวทางการประเมินความเสี่ยง (จป.)', category: 'GUIDELINE', createdBy: safety.id, publishedAt: day(-6) },
      { title: 'ข้อควรระวังในการทำงานพื้นที่อับอากาศ', category: 'WARNING', createdBy: safety.id, publishedAt: day(-9) },
    ],
  });

  // Sample requests spread over recent months so the dashboard has something to show.
  const samples: {
    org: string; name: string; purpose: string; type: number; area: number[]; offset: number; status: RequestStatus;
    visitors: [string, string, string?][];
  }[] = [
    { org: 'บริษัท ซัพพลาย จำกัด', name: 'นายวรพล แสงดี', purpose: 'ติดตั้งอุปกรณ์ระบบไฟฟ้า', type: 4, area: [2], offset: 0, status: 'PENDING_SAFETY', visitors: [['นายวรพล แสงดี', 'ช่างไฟฟ้า', 'กข 1234 สุรินทร์'], ['นายสมชาย ใจเย็น', 'ผู้ช่วยช่าง']] },
    { org: 'บริษัท คลีน เซอร์วิส จำกัด', name: 'น.ส.กมลวรรณ มีนา', purpose: 'ทำความสะอาดถังเก็บสารเคมี', type: 4, area: [4], offset: 0, status: 'APPROVED', visitors: [['น.ส.กมลวรรณ มีนา', 'หัวหน้างาน', '1กก 5678 กรุงเทพมหานคร'], ['นายประเสริฐ ดีงาม', 'พนักงาน'], ['นายสุนทร ขยัน', 'พนักงาน']] },
    { org: 'บริษัท เอ็นไวรอนเมนท์ จำกัด', name: 'นายกิตติพงษ์ วัฒนกุล', purpose: 'เก็บตัวอย่างน้ำทิ้ง', type: 3, area: [7], offset: 1, status: 'PENDING_HR', visitors: [['นายกิตติพงษ์ วัฒนกุล', 'นักวิทยาศาสตร์']] },
    { org: 'บริษัท ทีเค เซอร์วิส', name: 'น.ส.สุภาวดี รัตนกุล', purpose: 'ซ่อมบำรุงเครื่องจักร', type: 4, area: [3], offset: -2, status: 'REJECTED', visitors: [['น.ส.สุภาวดี รัตนกุล', 'วิศวกร']] },
    { org: 'บริษัท กรีน ดีไซน์ จำกัด', name: 'นายวิทยา ศรีสุข', purpose: 'เข้าประชุมนำเสนองาน', type: 4, area: [1], offset: -5, status: 'CANCELLED', visitors: [['นายวิทยา ศรีสุข', 'ผู้จัดการ']] },
    { org: 'สำนักงานอุตสาหกรรมจังหวัดสุรินทร์', name: 'นายรัฐ ราชการ', purpose: 'ตรวจติดตามการปฏิบัติตามกฎหมาย', type: 0, area: [0, 2], offset: -20, status: 'COMPLETED', visitors: [['นายรัฐ ราชการ', 'นักวิชาการอุตสาหกรรม'], ['น.ส.ใจดี ตรวจสอบ', 'เจ้าพนักงาน']] },
    { org: 'มหาวิทยาลัยราชภัฏสุรินทร์', name: 'อ.ศึกษา ดูงาน', purpose: 'นำนักศึกษาศึกษาดูงานกระบวนการผลิตน้ำตาล', type: 2, area: [0, 5], offset: -45, status: 'COMPLETED', visitors: [['อ.ศึกษา ดูงาน', 'อาจารย์'], ['นายนักศึกษา หนึ่ง', 'นักศึกษา'], ['น.ส.นักศึกษา สอง', 'นักศึกษา']] },
    { org: 'สถานีโทรทัศน์ท้องถิ่น', name: 'นายข่าว ทันใจ', purpose: 'ถ่ายทำสารคดีฤดูหีบอ้อย', type: 1, area: [6], offset: -75, status: 'COMPLETED', visitors: [['นายข่าว ทันใจ', 'ผู้สื่อข่าว'], ['นายกล้อง ชัดเจน', 'ช่างภาพ']] },
    { org: 'บริษัท ตรวจรับรอง ISO จำกัด', name: 'นางมาตรฐาน สากล', purpose: 'ตรวจประเมินระบบ ISO 45001', type: 3, area: [0, 2, 3], offset: -110, status: 'COMPLETED', visitors: [['นางมาตรฐาน สากล', 'Lead Auditor']] },
  ];

  const yearBe = day(0).getUTCFullYear() + 543;
  let n = 0;
  for (const s of withSamples ? samples : []) {
    n++;
    const visitDate = day(s.offset);
    const created = new Date(visitDate.getTime() - 3 * 86400000);
    const reached = (st: RequestStatus) => {
      const order: RequestStatus[] = ['PENDING_SAFETY', 'PENDING_HR', 'PENDING_APPROVAL', 'APPROVED', 'IN_PROGRESS', 'COMPLETED'];
      return order.indexOf(s.status) >= order.indexOf(st);
    };
    const approved = reached('APPROVED');
    const req = await prisma.request.create({
      data: {
        requestNo: `${yearBe}/${String(n).padStart(4, '0')}`,
        requesterId: requester.id,
        departmentId: requester.departmentId,
        applicantName: s.name,
        applicantOrg: s.org,
        applicantPhone: '08-1234-5678',
        visitDateFrom: visitDate,
        visitDateTo: visitDate,
        timeFrom: '09:00',
        timeTo: '16:00',
        visitorCount: s.visitors.length,
        purpose: s.purpose,
        visitorTypeId: types[s.type].id,
        visitorTypeOther: s.type === 4 ? 'ผู้รับเหมา' : null,
        status: s.status,
        approverId: reached('PENDING_APPROVAL') || s.status === 'REJECTED' ? approver.id : null,
        submittedAt: created,
        approvedAt: approved ? created : null,
        cancelReason: s.status === 'CANCELLED' ? 'เลื่อนการประชุม' : null,
        createdAt: created,
        areas: { create: s.area.map((i) => ({ areaId: areas[i].id })) },
        visitors: {
          create: s.visitors.map(([fullName, position, vehiclePlate], i) => ({
            seq: i + 1,
            fullName,
            position,
            vehiclePlate: vehiclePlate ?? null,
            qrToken: approved ? randomBytes(18).toString('base64url') : null,
            gateStatus: s.status === 'COMPLETED' ? 'LEFT' : 'NOT_ARRIVED',
          })),
        },
      },
    });

    const actions: { step: 'REQUESTER' | 'SAFETY' | 'APPROVER' | 'HR' | 'SYSTEM'; action: any; to: RequestStatus; actorId: number | null; comment?: string }[] = [
      { step: 'REQUESTER', action: 'SUBMIT', to: 'PENDING_SAFETY', actorId: requester.id },
    ];
    if (reached('PENDING_HR') || s.status === 'REJECTED') {
      await prisma.riskAssessment.create({
        data: {
          requestId: req.id,
          assessorId: safety.id,
          riskLevel: s.area.some((i) => i >= 2 && i <= 4) ? 'HIGH' : 'LOW',
          result: 'PASS',
          summary: 'ปฏิบัติตามมาตรการความปลอดภัยที่กำหนด',
          items: ['work', 'area', 'tools', 'chemicals', 'environment', 'experience'].map((key) => ({
            key,
            level: key === 'area' && s.area.some((i) => i >= 2 && i <= 4) ? 'HIGH' : 'LOW',
          })),
          assessedAt: created,
          measures: { create: [0, 2, 3].map((i) => ({ measureId: measures[i].id })) },
        },
      });
      actions.push({ step: 'SAFETY', action: 'PASS', to: 'PENDING_HR', actorId: safety.id });
    }
    if (reached('PENDING_APPROVAL') || s.status === 'REJECTED') actions.push({ step: 'HR', action: 'APPROVE', to: 'PENDING_APPROVAL', actorId: hr.id });
    if (s.status === 'REJECTED') actions.push({ step: 'APPROVER', action: 'REJECT', to: 'REJECTED', actorId: approver.id, comment: 'ช่วงนี้อยู่ระหว่างฤดูหีบ ไม่สะดวกให้เข้าพื้นที่' });
    if (approved) actions.push({ step: 'APPROVER', action: 'APPROVE', to: 'APPROVED', actorId: approver.id });
    if (s.status === 'COMPLETED') actions.push({ step: 'SYSTEM', action: 'COMPLETE', to: 'COMPLETED', actorId: null });
    if (s.status === 'CANCELLED') actions.push({ step: 'REQUESTER', action: 'CANCEL', to: 'CANCELLED', actorId: requester.id, comment: 'เลื่อนการประชุม' });

    let from: RequestStatus = 'DRAFT';
    for (const [i, a] of actions.entries()) {
      await prisma.requestAction.create({
        data: {
          requestId: req.id,
          step: a.step,
          action: a.action,
          fromStatus: from,
          toStatus: a.to,
          actorId: a.actorId,
          comment: a.comment,
          createdAt: new Date(created.getTime() + i * 3600000),
        },
      });
      from = a.to;
    }
  }
  if (withSamples) await prisma.requestNoSequence.create({ data: { yearBe, lastNo: n } });

  console.log(`Seeded. Demo users (password "${DEMO_PASSWORD}"): ad, h, s, ap, r, g1 (ป้อม 1), g2 (ป้อม 2), c (ธุรการ)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
