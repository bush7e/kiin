/** ลิงก์ให้ผู้มาเยือนกรอกข้อมูลเอง (user, 21 ธ.ค. 2569) — shapes shared by /i/<token>, /invites and the request form. */
export type InviteStatus = 'OPEN' | 'SUBMITTED' | 'RETURNED' | 'USED' | 'DECLINED' | 'CANCELLED';

export interface InvitePerson {
  fullName: string;
  title: string;
  titleOther: string;
  name: string;
  position: string;
  birthDate: string | null;
  /** '' = no car */
  plate: string;
  /** 6-digit training code, given when the list is sent */
  code?: string;
}
export interface InviteData {
  org: string;
  address: string;
  phone: string;
  /** the first one is the head of the party */
  people: InvitePerson[];
}
export interface Invite {
  id: number;
  token: string;
  label: string;
  visitorTypeId: number;
  visitorTypeOther: string | null;
  trainingSetId: number | null;
  /** card colour chosen with the link: true = เหลือง (training), false = เขียว (none), null = an older link */
  factoryAccess: boolean | null;
  status: InviteStatus;
  /** YYYY-MM-DD: last day to fill it in; once sent, last day the employee can take it */
  expiresOn: string;
  data: InviteData | null;
  message: string | null;
  submittedAt: string | null;
}
