import { Inject, Injectable } from "@nestjs/common";
import { answerQuestion, type AgentAnswer, type AnswerQuestionInput } from "@readmind/agent-core";
import { buildCitationContext } from "@readmind/rag-core";
import type { PaperCard, SelectionAction, SelectionContext } from "@readmind/shared";
import { PrismaService } from "../database/prisma.service.js";
import { LlmProviderService } from "./llm-provider.service.js";

/**
 * Agent 应用服务。
 * 当前只是代理到 agent-core 的 mock ReaderAgent，后续会在这里注入 trace、限流和真实工具实现。
 */
@Injectable()
export class AgentsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(LlmProviderService) private readonly llmProvider: LlmProviderService
  ) {}

  /**
   * 调用 ReaderAgent 回答论文问题。
   * 选区问题走 provider 结合用户问题和选中文本回答；文档问题先用数据库 chunk 做轻量检索。
   */
  async answerQuestion(input: AnswerQuestionInput): Promise<AgentAnswer> {
    if (input.selection) {
      const answer = await this.llmProvider.generateSelectionQuestionAnswer(
        input.message,
        input.selection
      );
      return {
        answer,
        citations: [
          {
            documentId: input.documentId,
            page: input.selection.page,
            quote: input.selection.text
          }
        ]
      };
    }

    const chunks = await this.searchDocumentChunks(input.documentId, input.message);
    if (chunks.length === 0) {
      return answerQuestion(input);
    }

    const citations = buildCitationContext(chunks);
    const answer = await this.llmProvider.generateDocumentAnswer(input.message, citations);

    return { answer, citations };
  }

  /**
   * 执行选区快捷动作。
   * action 决定模型指令，citation 固定指向用户选中的页码和原文。
   */
  async answerSelectionAction(
    documentId: string,
    action: SelectionAction,
    selection: SelectionContext
  ): Promise<AgentAnswer> {
    const answer = await this.llmProvider.generateSelectionAnswer(action, selection);
    return {
      answer,
      citations: [
        {
          documentId,
          page: selection.page,
          quote: selection.text
        }
      ]
    };
  }

  /**
   * 生成论文卡片。
   * 先取文档前若干 chunk 作为结构化总结上下文，再由 LLM provider 生成卡片内容。
   */
  async generatePaperCard(documentId: string): Promise<PaperCard> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        chunks: {
          take: 12,
          orderBy: { createdAt: "asc" }
        }
      }
    });

    if (!document) {
      throw new Error(`Document ${documentId} was not found`);
    }

    const citations = buildCitationContext(
      document.chunks.map((chunk) => ({
        chunkId: chunk.id,
        documentId: chunk.documentId,
        pageStart: chunk.pageStart,
        pageEnd: chunk.pageEnd,
        sectionTitle: chunk.sectionTitle ?? undefined,
        text: chunk.text,
        score: 1
      }))
    );

    return this.llmProvider.generatePaperCard(documentId, document.title, citations);
  }

  /**
   * 在数据库中执行轻量关键词检索。
   * MVP 不做 embedding，先用包含匹配和前几个 chunk 保证全文问答能返回带引用的上下文。
   */
  private async searchDocumentChunks(documentId: string, query: string) {
    const chunks = await this.prisma.documentChunk.findMany({
      where: { documentId },
      take: 12,
      orderBy: { createdAt: "asc" }
    });
    const queryTerms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((term) => term.length > 2);

    return chunks
      .map((chunk) => {
        const text = chunk.text.toLowerCase();
        const score = queryTerms.reduce(
          (total, term) => total + (text.includes(term) ? 1 : 0),
          0
        );
        return {
          chunkId: chunk.id,
          documentId: chunk.documentId,
          pageStart: chunk.pageStart,
          pageEnd: chunk.pageEnd,
          sectionTitle: chunk.sectionTitle ?? undefined,
          text: chunk.text,
          score: score || 0.1
        };
      })
      .sort((left, right) => right.score - left.score)
      .slice(0, 5);
  }
}
