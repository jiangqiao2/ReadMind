import { Module } from "@nestjs/common";
import { AgentsModule } from "../agents/agents.module.js";
import { DatabaseModule } from "../database/database.module.js";
import { ChatController } from "./chat.controller.js";
import { ChatService } from "./chat.service.js";

/**
 * 聊天模块。
 * 负责阅读会话和消息流转，通过 AgentsModule 调用论文问答能力。
 */
@Module({
  imports: [AgentsModule, DatabaseModule],
  controllers: [ChatController],
  providers: [ChatService]
})
export class ChatModule {}
