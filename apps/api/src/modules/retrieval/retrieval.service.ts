import { Injectable } from "@nestjs/common";
import { searchChunks, type RetrievedChunk, type SearchChunksInput } from "@readmind/rag-core";

/**
 * RAG 检索服务。
 * 当前转发到 rag-core 的 mock 检索，后续替换为 pgvector 或混合检索时保持方法签名稳定。
 */
@Injectable()
export class RetrievalService {
  /**
   * 在指定文档内检索相关 chunk。
   * documentId 是强制作用域，防止单篇论文问答串到其他文档。
   */
  searchChunks(input: SearchChunksInput): RetrievedChunk[] {
    return searchChunks(input);
  }
}
