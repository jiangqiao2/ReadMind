import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type {
  ChatMessage,
  ChatSession,
  Citation,
  CreateChatSessionRequest,
  GeneratePaperCardRequest,
  GeneratePaperCardResponse,
  SelectionActionRequest,
  SelectionActionResponse,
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
   * 写入用户消息并调用 Agent 生成助手回答。
   * 成功后同时持久化 assistant message 和 citations，前端可直接追加返回结果。
   */
  async sendMessage(
    sessionId: string,
    input: SendChatMessageRequest
  ): Promise<SendChatMessageResponse> {
    const session = await this.ensureSession(sessionId);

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
      selection: input.selection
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
   * 执行 PDF 选区快捷动作并保存为助手消息。
   * 没有 sessionId 时自动创建会话，降低第一次选中文本的交互成本。
   */
  async runSelectionAction(input: SelectionActionRequest): Promise<SelectionActionResponse> {
    const session = input.sessionId
      ? await this.ensureSession(input.sessionId)
      : await this.prisma.chatSession.create({
          data: {
            documentId: input.documentId,
            title: "Selection reading"
          }
        });

    const agentAnswer = await this.agentsService.answerSelectionAction(
      input.documentId,
      input.action,
      input.selection
    );

    const responseMessage = await this.createAssistantMessage(
      session.id,
      agentAnswer.answer,
      agentAnswer.citations
    );

    return {
      session: toSessionDto(session),
      responseMessage
    };
  }

  /**
   * 生成论文卡片并保存为助手消息。
   * 该入口服务于“学生快速建立论文认知”的 M4 里程碑。
   */
  async generatePaperCard(input: GeneratePaperCardRequest): Promise<GeneratePaperCardResponse> {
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
