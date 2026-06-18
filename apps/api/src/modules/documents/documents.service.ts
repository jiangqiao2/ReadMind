import {
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException
} from "@nestjs/common";
import type {
  CreateDocumentRequest,
  CreateDocumentResponse,
  DeleteDocumentResponse,
  Document,
  DocumentListResponse,
  DocumentPageText,
  DocumentStatusResponse,
  UploadDocumentResponse,
  UploadUrlRequest,
  UploadUrlResponse
} from "@readmind/shared";
import { PrismaService } from "../database/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import {
  getDocumentIndexingStaleAfterMs,
  staleIndexingError
} from "./document-indexing.constants.js";
import { DocumentIndexingQueue } from "./document-indexing.queue.js";

function normalizeUploadFileName(fileName: string): string {
  if (!/[\u0080-\u00ff]/.test(fileName)) {
    return fileName;
  }

  const decoded = Buffer.from(fileName, "latin1").toString("utf8");
  return decoded.includes("\uFFFD") ? fileName : decoded;
}

/**
 * 文档业务服务。
 * 当前实现已经从内存 mock 升级为 Prisma 持久化，并在开发模式把 PDF 保存到本地 storage。
 */
@Injectable()
export class DocumentsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StorageService) private readonly storage: StorageService,
    @Inject(DocumentIndexingQueue) private readonly indexingQueue: DocumentIndexingQueue
  ) {}

  /**
   * 生成上传地址。
   * 当前仍保留 mock URL，方便未来切回对象存储预签名上传；真实可用路径优先走 uploadDocument。
   */
  createUploadUrl(input: UploadUrlRequest): Promise<UploadUrlResponse> {
    return this.storage.createPresignedUploadUrl(input);
  }

  /**
   * 按创建时间倒序读取历史文档。
   * 单用户 MVP 暂不按 ownerId 过滤。
   */
  async listDocuments(): Promise<DocumentListResponse> {
    const documents = await this.prisma.document.findMany({
      orderBy: { createdAt: "desc" }
    });
    return { documents: documents.map(toDocumentDto) };
  }

  /**
   * 创建云端文档记录。
   * 该接口服务于未来对象存储流程；当前会写入数据库并保持 indexing 状态。
   */
  async createDocument(input: CreateDocumentRequest): Promise<CreateDocumentResponse> {
    const created = await this.prisma.document.create({
      data: {
        title: input.title,
        fileName: input.fileName,
        storageKey: input.storageKey,
        status: "indexing",
        pageCount: 0,
        indexingError: null,
        indexedAt: null
      }
    });

    await this.enqueueDocumentForIndexing({
      documentId: created.id,
      storageKey: created.storageKey
    });

    return { document: toDocumentDto(created) };
  }

  /**
   * 兼容开发期 multipart 直传。
   * 文件会先保存进 S3/RustFS，再创建文档记录并进入异步索引队列。
   */
  async uploadDocument(file: Express.Multer.File): Promise<UploadDocumentResponse> {
    if (!file) {
      throw new NotFoundException("PDF file was not provided");
    }

    const originalName = normalizeUploadFileName(file.originalname);
    const stored = await this.storage.putDocumentObject({
      fileName: originalName,
      contentType: file.mimetype || "application/pdf",
      body: file.buffer
    });

    const created = await this.prisma.document.create({
      data: {
        title: originalName.replace(/\.pdf$/i, ""),
        fileName: originalName,
        storageKey: stored.storageKey,
        status: "indexing",
        pageCount: 0,
        indexingError: null,
        indexedAt: null
      }
    });

    await this.enqueueDocumentForIndexing({
      documentId: created.id,
      storageKey: created.storageKey
    });

    return { document: toDocumentDto(created) };
  }

  /**
   * 按 id 读取文档摘要。
   * 找不到时抛出 NotFoundException，让 Controller 返回标准 404。
   */
  async getDocument(id: string): Promise<Document> {
    return this.getFreshDocument(id);
  }

  /**
   * 从对象存储读取原始 PDF。
   * 文档不存在时返回 404，存储读取失败交给 Nest 返回标准错误。
   */
  async getDocumentFile(id: string): Promise<{ buffer: Buffer; fileName: string }> {
    const document = await this.prisma.document.findUnique({ where: { id } });
    if (!document) {
      throw new NotFoundException(`Document ${id} was not found`);
    }

    return {
      buffer: await this.storage.getObjectBuffer(document.storageKey),
      fileName: document.fileName
    };
  }

  /**
   * 硬删除文档及 PDF 对象。
   * 数据库删除依赖 Prisma cascade 清理关联索引、会话、消息和批注。
   */
  async deleteDocument(id: string): Promise<DeleteDocumentResponse> {
    const document = await this.prisma.document.findUnique({ where: { id } });
    if (!document) {
      throw new NotFoundException(`Document ${id} was not found`);
    }

    await this.prisma.document.delete({ where: { id } });
    await this.storage.deleteObject(document.storageKey);

    return { id, deleted: true };
  }

  /**
   * 读取文档索引状态。
   * 前端可轮询它来判断全文问答是否可用。
   */
  async getDocumentStatus(id: string): Promise<DocumentStatusResponse> {
    const document = await this.getFreshDocument(id);
    return {
      id: document.id,
      status: document.status,
      pageCount: document.pageCount,
      indexingError: document.indexingError,
      indexedAt: document.indexedAt,
      updatedAt: document.updatedAt
    };
  }

  /**
   * 读取指定页的纯文本。
   * 如果页文本不存在，说明索引尚未完成或页码无效。
   */
  async getPageText(documentId: string, page: number): Promise<DocumentPageText> {
    const pageText = await this.prisma.documentPage.findUnique({
      where: {
        documentId_pageNumber: {
          documentId,
          pageNumber: page
        }
      }
    });

    if (!pageText) {
      throw new NotFoundException(`Page ${page} was not found for document ${documentId}`);
    }

    return {
      documentId,
      page,
      text: pageText.text
    };
  }

  private async getFreshDocument(id: string): Promise<Document> {
    const document = await this.prisma.document.findUnique({ where: { id } });
    if (!document) {
      throw new NotFoundException(`Document ${id} was not found`);
    }

    if (document.status === "indexing" && isStaleIndexingDocument(document.updatedAt)) {
      const failed = await this.prisma.$transaction(async (tx) => {
        await tx.documentPage.deleteMany({ where: { documentId: id } });
        await tx.documentChunk.deleteMany({ where: { documentId: id } });
        return tx.document.update({
          where: { id },
          data: {
            status: "failed",
            indexingError: staleIndexingError,
            indexedAt: null
          }
        });
      });
      return toDocumentDto(failed);
    }

    return toDocumentDto(document);
  }

  private async enqueueDocumentForIndexing(input: {
    documentId: string;
    storageKey: string;
  }): Promise<void> {
    try {
      await this.indexingQueue.enqueue(input);
    } catch (error) {
      await this.prisma.document.update({
        where: { id: input.documentId },
        data: {
          status: "failed",
          indexingError: "索引任务入队失败，请确认 Redis 正在运行。",
          indexedAt: null
        }
      });
      throw new InternalServerErrorException(
        error instanceof Error ? error.message : "Document indexing queue unavailable"
      );
    }
  }
}

/**
 * 把 Prisma 文档实体转换成 shared DTO。
 * Prisma 返回 Date 对象，API 合同要求 ISO 字符串。
 */
function toDocumentDto(document: {
  id: string;
  title: string;
  fileName: string;
  status: Document["status"];
  pageCount: number | null;
  indexingError: string | null;
  indexedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): Document {
  return {
    id: document.id,
    title: document.title,
    fileName: document.fileName,
    status: document.status,
    pageCount: document.pageCount ?? undefined,
    indexingError: document.indexingError ?? undefined,
    indexedAt: document.indexedAt?.toISOString(),
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString()
  };
}

function isStaleIndexingDocument(updatedAt: Date): boolean {
  return Date.now() - updatedAt.getTime() > getDocumentIndexingStaleAfterMs();
}
