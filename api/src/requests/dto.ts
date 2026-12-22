import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class VisitorDto {
  @IsString() @MinLength(1) @MaxLength(150) fullName: string;
  @IsOptional() @IsString() @MaxLength(100) position?: string;
  @IsOptional() @IsString() @MaxLength(100) vehiclePlate?: string;
  /** เลขบัตรประชาชน 13 หลัก (หรือเลขพาสปอร์ต) */
  @IsOptional() @IsString() @MaxLength(30) idCardNo?: string;
  /** วันเกิด YYYY-MM-DD (ค.ศ.) */
  @IsOptional() @Matches(DATE, { message: 'วันเกิดไม่ถูกต้อง' }) birthDate?: string | null;
  /** อายุ (ปี) */
  @IsOptional() @IsInt() @Min(0) @Max(120) age?: number | null;
  /** สำเนาบัตรที่อัปโหลดผ่าน POST /requests/id-card-copies */
  @IsOptional() @IsInt() idCardCopyId?: number | null;
  /** โซนของคนที่ไม่ได้นำรถมา (คนในรถใช้โซนของรถ) */
  @IsOptional() @IsBoolean() factoryAccess?: boolean | null;
  /** ประเภทบุคคลภายนอกของคนนี้ (user, 16 ธ.ค. 2569); ไม่ส่งมา = ใช้ของคำขอ (ฟอร์มรุ่นเก่า), null = ยังไม่เลือก */
  @IsOptional() @IsInt() visitorTypeId?: number | null;
  @IsOptional() @IsString() @MaxLength(200) visitorTypeOther?: string | null;
  /** ชุดอบรมของคนนี้ — ใช้เฉพาะประเภทที่ไม่ได้ผูกชุดไว้ ที่เหลือ server เลือกให้เอง */
  @IsOptional() @IsInt() trainingSetId?: number | null;
}

/** รถที่นำเข้ามา — โซนต่อคัน (user, 14 ธ.ค. 2569) */
export class VehicleDto {
  @IsString() @MinLength(1) @MaxLength(100) plate: string;
  /** true = โซนใน (บัตรเหลือง), false = โซนนอก (บัตรเขียว), null = ยังไม่เลือก (ร่าง) */
  @IsOptional() @IsBoolean() factoryAccess?: boolean | null;
}

/** A person who turned up at the site after approval (user, 14 ธ.ค. 2569). */
export class AddVisitorDto {
  @IsString() @MinLength(1) @MaxLength(150) fullName: string;
  @IsOptional() @IsString() @MaxLength(100) position?: string;
  @IsOptional() @IsString() @MaxLength(100) vehiclePlate?: string;
  /** วันเกิด YYYY-MM-DD (ค.ศ.) — required unless the person's type does not ask for it */
  @IsOptional() @Matches(DATE, { message: 'วันเกิดไม่ถูกต้อง' }) birthDate?: string | null;
  /** ประเภทของคนนี้; ไม่ส่งมา = ตามหัวหน้าคณะ */
  @IsOptional() @IsInt() visitorTypeId?: number | null;
  @IsOptional() @IsString() @MaxLength(200) visitorTypeOther?: string | null;
  @IsOptional() @IsInt() trainingSetId?: number | null;
  /** โซน — ใช้เมื่อไม่มีรถ หรือรถคันใหม่ (รถคันเดิมใช้โซนของรถ) */
  @IsOptional() @IsBoolean() factoryAccess?: boolean | null;
}

export class RequestDto {
  // Saving a draft accepts incomplete data; everything required is checked when the request is submitted.
  @IsString() @MaxLength(150) applicantName: string;
  @IsString() @MaxLength(200) applicantOrg: string;
  @IsOptional() @IsString() @MaxLength(500) applicantAddress?: string;
  @IsOptional() @IsString() @MaxLength(30) applicantPhone?: string;

  @Matches(DATE, { message: 'วันที่ไม่ถูกต้อง' }) visitDateFrom: string;
  @Matches(DATE, { message: 'วันที่ไม่ถูกต้อง' }) visitDateTo: string;
  @Matches(TIME, { message: 'เวลาไม่ถูกต้อง' }) timeFrom: string;
  @Matches(TIME, { message: 'เวลาไม่ถูกต้อง' }) timeTo: string;

  @IsString() @MaxLength(2000) purpose: string;
  @IsBoolean() photoRequested: boolean;
  @IsOptional() @IsString() @MaxLength(500) photoReason?: string;

  @IsInt() visitorTypeId: number;

  /** หน่วยงานต้นสังกัดของผู้ขออนุญาต — ผู้จัดการฝ่ายนี้เป็นผู้อนุมัติขั้นสุดท้าย */
  @IsOptional() @IsInt() approvalDepartmentId?: number;
  @IsOptional() @IsString() @MaxLength(200) visitorTypeOther?: string;

  /** พื้นที่อื่นๆ นอกรายการ (พิมพ์ระบุเอง) */
  @IsOptional() @IsString() @MaxLength(200) areaOther?: string;

  /** true = ขอเข้าโซนโรงงาน (ป้อม 2) ด้วย; false = เฉพาะโซนออฟฟิศ; ว่าง = ยังไม่เลือก (ร่าง) */
  @IsOptional() @IsBoolean() factoryAccess?: boolean | null;

  /** ชุดอบรมความปลอดภัย (ว่าง = ไม่มีชุดอบรมสำหรับงานนี้) */
  @IsOptional() @IsInt() trainingSetId?: number | null;

  @IsBoolean() hasAttachment: boolean;

  @IsArray() @IsInt({ each: true }) areaIds: number[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VisitorDto)
  visitors: VisitorDto[];

  /** รถแต่ละคัน + โซน; ไม่ส่งมา = ใช้ทะเบียนของผู้เข้าพื้นที่ + โซนรวม (ฟอร์มรุ่นเก่า) */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VehicleDto)
  vehicles?: VehicleDto[];

  /** ข้อมูลที่ผู้มาเยือนกรอกผ่านลิงก์ — ใช้ตอนสร้างคำขอเท่านั้น (user, 21 ธ.ค. 2569) */
  @IsOptional() @IsInt() inviteId?: number;
}

export class SubmitDto {
  /** พนักงานรับรองว่าเป็นผู้พาบุคคลภายนอกเข้าพื้นที่ */
  @IsOptional() @IsBoolean() hostConfirmed?: boolean;
}

export class CancelDto {
  @IsString() @MinLength(1, { message: 'กรุณาระบุเหตุผล' }) reason: string;
}

export class AttachmentMetaDto {
  @IsOptional() @IsString() docSubject?: string;
  @IsOptional() @IsString() docNo?: string;
  @IsOptional() @Matches(DATE) docDate?: string;
}

export class RiskItemDto {
  /** RiskCriterion.code; checked against the active criteria when assessing. */
  @IsString() @MaxLength(50) key: string;
  @IsIn(['LOW', 'MEDIUM', 'HIGH']) level: 'LOW' | 'MEDIUM' | 'HIGH';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class AssessDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => RiskItemDto) items: RiskItemDto[];
  @IsArray() @IsInt({ each: true }) measureIds: number[];
  /** ข้อสรุป / ความเห็นของ จป. */
  @IsOptional() @IsString() @MaxLength(2000) summary?: string;
  /** หมายเหตุเพิ่มเติม / เงื่อนไข */
  @IsOptional() @IsString() @MaxLength(2000) conditions?: string;
  /** Required unless saving a draft. */
  @IsOptional() @IsIn(['PASS', 'CONDITIONAL', 'REJECT', 'RETURN']) result?: 'PASS' | 'CONDITIONAL' | 'REJECT' | 'RETURN';
  @IsOptional() @IsBoolean() draft?: boolean;
}

export class ApproveDto {
  @IsIn(['APPROVE', 'REJECT', 'RETURN']) decision: 'APPROVE' | 'REJECT' | 'RETURN';
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class HrReviewDto {
  @IsIn(['APPROVE', 'REJECT', 'RETURN']) decision: 'APPROVE' | 'REJECT' | 'RETURN';
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}

export class ListQuery {
  @IsOptional() @IsIn(['mine', 'all']) scope?: 'mine' | 'all';
  @IsOptional() @IsString() status?: string;
  /** "me": only requests assigned to the current approver (or not yet assigned). */
  @IsOptional() @IsIn(['me']) approver?: 'me';
  /** จป.'s queue: "wait" = QR is out, ป้อม 2 still shut until จป. decides; "done" = จป. has given a result. */
  @IsOptional() @IsIn(['wait', 'done']) safety?: 'wait' | 'done';
  /** ยื่นเองที่ป้อม (yes) or brought by an employee (no) — the two boxes of the จป. queue */
  @IsOptional() @IsIn(['yes', 'no']) self?: 'yes' | 'no';
  /** oldest first (the self-submitted box: the driver at the gate has waited longest) */
  @IsOptional() @IsIn(['asc', 'desc']) order?: 'asc' | 'desc';
  @IsOptional() @IsString() q?: string;
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
  /** "2026-12" (ค.ศ.): requests whose visit starts in that month. */
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month?: string;
  @IsOptional() @Type(() => Number) @IsInt() page?: number;
}

/** The form asks whether people typed so far have HR behaviour notes (count only — no details reach the host). */
export class HistoryCheckDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => HistoryPersonDto) people: HistoryPersonDto[];
}
export class HistoryPersonDto {
  @IsString() @MaxLength(200) fullName: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) birthDate: string;
}

/** The host extends the visit (user, 22 ธ.ค. 2569): no approval, takes effect at once. */
export class ExtendDto {
  @Matches(DATE, { message: 'วันที่ไม่ถูกต้อง' }) visitDateTo: string;
  @Matches(TIME, { message: 'เวลาไม่ถูกต้อง' }) timeFrom: string;
  @Matches(TIME, { message: 'เวลาไม่ถูกต้อง' }) timeTo: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
