import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service.js";
import {
  getDocumentIndexingStaleAfterMs,
  staleIndexingError
} from "./document-indexing.constants.js";

@Injectable()
export class DocumentIndexingStaleService implements OnModuleInit {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    await this.failStaleIndexingDocuments();
  }

  async failStaleIndexingDocuments(): Promise<number> {
    const staleBefore = new Date(Date.now() - getDocumentIndexingStaleAfterMs());
    const staleDocuments = await this.prisma.document.findMany({
      where: {
        status: "indexing",
        updatedAt: { lt: staleBefore }
      },
      select: { id: true }
    });

    for (const document of staleDocuments) {
      await this.prisma.$transaction([
        this.prisma.documentPage.deleteMany({ where: { documentId: document.id } }),
        this.prisma.documentChunk.deleteMany({ where: { documentId: document.id } }),
        this.prisma.document.update({
          where: { id: document.id },
          data: {
            status: "failed",
            indexingError: staleIndexingError,
            indexedAt: null
          }
        })
      ]);
    }

    return staleDocuments.length;
  }
}
