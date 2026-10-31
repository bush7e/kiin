export type RoleCode = 'REQUESTER' | 'SAFETY' | 'APPROVER' | 'HR' | 'SECURITY' | 'ADMIN';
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
  visitorTypes: (Named & { requiresOtherText: boolean })[];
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
  /** ผู้อนุมัติที่ระบบจะส่งคำขอให้ — null = ฝ่ายนี้ยังไม่มีผู้อนุมัติในระบบ */
  approver: string | null;
  approverId: number | null;
}

export interface Visitor {
  id: number;
  seq: number;
  fullName: string;
  position: string | null;
  vehiclePlate: string | null;
  qrToken?: string | null;
  gateStatus: 'NOT_ARRIVED' | 'INSIDE' | 'LEFT';
}

export interface RequestSummary {
  id: number;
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
  visitorType: Named;
}

export interface Person {
  id: number;
  fullName: string;
  position: string | null;
}

export interface RequestDetail extends RequestSummary {
  requesterId: number;
  applicantAddress: string | null;
  applicantPhone: string | null;
  hasAttachment: boolean;
  photoRequested: boolean;
  photoReason: string | null;
  visitorTypeId: number;
  approvalDepartmentId: number | null;
  approvalDepartment: Named | null;
  visitorTypeOther: string | null;
  approverId: number | null;
  approver: Person | null;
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
  page: number;
  pageSize: number;
}
