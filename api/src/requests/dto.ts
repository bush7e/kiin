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
  @IsOptional() @IsString() @MaxLength(100) position?: string;
  @IsOptional() @IsString() @MaxLength(30) vehiclePlate?: string;
}

export class RequestDto {
  @IsString() @MinLength(1) @MaxLength(150) applicantName: string;
  @IsString() @MinLength(1) @MaxLength(200) applicantOrg: string;
  @IsOptional() @IsString() @MaxLength(500) applicantAddress?: string;
  @IsOptional() @IsString() @MaxLength(30) applicantPhone?: string;

  @Matches(DATE, { message: 'วันที่ไม่ถูกต้อง' }) visitDateFrom: string;
  @Matches(DATE, { message: 'วันที่ไม่ถูกต้อง' }) visitDateTo: string;
  @Matches(TIME, { message: 'เวลาไม่ถูกต้อง' }) timeFrom: string;
  @Matches(TIME, { message: 'เวลาไม่ถูกต้อง' }) timeTo: string;

  @IsString() @MinLength(1) @MaxLength(2000) purpose: string;
  @IsBoolean() photoRequested: boolean;
  @IsOptional() @IsString() @MaxLength(500) photoReason?: string;

  @IsInt() visitorTypeId: number;
  @IsOptional() @IsString() @MaxLength(200) visitorTypeOther?: string;

  @IsBoolean() hasAttachment: boolean;

  @IsArray() @IsInt({ each: true }) areaIds: number[];

  @IsArray()
  @ArrayMinSize(1, { message: 'ต้องมีผู้เข้าพื้นที่อย่างน้อย 1 คน' })
  @ValidateNested({ each: true })
  @Type(() => VisitorDto)
  visitors: VisitorDto[];
}

export class CancelDto {
  @IsString() @MinLength(1, { message: 'กรุณาระบุเหตุผล' }) reason: string;
}

export class AttachmentMetaDto {
  @IsOptional() @IsString() docSubject?: string;
  @IsOptional() @IsString() docNo?: string;
  @IsOptional() @Matches(DATE) docDate?: string;
}

export class AssessDto {
  @IsIn(['LOW', 'MEDIUM', 'HIGH']) riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  @IsArray() @IsInt({ each: true }) measureIds: number[];
  @IsOptional() @IsString() @MaxLength(2000) summary?: string;
  @IsIn(['PASS', 'RETURN']) result: 'PASS' | 'RETURN';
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
