import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module.js";
import { SettingsModule } from "../settings/settings.module.js";
import { AgentsService } from "./agents.service.js";
import { LlmProviderService } from "./llm-provider.service.js";

/**
 * Agent 模块。
 * 对 API 层暴露受控的论文问答能力，隐藏 agent-core 的具体实现和工具编排。
 */
@Module({
  imports: [DatabaseModule, SettingsModule],
  providers: [AgentsService, LlmProviderService],
  exports: [AgentsService]
})
export class AgentsModule {}
