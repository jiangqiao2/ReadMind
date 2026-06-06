import { Module } from "@nestjs/common";
import { RetrievalService } from "./retrieval.service.js";

/**
 * 检索模块。
 * 封装 RAG 检索入口，避免 Controller 或 Agent 直接依赖底层向量库实现。
 */
@Module({
  providers: [RetrievalService],
  exports: [RetrievalService]
})
export class RetrievalModule {}
