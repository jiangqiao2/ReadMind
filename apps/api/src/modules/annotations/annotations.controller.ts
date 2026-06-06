import { Body, Controller, Get, Inject, Post, Query } from "@nestjs/common";
import {
  CreateAnnotationRequestSchema,
  type Annotation,
  type CreateAnnotationRequest
} from "@readmind/shared";
import { AnnotationsService } from "./annotations.service.js";

/**
 * 批注 HTTP 控制器。
 * 负责创建和读取文档批注，入参统一经过 shared schema 校验。
 */
@Controller("annotations")
export class AnnotationsController {
  constructor(@Inject(AnnotationsService) private readonly annotationsService: AnnotationsService) {}

  /**
   * 创建页内批注。
   * 当前只保存页码、文本、颜色和可选笔记，后续会增加 PDF 坐标范围。
   */
  @Post()
  createAnnotation(@Body() body: CreateAnnotationRequest): Promise<Annotation> {
    return this.annotationsService.createAnnotation(CreateAnnotationRequestSchema.parse(body));
  }

  /**
   * 查询指定文档的批注列表。
   * documentId 来自 query 参数，前端打开文档时用它恢复批注层。
   */
  @Get()
  listAnnotations(@Query("documentId") documentId: string): Promise<Annotation[]> {
    return this.annotationsService.listAnnotations(documentId);
  }
}
