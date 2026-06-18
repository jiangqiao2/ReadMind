import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { DocumentIndexerService } from "./document-indexer.service.js";
import { DocumentIndexingQueue } from "./document-indexing.queue.js";
import { DocumentIndexingStaleService } from "./document-indexing-stale.service.js";
import { DocumentsController } from "./documents.controller.js";
import { DocumentsService } from "./documents.service.js";

/**
 * 文档模块。
 * 负责 PDF 上传入口、文档记录和索引状态查询，后续会接对象存储和 worker。
 */
@Module({
  imports: [DatabaseModule, StorageModule],
  controllers: [DocumentsController],
  providers: [
    DocumentsService,
    DocumentIndexingQueue,
    DocumentIndexerService,
    DocumentIndexingStaleService
  ],
  exports: [DocumentsService, DocumentIndexerService]
})
export class DocumentsModule {}
