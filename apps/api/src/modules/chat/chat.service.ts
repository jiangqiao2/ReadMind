import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type {
  ChatMessage,
  ChatSession,
  Citation,
  CreateChatSessionRequest,
  DocumentSessionResponse,
  GeneratePaperCardRequest,
  GeneratePaperCardResponse,
  SelectionContext,
  SendChatMessageRequest,
  SendChatMessageResponse
} from "@readmind/shared";
import { PrismaService } from "../database/prisma.service.js";
import { AgentsService } from "../agents/agents.service.js";

/**
 * 聊天业务服务。
 * 会话、消息和引用全部落库，保证重启后仍能恢复阅读问答历史。
 */
@Injectable()
export class ChatService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AgentsService) private readonly agentsService: AgentsService
  ) {}

  /**
   * 创建新的阅读会话。
   * 会话绑定一个文档，后续所有消息和选区动作都在这个 session 下追加。
   */
  async createSession(input: CreateChatSessionRequest): Promise<ChatSession> {
    const session = await this.prisma.chatSession.create({
      data: {
        documentId: input.documentId,
        title: input.title ?? "New reading session"
      }
    });

    return toSessionDto(session);
  }

  /**
   * 读取文档最近会话及消息。
   * 没有历史会话时返回空状态，让前端在首次提问时再创建 session。
   */
  async getDocumentSession(documentId: string): Promise<DocumentSessionResponse> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: { id: true }
    });

    if (!document) {
      throw new NotFoundException(`Document ${documentId} was not found`);
    }

    const session = await this.prisma.chatSession.findFirst({
      where: { documentId },
      orderBy: { updatedAt: "desc" }
    });

    if (!session) {
      return { session: null, messages: [] };
    }

    const messages = await this.prisma.chatMessage.findMany({
      where: { sessionId: session.id },
      orderBy: { createdAt: "asc" },
      include: { citations: true }
    });

    return {
      session: toSessionDto(session),
      messages: messages.map(toMessageDto)
    };
  }

  /**
   * 写入用户消息并调用 Agent 生成助手回答。
   * 成功后同时持久化 assistant message 和 citations，前端可直接追加返回结果。
   */
  async sendMessage(
    sessionId: string,
    input: SendChatMessageRequest
  ): Promise<SendChatMessageResponse> {
    const session = await this.ensureSession(sessionId);
    await this.ensureDocumentReady(input.documentId);

    const userMessage = await this.prisma.chatMessage.create({
      data: {
        sessionId,
        role: "user",
        content: input.message
      },
      include: { citations: true }
    });

    const agentAnswer = await this.agentsService.answerQuestion({
      documentId: input.documentId,
      sessionId: session.id,
      message: input.message,
      selections: normalizeMessageSelections(input)
    });

    const assistantMessage = await this.createAssistantMessage(
      sessionId,
      agentAnswer.answer,
      agentAnswer.citations
    );

    return {
      userMessage: toMessageDto(userMessage),
      assistantMessage
    };
  }

  /**
   * 生成论文卡片并保存为助手消息。
   * 该入口服务于“学生快速建立论文认知”的 M4 里程碑。
   */
  async generatePaperCard(input: GeneratePaperCardRequest): Promise<GeneratePaperCardResponse> {
    await this.ensureDocumentReady(input.documentId);

    const session = await this.prisma.chatSession.create({
      data: {
        documentId: input.documentId,
        title: "Paper card"
      }
    });
    const card = await this.agentsService.generatePaperCard(input.documentId);
    const message = await this.createAssistantMessage(
      session.id,
      formatPaperCardMessage(card),
      [
        ...card.researchQuestion.citations,
        ...card.contributions.citations,
        ...card.method.citations
      ].slice(0, 5)
    );

    return {
      card,
      message
    };
  }

  /**
   * 读取会话全部消息。
   * 当前不分页，后续消息量变大后再改为 cursor pagination。
   */
  async getMessages(sessionId: string): Promise<ChatMessage[]> {
    await this.ensureSession(sessionId);
    const messages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: "asc" },
      include: { citations: true }
    });

    return messages.map(toMessageDto);
  }

  /**
   * 确保会话存在。
   * 统一 404 行为，避免每个入口重复查询和错误处理。
   */
  private async ensureSession(sessionId: string) {
    const session = await this.prisma.chatSession.findUnique({ where: { id: sessionId } });
    if (!session) {
      throw new NotFoundException(`Chat session ${sessionId} was not found`);
    }
    return session;
  }

  private async ensureDocumentReady(documentId: string): Promise<void> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: { status: true, indexingError: true }
    });

    if (!document) {
      throw new NotFoundException(`Document ${documentId} was not found`);
    }

    if (document.status !== "ready") {
      throw new ConflictException(
        document.status === "failed"
          ? document.indexingError ?? "Document indexing failed"
          : "Document indexing is still in progress"
      );
    }
  }

  /**
   * 创建助手消息及其引用。
   * citations 使用嵌套 create，保证消息和引用在同一次数据库写入中完成。
   */
  private async createAssistantMessage(
    sessionId: string,
    content: string,
    citations: Citation[]
  ): Promise<ChatMessage> {
    const message = await this.prisma.chatMessage.create({
      data: {
        sessionId,
        role: "assistant",
        content,
        citations: {
          create: citations.map((citation) => ({
            documentId: citation.documentId,
            page: citation.page,
            chunkId: citation.chunkId,
            sectionTitle: citation.sectionTitle,
            quote: citation.quote
          }))
        }
      },
      include: { citations: true }
    });

    return toMessageDto(message);
  }
}

function normalizeMessageSelections(input: SendChatMessageRequest): SelectionContext[] | undefined {
  if (input.selections && input.selections.length > 0) {
    return input.selections;
  }
  return input.selection ? [input.selection] : undefined;
}

/**
 * 把结构化论文卡片压缩成聊天消息文本。
 * 右侧消息流先显示高层摘要，完整结构由前端 PaperCard 面板展示。
 */
function formatPaperCardMessage(card: {
  title: string;
  researchQuestion: { content: string };
  contributions: { content: string };
  method: { content: string };
  limitations: { content: string };
}): string {
  return [
    `论文卡片：${card.title}`,
    `研究问题：${card.researchQuestion.content}`,
    `核心贡献：${card.contributions.content}`,
    `方法：${card.method.content}`,
    `局限：${card.limitations.content}`
  ].join("\n\n");
}

/**
 * 把 Prisma 会话实体转换为 shared DTO。
 * Prisma Date 统一转成 ISO 字符串，满足前端 DTO 约定。
 */
function toSessionDto(session: {
  id: string;
  documentId: string;
  title: string;
  createdAt: Date;
}): ChatSession {
  return {
    id: session.id,
    documentId: session.documentId,
    title: session.title,
    createdAt: session.createdAt.toISOString()
  };
}

/**
 * 把 Prisma 消息实体转换为 shared DTO。
 * citations 默认按数据库返回顺序透传，前端只依赖页码和 quote 展示。
 */
function toMessageDto(message: {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "system";
  content: string;
  citations: Array<{
    documentId: string;
    page: number;
    chunkId: string | null;
    sectionTitle: string | null;
    quote: string | null;
  }>;
  createdAt: Date;
}): ChatMessage {
  return {
    id: message.id,
    sessionId: message.sessionId,
    role: message.role,
    content: message.content,
    citations: message.citations.map((citation) => ({
      documentId: citation.documentId,
      page: citation.page,
      chunkId: citation.chunkId ?? undefined,
      sectionTitle: citation.sectionTitle ?? undefined,
      quote: citation.quote ?? undefined
    })),
    createdAt: message.createdAt.toISOString()
  };
}
