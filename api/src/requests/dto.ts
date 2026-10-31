import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class VisitorDto {
  @IsString() @MinLength(1) @MaxLength(150) fullName: string;
  @IsString() @MinLength(1, { message: 'กรุณาระบุตำแหน่งของผู้เข้าพื้นที่ทุกคน' }) @MaxLength(100) position: string;
  @IsOptional() @IsString() @MaxLength(30) vehiclePlate?: string;
}

export class RequestDto {
  @IsString() @MinLength(1) @MaxLength(150) applicantName: string;
  @IsString() @MinLength(1) @MaxLength(200) applicantOrg: string;
  @IsString() @MinLength(1, { message: 'กรุณากรอกที่อยู่' }) @MaxLength(500) applicantAddress: string;
  @IsString() @MinLength(1, { message: 'กรุณากรอกเบอร์ติดต่อ' }) @MaxLength(30) applicantPhone: string;

  @Matches(DATE, { message: 'วันที่ไม่ถูกต้อง' }) visitDateFrom: string;
  @Matches(DATE, { message: 'วันที่ไม่ถูกต้อง' }) visitDateTo: string;
  @Matches(TIME, { message: 'เวลาไม่ถูกต้อง' }) timeFrom: string;
  @Matches(TIME, { message: 'เวลาไม่ถูกต้อง' }) timeTo: string;

  @IsString() @MinLength(1) @MaxLength(2000) purpose: string;
  @IsBoolean() photoRequested: boolean;
  @IsOptional() @IsString() @MaxLength(500) photoReason?: string;

  @IsInt() visitorTypeId: number;

  /** ฝ่ายที่บุคคลภายนอกจะไปทำงาน — ผู้จัดการฝ่ายนี้เป็นผู้อนุมัติขั้นสุดท้าย */
  @IsInt() approvalDepartmentId: number;
  @IsOptional() @IsString() @MaxLength(200) visitorTypeOther?: string;

  @IsBoolean() hasAttachment: boolean;

  @IsArray() @IsInt({ each: true }) areaIds: number[];

  @IsArray()
  @ArrayMinSize(1, { message: 'ต้องมีผู้เข้าพื้นที่อย่างน้อย 1 คน' })
  @ValidateNested({ each: true })
  @Type(() => VisitorDto)
  visitors: VisitorDto[];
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
  @IsOptional() @IsString() q?: string;
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() page?: number;
}
