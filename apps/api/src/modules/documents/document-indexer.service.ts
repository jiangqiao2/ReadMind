import { Inject, Injectable } from "@nestjs/common";
import { PDFParse } from "pdf-parse";
import { chunkDocumentText } from "@readmind/rag-core";
import { PrismaService } from "../database/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import type { DocumentIndexingJobData } from "./document-indexing.constants.js";

@Injectable()
export class DocumentIndexerService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StorageService) private readonly storage: StorageService
  ) {}

  async indexDocument(input: DocumentIndexingJobData): Promise<void> {
    const document = await this.prisma.document.findUnique({
      where: { id: input.documentId },
      select: { id: true, status: true, storageKey: true }
    });

    if (!document || document.status !== "indexing") {
      return;
    }

    try {
      const buffer = await this.storage.getObjectBuffer(document.storageKey);
      await this.indexPdf(document.id, buffer);
    } catch (error) {
      await this.markFailed(input.documentId, error);
      throw error;
    }
  }

  private async indexPdf(documentId: string, buffer: Buffer): Promise<void> {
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
          pageCount,
          indexingError: null,
          indexedAt: new Date()
        }
      })
    ]);
  }

  private async markFailed(documentId: string, error: unknown): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.documentPage.deleteMany({ where: { documentId } }),
      this.prisma.documentChunk.deleteMany({ where: { documentId } }),
      this.prisma.document.update({
        where: { id: documentId },
        data: {
          status: "failed",
          indexingError: toPublicIndexingError(error),
          indexedAt: null
        }
      })
    ]);
  }
}

function splitTextIntoPages(text: string, pageCount: number): string[] {
  const normalized = normalizePdfText(text) || "No extractable text was found in this PDF.";
  const pageSize = Math.max(1, Math.ceil(normalized.length / pageCount));

  return Array.from({ length: pageCount }, (_, index) =>
    normalized.slice(index * pageSize, (index + 1) * pageSize).trim()
  );
}

function normalizePdfText(text: string): string {
  return text.replace(/\u0000/g, "").trim();
}

function toPublicIndexingError(error: unknown): string {
  const message = error instanceof Error ? error.message : "PDF 索引失败";
  return message.replace(/\s+/g, " ").slice(0, 240) || "PDF 索引失败";
}
