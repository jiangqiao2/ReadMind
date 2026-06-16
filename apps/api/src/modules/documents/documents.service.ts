import { mkdir, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { PDFParse } from "pdf-parse";
import { chunkDocumentText } from "@readmind/rag-core";
import type {
  CreateDocumentRequest,
  CreateDocumentResponse,
  Document,
  DocumentPageText,
  DocumentStatusResponse,
  UploadDocumentResponse,
  UploadUrlRequest,
  UploadUrlResponse
} from "@readmind/shared";
import { PrismaService } from "../database/prisma.service.js";

const storageRoot = join(process.cwd(), "storage", "documents");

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
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * 生成上传地址。
   * 当前仍保留 mock URL，方便未来切回对象存储预签名上传；真实可用路径优先走 uploadDocument。
   */
  createUploadUrl(input: UploadUrlRequest): UploadUrlResponse {
    const storageKey = `documents/mock-${crypto.randomUUID()}-${input.fileName}`;

    return {
      uploadUrl: `https://storage.readmind.local/${storageKey}`,
      storageKey,
      expiresInSeconds: 900
    };
  }

  /**
   * 创建云端文档记录。
   * 该接口服务于未来对象存储流程；当前会写入数据库并保持 indexing 状态。
   */
  createDocument(input: CreateDocumentRequest): Promise<CreateDocumentResponse> {
    return this.prisma.document
      .create({
        data: {
          title: input.title,
          fileName: input.fileName,
          storageKey: input.storageKey,
          status: "indexing",
          pageCount: 0
        }
      })
      .then((document) => ({ document: toDocumentDto(document) }));
  }

  /**
   * 上传 PDF、保存本地文件并同步建立文本索引。
   * MVP 先同步完成索引，保证打开论文后可以马上进入选区解释和基础全文问答。
   */
  async uploadDocument(file: Express.Multer.File): Promise<UploadDocumentResponse> {
    if (!file) {
      throw new NotFoundException("PDF file was not provided");
    }

    await mkdir(storageRoot, { recursive: true });
    const originalName = normalizeUploadFileName(file.originalname);
    const safeExtension = extname(originalName) || ".pdf";
    const storageKey = `local-${crypto.randomUUID()}${safeExtension}`;
    const storagePath = join(storageRoot, storageKey);
    await writeFile(storagePath, file.buffer);

    const created = await this.prisma.document.create({
      data: {
        title: originalName.replace(/\.pdf$/i, ""),
        fileName: originalName,
        storageKey,
        status: "indexing",
        pageCount: 0
      }
    });

    await this.indexPdf(created.id, file.buffer);
    const indexed = await this.getDocument(created.id);

    return { document: indexed };
  }

  /**
   * 按 id 读取文档摘要。
   * 找不到时抛出 NotFoundException，让 Controller 返回标准 404。
   */
  async getDocument(id: string): Promise<Document> {
    const document = await this.prisma.document.findUnique({ where: { id } });
    if (!document) {
      throw new NotFoundException(`Document ${id} was not found`);
    }
    return toDocumentDto(document);
  }

  /**
   * 读取文档索引状态。
   * 前端可轮询它来判断全文问答是否可用。
   */
  async getDocumentStatus(id: string): Promise<DocumentStatusResponse> {
    const document = await this.getDocument(id);
    return {
      id: document.id,
      status: document.status,
      pageCount: document.pageCount,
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

  /**
   * 从 PDF buffer 抽取文本并写入 page/chunk。
   * 优先使用 pdf-parse 的按页文本结果；如果没有页结果，再退回到平均切分整篇文本。
   */
  private async indexPdf(documentId: string, buffer: Buffer): Promise<void> {
    try {
      const parser = new PDFParse({ data: buffer });
      const parsed = await parser.getText().finally(() => parser.destroy());
      const pageCount = parsed.total || parsed.pages.length || 1;
      const pages = parsed.pages.length
        ? parsed.pages.map((page) => ({
            page: page.num,
            text: normalizePdfText(page.text) || "No extractable text was found on this page."
          }))
        : splitTextIntoPages(parsed.text, pageCount).map((text, index) => ({
            page: index + 1,
            text
          }));
      const chunks = chunkDocumentText({
        documentId,
        pages,
        maxCharacters: 1600
      });

      await this.prisma.$transaction([
        this.prisma.documentPage.deleteMany({ where: { documentId } }),
        this.prisma.documentChunk.deleteMany({ where: { documentId } }),
        ...pages.map((page) =>
          this.prisma.documentPage.create({
            data: {
              documentId,
              pageNumber: page.page,
              text: page.text
            }
          })
        ),
        ...chunks.map((chunk) =>
          this.prisma.documentChunk.create({
            data: {
              id: chunk.chunkId,
              documentId,
              pageStart: chunk.pageStart,
              pageEnd: chunk.pageEnd,
              sectionTitle: chunk.sectionTitle,
              text: chunk.text,
              tokenCount: Math.ceil(chunk.text.length / 4)
            }
          })
        ),
        this.prisma.document.update({
          where: { id: documentId },
          data: {
            status: "ready",
            pageCount
          }
        })
      ]);
    } catch (error) {
      await this.prisma.document.update({
        where: { id: documentId },
        data: { status: "failed" }
      });
      throw error;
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
  createdAt: Date;
  updatedAt: Date;
}): Document {
  return {
    id: document.id,
    title: document.title,
    fileName: document.fileName,
    status: document.status,
    pageCount: document.pageCount ?? undefined,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString()
  };
}

/**
 * 将整篇文本按页数粗略拆分。
 * 这是索引 MVP 的折中方案，能保证每页都有文本上下文，后续会替换为精确分页抽取。
 */
function splitTextIntoPages(text: string, pageCount: number): string[] {
  const normalized = normalizePdfText(text) || "No extractable text was found in this PDF.";
  const pageSize = Math.max(1, Math.ceil(normalized.length / pageCount));

  return Array.from({ length: pageCount }, (_, index) =>
    normalized.slice(index * pageSize, (index + 1) * pageSize).trim()
  );
}

/**
 * 清理 PDF 抽取文本中的数据库非法字符。
 * 某些 PDF 字体或编码会产生 NUL 字符，PostgreSQL text 字段不接受 0x00，必须在入库前剔除。
 */
function normalizePdfText(text: string): string {
  return text.replace(/\u0000/g, "").trim();
}
