import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  CreateDocumentRequestSchema,
  UploadUrlRequestSchema,
  type CreateDocumentRequest,
  type CreateDocumentResponse,
  type DeleteDocumentResponse,
  type Document,
  type DocumentListResponse,
  type DocumentPageText,
  type DocumentStatusResponse,
  type UploadDocumentResponse,
  type UploadUrlRequest,
  type UploadUrlResponse
} from "@readmind/shared";
import { DocumentsService } from "./documents.service.js";

/**
 * 文档 HTTP 控制器。
 * 这里负责路由、参数读取和 shared schema 校验，实际状态变化交给 DocumentsService。
 */
@Controller("documents")
export class DocumentsController {
  constructor(@Inject(DocumentsService) private readonly documentsService: DocumentsService) {}

  /**
   * 创建 PDF 上传地址。
   * 入参来自请求体，先用 UploadUrlRequestSchema 校验，再返回对象存储上传信息。
   */
  @Post("upload-url")
  createUploadUrl(@Body() body: UploadUrlRequest): Promise<UploadUrlResponse> {
    return this.documentsService.createUploadUrl(UploadUrlRequestSchema.parse(body));
  }

  /**
   * 创建云端文档记录。
   * 表示前端已经拿到 storageKey，后端可开始建立索引任务；当前 service 使用内存 mock。
   */
  @Post()
  createDocument(@Body() body: CreateDocumentRequest): Promise<CreateDocumentResponse> {
    return this.documentsService.createDocument(CreateDocumentRequestSchema.parse(body));
  }

  /**
   * 读取历史文档列表。
   * 左侧栏文档库用它恢复已上传论文，而不是只依赖当前本地 File。
   */
  @Get()
  listDocuments(): Promise<DocumentListResponse> {
    return this.documentsService.listDocuments();
  }

  /**
   * 直接上传 PDF 到开发后端。
   * 文件来自 multipart/form-data，service 会保存本地文件、创建文档记录并执行同步索引。
   */
  @Post("upload")
  @UseInterceptors(FileInterceptor("file"))
  uploadDocument(@UploadedFile() file: Express.Multer.File): Promise<UploadDocumentResponse> {
    return this.documentsService.uploadDocument(file);
  }

  /**
   * 查询单个文档摘要。
   * 用于阅读页加载标题、文件名和索引状态；找不到时由 service 抛出 404。
   */
  @Get(":id")
  getDocument(@Param("id") id: string): Promise<Document> {
    return this.documentsService.getDocument(id);
  }

  /**
   * 代理返回原始 PDF 文件。
   * 前端重新打开历史文档时用 blob 加载到 PDF.js。
   */
  @Get(":id/file")
  @Header("Content-Type", "application/pdf")
  async getDocumentFile(@Param("id") id: string): Promise<StreamableFile> {
    const file = await this.documentsService.getDocumentFile(id);
    return new StreamableFile(file.buffer, {
      disposition: `inline; filename="${encodeURIComponent(file.fileName)}"`
    });
  }

  /**
   * 硬删除文档及对象存储文件。
   * Prisma 级联删除 pages/chunks/sessions/messages/annotations。
   */
  @Delete(":id")
  deleteDocument(@Param("id") id: string): Promise<DeleteDocumentResponse> {
    return this.documentsService.deleteDocument(id);
  }

  /**
   * 查询文档索引状态。
   * 前端可轮询该接口，决定是否启用全文问答能力。
   */
  @Get(":id/status")
  getDocumentStatus(@Param("id") id: string): Promise<DocumentStatusResponse> {
    return this.documentsService.getDocumentStatus(id);
  }

  /**
   * 读取指定页文本。
   * 当前页问答和选区上下文扩展会通过该接口获取页内原文。
   */
  @Get(":id/pages/:page/text")
  getPageText(@Param("id") id: string, @Param("page") page: string): Promise<DocumentPageText> {
    return this.documentsService.getPageText(id, Number(page));
  }
}
