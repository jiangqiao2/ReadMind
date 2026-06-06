import { Module } from "@nestjs/common";
import { AgentsModule } from "./agents/agents.module.js";
import { AnnotationsModule } from "./annotations/annotations.module.js";
import { ChatModule } from "./chat/chat.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { DocumentsModule } from "./documents/documents.module.js";
import { HealthModule } from "./health/health.module.js";
import { RetrievalModule } from "./retrieval/retrieval.module.js";
import { SettingsModule } from "./settings/settings.module.js";

/**
 * ReadMind 后端根模块。
 * 只负责组合功能模块，不在这里放业务逻辑，保持 NestJS 的模块边界清晰。
 */
@Module({
  imports: [
    HealthModule,
    DatabaseModule,
    DocumentsModule,
    ChatModule,
    AgentsModule,
    RetrievalModule,
    AnnotationsModule,
    SettingsModule
  ]
})
export class AppModule {}
