import { Inject, Injectable } from "@nestjs/common";
import type { Annotation, CreateAnnotationRequest } from "@readmind/shared";
import { PrismaService } from "../database/prisma.service.js";

/**
 * 批注业务服务。
 * 批注落库保存，保证用户重新打开文档后可以恢复页内高亮和笔记。
 */
@Injectable()
export class AnnotationsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * 创建批注记录。
   * 当前保存页码、文本、颜色和可选笔记，后续可扩展 PDF bbox。
   */
  async createAnnotation(input: CreateAnnotationRequest): Promise<Annotation> {
    const annotation = await this.prisma.annotation.create({
      data: {
        documentId: input.documentId,
        page: input.page,
        text: input.text,
        note: input.note,
        color: input.color
      }
    });

    return toAnnotationDto(annotation);
  }

  /**
   * 读取文档批注列表。
   * 如果文档尚无批注，数据库自然返回空数组。
   */
  async listAnnotations(documentId: string): Promise<Annotation[]> {
    const annotations = await this.prisma.annotation.findMany({
      where: { documentId },
      orderBy: { createdAt: "asc" }
    });

    return annotations.map(toAnnotationDto);
  }
}

/**
 * 把 Prisma 批注实体转换为 shared DTO。
 * Date 转 ISO 字符串，null note 转 undefined，保持前端类型简洁。
 */
function toAnnotationDto(annotation: {
  id: string;
  documentId: string;
  page: number;
  text: string;
  note: string | null;
  color: string;
  createdAt: Date;
}): Annotation {
  return {
    id: annotation.id,
    documentId: annotation.documentId,
    page: annotation.page,
    text: annotation.text,
    note: annotation.note ?? undefined,
    color: annotation.color,
    createdAt: annotation.createdAt.toISOString()
  };
}
