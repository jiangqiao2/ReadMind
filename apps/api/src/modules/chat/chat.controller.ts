import { Body, Controller, Get, Inject, Param, Post } from "@nestjs/common";
import {
  CreateChatSessionRequestSchema,
  GeneratePaperCardRequestSchema,
  SelectionActionRequestSchema,
  SendChatMessageRequestSchema,
  type ChatMessage,
  type ChatSession,
  type CreateChatSessionRequest,
  type GeneratePaperCardRequest,
  type GeneratePaperCardResponse,
  type SelectionActionRequest,
  type SelectionActionResponse,
  type SendChatMessageRequest,
  type SendChatMessageResponse
} from "@readmind/shared";
import { ChatService } from "./chat.service.js";

/**
 * 聊天 HTTP 控制器。
 * Controller 只处理会话和消息接口的 schema 校验，问答编排交给 ChatService/AgentsService。
 */
@Controller("chat")
export class ChatController {
  constructor(@Inject(ChatService) private readonly chatService: ChatService) {}

  /**
   * 创建阅读对话会话。
   * 一个会话绑定一篇文档，后续消息都会在该 session 下累积。
   */
  @Post("sessions")
  createSession(@Body() body: CreateChatSessionRequest): Promise<ChatSession> {
    return this.chatService.createSession(CreateChatSessionRequestSchema.parse(body));
  }

  /**
   * 执行 PDF 选区快捷 AI 动作。
   * 如果请求没有 sessionId，service 会为当前文档自动创建一个阅读会话。
   */
  @Post("selection-action")
  runSelectionAction(@Body() body: SelectionActionRequest): Promise<SelectionActionResponse> {
    return this.chatService.runSelectionAction(SelectionActionRequestSchema.parse(body));
  }

  /**
   * 为当前文档生成论文卡片。
   * Controller 只校验 documentId，结构化总结和消息落库交给 ChatService。
   */
  @Post("paper-card")
  generatePaperCard(@Body() body: GeneratePaperCardRequest): Promise<GeneratePaperCardResponse> {
    return this.chatService.generatePaperCard(GeneratePaperCardRequestSchema.parse(body));
  }

  /**
   * 发送用户消息并获取 AI 回答。
   * 请求体通过 shared schema 校验，返回用户消息和助手消息，便于前端一次性追加。
   */
  @Post("sessions/:sessionId/messages")
  sendMessage(
    @Param("sessionId") sessionId: string,
    @Body() body: SendChatMessageRequest
  ): Promise<SendChatMessageResponse> {
    return this.chatService.sendMessage(sessionId, SendChatMessageRequestSchema.parse(body));
  }

  /**
   * 读取会话消息列表。
   * MVP 从内存缓存读取，后续会替换为数据库分页查询。
   */
  @Get("sessions/:sessionId/messages")
  getMessages(@Param("sessionId") sessionId: string): Promise<ChatMessage[]> {
    return this.chatService.getMessages(sessionId);
  }
}
