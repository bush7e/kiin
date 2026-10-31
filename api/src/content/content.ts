import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DocumentCategory, NewsCategory } from '@prisma/client';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Response } from 'express';
import { unlink } from 'node:fs/promises';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { parseDateOnly } from '../common/dates';
import { originalName, storedPath, uploadOptions } from '../common/files';
import { PrismaService } from '../common/prisma.service';

class NewsDto {
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsOptional() @IsString() body?: string;
  @IsIn(Object.values(NewsCategory)) category: NewsCategory;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) publishedAt?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class DocumentDto {
  @IsString() @MinLength(1) @MaxLength(255) title: string;
  @IsOptional() @IsString() @MaxLength(50) docCode?: string;
  @IsOptional() @IsString() @MaxLength(10) revision?: string;
  @IsIn(Object.values(DocumentCategory)) category: DocumentCategory;
}

@Controller('news')
export class NewsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.news.findMany({ where: { isActive: true }, orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }], take: 100 });
  }

  @Get('all')
  @Roles('HR')
  all() {
    return this.prisma.news.findMany({ orderBy: { publishedAt: 'desc' } });
  }

  @Post()
  @Roles('HR')
  create(@CurrentUser() user: AuthUser, @Body() dto: NewsDto) {
    return this.prisma.news.create({ data: { ...this.fields(dto), createdBy: user.id } });
  }

  @Put(':id')
  @Roles('HR')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: NewsDto) {
    return this.prisma.news.update({ where: { id }, data: this.fields(dto) });
  }

  @Delete(':id')
  @Roles('HR')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number) {
    const { count } = await this.prisma.news.deleteMany({ where: { id } });
    if (!count) throw new NotFoundException('ไม่พบข่าวนี้ (อาจถูกลบไปแล้ว)');
  }

  private fields(dto: NewsDto) {
    return {
      title: dto.title.trim(),
      body: dto.body?.trim() || null,
      category: dto.category,
      isActive: dto.isActive ?? true,
      ...(dto.publishedAt && { publishedAt: parseDateOnly(dto.publishedAt) }),
    };
  }
}

@Controller('documents')
export class DocumentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.document.findMany({ where: { isActive: true }, orderBy: [{ category: 'asc' }, { title: 'asc' }] });
  }

  @Get(':id/file')
  async download(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const doc = await this.prisma.document.findUnique({ where: { id } });
    if (!doc || !doc.isActive) throw new NotFoundException('ไม่พบเอกสาร');
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`);
    res.sendFile(storedPath(doc.filePath));
  }

  @Post()
  @Roles('HR')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  create(@UploadedFile() file: Express.Multer.File, @Body() dto: DocumentDto) {
    if (!file) throw new BadRequestException('กรุณาเลือกไฟล์');
    return this.prisma.document.create({
      data: {
        title: dto.title.trim(),
        docCode: dto.docCode?.trim() || null,
        revision: dto.revision?.trim() || null,
        category: dto.category,
        fileName: originalName(file),
        filePath: file.filename,
        mimeType: file.mimetype,
      },
    });
  }

  @Delete(':id')
  @Roles('HR')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number) {
    const doc = await this.prisma.document.delete({ where: { id } });
    await unlink(storedPath(doc.filePath)).catch(() => undefined);
  }
}
