/**
 * Seed: master data and one demo user per role. No sample news, requests or visitors.
 * Every demo account uses the password below — change or remove them before going live.
 */
import { PrismaClient, RoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const DEMO_PASSWORD = '0000';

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

  await Promise.all(
    [
      'กลุ่มหน่วยงานภาครัฐและองค์กรอิสระ',
      'กลุ่มสื่อมวลชนและผู้ผลิตสื่อประชาสัมพันธ์',
      'กลุ่มคณะผู้เยี่ยมชมและศึกษาดูงาน',
      'กลุ่มคณะผู้ตรวจประเมินภายนอก',
      'อื่นๆ',
    ].map((name, i) =>
      prisma.visitorType.create({ data: { name, sortOrder: i + 1, requiresOtherText: name === 'อื่นๆ', requiresBirthDate: name === 'อื่นๆ' } }),
    ),
  );

  await Promise.all(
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

  await Promise.all(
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

  await user('E0001', 'ad', 'ผู้ดูแลระบบ', 'ผู้ดูแลระบบ', itDept.id, ['ADMIN']);
  await user('E0002', 'h', 'นางสาวสมใจ ใจดี', 'ผู้จัดการฝ่ายบริหารทรัพยากรบุคคล', hrDept.id, ['HR', 'REQUESTER']);
  await user('E0003', 's', 'นายปลอดภัย มั่นคง', 'เจ้าหน้าที่ความปลอดภัยวิชาชีพ (จป.)', safetyDept.id, ['SAFETY']);
  const approver = await user('E0004', 'ap', 'นายอนุมัติ เห็นชอบ', 'ผู้จัดการฝ่ายวิศวกรรมและซ่อมบำรุง', engDept.id, ['APPROVER']);
  await user('E0005', 'r', 'นายวิศวะ ซ่อมเก่ง', 'วิศวกรซ่อมบำรุง', engDept.id, ['REQUESTER']);
  // One guard per gate: g1 = ป้อม 1 (ENTRANCE), g2 = ป้อม 2 (FACTORY).
  const guard = await user('E0006', 'g1', 'นายเฝ้าประตู ตรวจดี', 'เจ้าหน้าที่รักษาความปลอดภัย (ป้อม 1)', secDept.id, ['SECURITY']);
  await prisma.user.update({ where: { id: guard.id }, data: { gate: 'ENTRANCE' } });
  const guard2 = await user('E0007', 'g2', 'นายเฝ้าโรงงาน ระวังภัย', 'เจ้าหน้าที่รักษาความปลอดภัย (ป้อม 2)', secDept.id, ['SECURITY']);
  await prisma.user.update({ where: { id: guard2.id }, data: { gate: 'FACTORY' } });
  // ธุรการ: sees cars coming in and cars over 60 minutes in the factory zone; no approval step (user, 14 ธ.ค. 2569).
  await user('E0008', 'c', 'นางสาวธุรการ จัดระเบียบ', 'เจ้าหน้าที่ธุรการ', hrDept.id, ['CLERK']);

  // หัวหน้าฝ่ายของผู้ยื่นคำขอ: requests from ENG go to the ENG manager.
  await prisma.approvalRule.create({ data: { departmentId: engDept.id, approverUserId: approver.id } });

  console.log(`Seeded. Demo users (password "${DEMO_PASSWORD}"): ad, h, s, ap, r, g1 (ป้อม 1), g2 (ป้อม 2), c (ธุรการ)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
