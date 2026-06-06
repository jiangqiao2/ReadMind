import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module.js";
import { AnnotationsController } from "./annotations.controller.js";
import { AnnotationsService } from "./annotations.service.js";

/**
 * 批注模块。
 * 管理用户在 PDF 页上的高亮、笔记和后续与 AI 回答的联动。
 */
@Module({
  imports: [DatabaseModule],
  controllers: [AnnotationsController],
  providers: [AnnotationsService]
})
export class AnnotationsModule {}
