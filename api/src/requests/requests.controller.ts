import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { idCardCopyOptions, uploadOptions } from '../common/files';
import { AddVisitorDto, ApproveDto, HistoryCheckDto, AssessDto, AttachmentMetaDto, CancelDto, ExtendDto, HrReviewDto, ListQuery, RequestDto, SubmitDto } from './dto';
import { buildFormPdf, FormData } from './form-pdf';
import { RequestsService } from './requests.service';
import { WorkflowService } from './workflow.service';

@Controller('requests')
export class RequestsController {
  constructor(
    private readonly requests: RequestsService,
    private readonly workflow: WorkflowService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: ListQuery) {
    return this.requests.list(user, q);
  }

  /** สำเนาบัตรประชาชนของผู้เข้าพื้นที่: เก็บไฟล์ แล้วอ่านเลขบัตร/ชื่อ/วันเกิดให้ฟอร์มเติมเอง (ผู้กรอกตรวจแก้ได้). */
  /** ประวัติพฤติกรรม check for the form (user, 14 ธ.ค. 2569): how many HR notes each typed person has. */
  @Post('history-check')
  @HttpCode(200)
  historyCheck(@Body() dto: HistoryCheckDto) {
    return this.requests.historyCheck(dto.people);
  }

  @Post('id-card-copies')
  @Roles('REQUESTER')
  @UseInterceptors(FileInterceptor('file', idCardCopyOptions))
  uploadIdCardCopy(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File) {
    return this.requests.uploadIdCardCopy(user, file);
  }

  @Get('id-card-copies/:copyId')
  async idCardCopy(@CurrentUser() user: AuthUser, @Param('copyId', ParseIntPipe) copyId: number, @Res() res: Response) {
    const f = await this.requests.idCardCopyFile(user, copyId);
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(f.absolutePath);
  }

  /** FM-51110-60 filled in on the customer's own PDF form. */
  @Get(':id/pdf')
  async pdf(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const r = await this.requests.get(user, id);
    const file = await buildFormPdf(r as unknown as FormData);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(`FM-51110-60-${r.requestNo.replace('/', '-')}.pdf`)}`);
    res.send(file);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.requests.get(user, id);
  }

  @Post()
  @Roles('REQUESTER')
  create(@CurrentUser() user: AuthUser, @Body() dto: RequestDto) {
    return this.requests.create(user, dto);
  }

  @Put(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RequestDto) {
    return this.requests.update(user, id, dto);
  }

  /** ADMIN: any request. Others: their own, checked in the service. */
  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.requests.remove(user, id);
  }

  /** The host adds someone who came with the group but was not on the approved request (they must pass the quiz before ป้อม 1). */
  @Post(':id/visitors')
  addVisitor(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: AddVisitorDto) {
    return this.requests.addVisitor(user, id, dto);
  }

  /** ขยายวัน/เวลา — the host or HR, no approval (user, 22 ธ.ค. 2569). */
  @Post(':id/extend')
  extend(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ExtendDto) {
    return this.requests.extend(user, id, dto);
  }

  @Post(':id/submit')
  @HttpCode(204)
  submit(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: SubmitDto) {
    return this.requests.submit(user, id, dto.hostConfirmed === true);
  }

  @Post(':id/cancel')
  @HttpCode(204)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: CancelDto) {
    return this.requests.cancel(user, id, dto.reason);
  }

  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  addAttachment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
    @Body() meta: AttachmentMetaDto,
  ) {
    return this.requests.addAttachment(user, id, file, meta);
  }

  @Delete(':id/attachments/:attId')
  @HttpCode(204)
  removeAttachment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('attId', ParseIntPipe) attId: number,
  ) {
    return this.requests.removeAttachment(user, id, attId);
  }

  @Get(':id/attachments/:attId')
  async downloadAttachment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('attId', ParseIntPipe) attId: number,
    @Res() res: Response,
  ) {
    const att = await this.requests.attachmentFile(user, id, attId);
    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(att.fileName)}`);
    res.sendFile(att.absolutePath);
  }

  @Get(':id/assessment-draft')
  @Roles('SAFETY')
  assessmentDraft(@Param('id', ParseIntPipe) id: number) {
    return this.workflow.draft(id);
  }

  @Post(':id/assess')
  @Roles('SAFETY')
  @HttpCode(204)
  assess(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: AssessDto) {
    return this.workflow.assess(user, id, dto);
  }

  @Post(':id/approve')
  @Roles('APPROVER')
  @HttpCode(204)
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ApproveDto) {
    return this.workflow.approve(user, id, dto);
  }

  @Post(':id/hr-review')
  @Roles('HR')
  @HttpCode(204)
  hrReview(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: HrReviewDto) {
    return this.workflow.hrReview(user, id, dto);
  }
}
