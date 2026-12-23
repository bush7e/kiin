export type RoleCode = 'REQUESTER' | 'SAFETY' | 'APPROVER' | 'HR' | 'SECURITY' | 'CLERK' | 'TRACKER' | 'ADMIN';
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type RequestStatus =
  | 'DRAFT'
  | 'PENDING_SAFETY'
  | 'PENDING_APPROVAL'
  | 'PENDING_HR'
  | 'APPROVED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'RETURNED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface Me {
  id: number;
  username: string;
  fullName: string;
  position: string | null;
  email: string | null;
  phone: string | null;
  department: { id: number; name: string } | null;
  /** ป้อมที่ รปภ. ประจำ (ตั้งโดยผู้ดูแลระบบ) */
  gate: 'ENTRANCE' | 'FACTORY' | null;
  roles: RoleCode[];
  /** HRM = employee signing in with CyberHRM; LOCAL = account kept in this system. */
  source: 'HRM' | 'LOCAL';
}

export interface Named {
  id: number;
  name: string;
}

export interface Master {
  departments: (Named & { code: string })[];
  visitorTypes: (Named & { requiresOtherText: boolean; requiresBirthDate: boolean; trainingSetId: number | null })[];
  areas: (Named & { defaultRiskLevel: RiskLevel })[];
  measures: Named[];
  riskCriteria: { key: string; label: string }[];
}

export type AssessmentResult = 'PASS' | 'CONDITIONAL' | 'REJECT' | 'RETURN';

export interface RiskItem {
  key: string;
  /** Criterion name when it was assessed (absent on older records). */
  label?: string;
  level: RiskLevel;
  note?: string;
}

export interface Division extends Named {
  code: string;
  /** ผู้จัดการที่ระบบจะส่งคำขอให้ (คนใดคนหนึ่งอนุมัติได้) — ว่าง = ฝ่ายนี้ยังไม่มีผู้อนุมัติในระบบ */
  approvers: { id: number; fullName: string; position?: string | null }[];
}

/** Built by api/src/common/plates.ts */
export interface CameWith { plates: string[]; changed: boolean; requested: string | null; label: string }

export interface Visitor {
  id: number;
  seq: number;
  fullName: string;
  position: string | null;
  vehiclePlate: string | null;
  /** the car the guard saw at ป้อม 1 entry (user, 18 ธ.ค. 2569); `changed` = not the one on the request */
  cameWith?: CameWith;
  qrToken?: string | null;
  /** เลขบัตรประชาชน / พาสปอร์ต (ผู้ที่ไม่เกี่ยวข้องเห็นแบบปิดบางส่วน) */
  idCardNo?: string | null;
  /** อายุ (ปี) */
  age?: number | null;
  /** วันเกิด YYYY-MM-DD (ค.ศ.) */
  birthDate?: string | null;
  /** ชื่อตามบัตร / วันบัตรหมดอายุ — รปภ. สแกนหรือกรอกที่ป้อม 1 */
  idCardName?: string | null;
  idCardExpiry?: string | null;
  idCardDocType?: string | null;
  /** รหัสอบรม 6 หลัก — เห็นเฉพาะผู้พาเข้า/แอดมิน */
  trainingCode?: string | null;
  /** สำเนาบัตรประชาชน — GET /api/requests/id-card-copies/:id (null สำหรับผู้ที่ไม่มีสิทธิ์ดู) */
  idCardCopyId?: number | null;
  /** จป. ยืนยันว่าเคยมาแล้ว งานประเภทเดิม (ไม่ต้องอบรมซ้ำ) */
  priorVisitChecked?: boolean;
  gateStatus: 'NOT_ARRIVED' | 'INSIDE' | 'LEFT';
  /** ผ่านป้อม 2 เข้าโซนโรงงานแล้ว */
  inFactory?: boolean;
  /** รับคู่มือความปลอดภัยจาก รปภ. ป้อม 2 แล้ว (ต้องมีก่อนเข้าโซนโรงงาน) */
  handbookAt?: string | null;
  /** พนักงานเพิ่มหน้างานหลังอนุมัติ (มาจริงมากกว่าที่คีย์ไว้) — เข้าโซนโรงงานต้องอบรมผ่านก่อนเข้าป้อม 2; แสดงป้าย NEW */
  addedLateAt?: string | null;
  /** โซนของคนนี้ (ตามรถที่นั่งมา หรือเลือกเองเมื่อไม่มีรถ); null = คำขอเก่า ใช้โซนของคำขอ */
  factoryAccess?: boolean | null;
  /** รถที่นั่งมา (RequestVehicle.id) */
  vehicleId?: number | null;
  /** ประเภท + ชุดอบรมของคนนี้ (รายคนตั้งแต่ 16 ธ.ค. 2569); null = ยังไม่เลือก. หน้าป้อมส่ง visitorType เป็นข้อความ */
  visitorTypeId?: number | null;
  visitorType?: (Named & { requiresOtherText: boolean; requiresBirthDate: boolean }) | string | null;
  visitorTypeOther?: string | null;
  trainingSetId?: number | null;
  trainingSet?: { id: number; name: string; isActive: boolean } | null;
  /** รปภ. ตรวจขาออกแล้วพบปัญหา — ยังไม่ให้ออก รอ HR (ที่ป้อมเท่านั้น) */
  hold?: GateHold | null;
  /** เคยตรวจขาออกไม่ผ่านในการมาครั้งก่อน (นับจากเลขบัตร) */
  pastIssues?: number;
  /** ที่ป้อม: เหตุผลที่ยังเข้าป้อม 2 ไม่ได้ (รอ จป. / ยังอบรมไม่ผ่าน); null = เข้าได้ */
  factoryBlock?: string | null;
  /** ที่ป้อม: ยังไม่ผ่านการอบรม (ป้อม 2 แสดง QR อบรมของคนนี้ พร้อม trainingCode) */
  untrained?: boolean;
  /** ประวัติพฤติกรรมที่ HR บันทึก (ที่ป้อม) — null = ไม่มี */
  behavior?: { count: number; categories: string[]; last: string | null } | null;
}

/** "ผู้รับเหมา", or the job chosen / typed under "อื่นๆ" (gate screens already get it as text). */
export const visitorTypeText = (v: Pick<Visitor, 'visitorType' | 'visitorTypeOther'>): string | null =>
  typeof v.visitorType === 'string' ? v.visitorType : v.visitorTypeOther || v.visitorType?.name || null;

export interface GateHold {
  id: number;
  reason: string;
  note: string | null;
  gate: 'ENTRANCE' | 'FACTORY';
  at: string;
  by: string;
  hasPhoto: boolean;
}

/** ป้อม 2 (โซนโรงงาน) after HR's approval: WAIT รอ จป., PASS อนุญาต, REJECT ไม่อนุญาต; null = ไม่ต้องผ่าน จป. */
export type SafetyState = 'WAIT' | 'PASS' | 'REJECT';

export interface RequestSummary {
  id: number;
  safetyState?: SafetyState | null;
  requestNo: string;
  status: RequestStatus;
  applicantName: string;
  applicantOrg: string;
  purpose: string;
  visitDateFrom: string;
  visitDateTo: string;
  timeFrom: string;
  timeTo: string;
  visitorCount: number;
  createdAt: string;
  submittedAt: string | null;
  requester: { id: number; fullName: string };
  department: { id: number; name: string } | null;
  approvalDepartment?: { id: number; name: string } | null;
  visitorType: Named;
  /** /requests list: safety test set + how many of the visitors hold a valid pass (null = no set chosen) */
  training?: { setName: string; passed: number; total: number } | null;
  /** ยื่นเองที่ป้อม (no host employee, no manager / HR) */
  selfSubmitted?: boolean;
  /** /requests list: names and car plates (จป. queue, self-submitted box) */
  people?: string[];
  vehicles?: { plate: string }[];
  /** จป. queue, self-submitted box: other requests the same day with the same plate digits / birth date (อาจยื่นซ้ำ) */
  repeats?: { id: number; requestNo: string }[];
}

export interface Person {
  id: number;
  fullName: string;
  position: string | null;
}

export interface RequestDetail extends RequestSummary {
  /** อยู่เกินเวลา: still inside past the allowed time (inside) or left late at ป้อม 1 (at = exit time) */
  overtime?: { fullName: string; minutes: number; at: string | null; inside: boolean }[];
  gateLogs?: {
    id: number; direction: 'IN' | 'OUT'; loggedAt: string; gate: 'ENTRANCE' | 'FACTORY' | null; gateName: string | null; method: 'QR' | 'MANUAL';
    note: string | null; exitChecked: boolean; geoChecked: boolean; geoDistanceM: number | null; geoAccuracyM: number | null;
    /** ป้อม 1 entry: car the guard saw ('' = no car, null = not asked) */
    vehiclePlateChecked?: string | null;
    visitor: { fullName: string }; guard: { fullName: string };
  }[];
  /** ผลตรวจขาออกที่ รปภ. พบปัญหา (releasedAt = ปล่อยออกแล้ว) */
  gateIssues?: { id: number; reason: string; note: string | null; gate: 'ENTRANCE' | 'FACTORY'; photo: string | null; createdAt: string; releasedAt: string | null; hrResult?: string | null; hrNote?: string | null; hrAt?: string | null; hrBy?: { fullName: string } | null; visitor: { fullName: string; vehiclePlate: string | null }; guard: { fullName: string } }[];
  requesterId: number;
  applicantAddress: string | null;
  applicantPhone: string | null;
  hasAttachment: boolean;
  photoRequested: boolean;
  /** true = เข้าโซนโรงงานด้วย; false = เฉพาะโซนออฟฟิศ; null = ร่างที่ยังไม่เลือก */
  factoryAccess: boolean | null;
  photoReason: string | null;
  visitorTypeId: number;
  approvalDepartmentId: number | null;
  approvalDepartment: Named | null;
  visitorTypeOther: string | null;
  areaOther: string | null;
  /** ชุดอบรมของหัวหน้าคณะ (คนที่ 1) — ของแต่ละคนอยู่ที่ visitors[] */
  trainingSetId?: number | null;
  trainingSet?: { id: number; name: string; isActive: boolean } | null;
  /** รถที่นำเข้ามา: โซน + บัตรผ่านต่อคัน (user, 14 ธ.ค. 2569) */
  vehicles?: RequestVehicle[];
  /** รถ/บริษัทนี้เคยอยู่โซนโรงงานเกิน 60 นาทีในคำขออื่น */
  factoryRepeat?: { plates: { plate: string; count: number }[]; org: number };
  /** ผู้เข้าพื้นที่ที่ HR บันทึกประวัติพฤติกรรมไว้ (เฉพาะเจ้าหน้าที่ในสายงาน) */
  behavior?: { visitorId: number; fullName: string; count: number; categories: string[]; last: string | null }[];
  /** QR ใบเดียวสำหรับทั้งกลุ่มคณะ */
  groupToken?: string | null;
  approverId: number | null;
  /** คนที่กดอนุมัติเข้าพื้นที่จริง */
  approver: Person | null;
  /** ผู้จัดการที่ยังอนุมัติได้ขณะรออนุมัติ (ว่าง = ผู้มีสิทธิ์ผู้จัดการฝ่ายทุกคน) */
  pendingApprovers: Person[];
  /** ผู้ที่เปิดหน้านี้กดอนุมัติเข้าพื้นที่ได้หรือไม่ */
  canApprove: boolean;
  approvedAt: string | null;
  cancelReason: string | null;
  requester: Person & { phone: string | null; email: string | null };
  areas: { area: Named & { defaultRiskLevel: RiskLevel } }[];
  visitors: Visitor[];
  attachments: {
    id: number;
    docSubject: string | null;
    docNo: string | null;
    docDate: string | null;
    fileName: string;
    fileSize: number;
  }[];
  assessments: {
    id: number;
    riskLevel: RiskLevel;
    summary: string | null;
    conditions: string | null;
    items: RiskItem[] | null;
    result: AssessmentResult;
    assessedAt: string;
    assessor: Person;
    measures: { measure: Named }[];
  }[];
  actions: {
    id: number;
    step: 'REQUESTER' | 'SAFETY' | 'APPROVER' | 'HR' | 'SYSTEM';
    action: string;
    fromStatus: RequestStatus | null;
    toStatus: RequestStatus;
    comment: string | null;
    createdAt: string;
    actor: Person | null;
  }[];
}

export interface Paged<T> {
  items: T[];
  total: number;
  /** /requests only: how many people the matching requests bring in. */
  visitors?: number;
  page: number;
  pageSize: number;
}

export interface RequestVehicle {
  id: number;
  seq: number;
  plate: string;
  /** true = บัตรเหลือง (เข้าโซนโรงงาน), false = บัตรเขียว, null = ยังไม่เลือก */
  factoryAccess: boolean | null;
  /** QR บัตรผ่านของรถ (หลังอนุมัติ) */
  passToken?: string | null;
  addedLateAt?: string | null;
  /** อยู่ในโซนโรงงานตั้งแต่ (จับเวลา 60 นาที) */
  factoryInAt?: string | null;
}
