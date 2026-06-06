import { Body, Controller, Get, Inject, Post } from "@nestjs/common";
import {
  SaveLlmSettingsRequestSchema,
  TestLlmSettingsRequestSchema
} from "@readmind/shared";
import type {
  LlmProviderPreset,
  LlmSettings,
  SaveLlmSettingsRequest,
  SaveLlmSettingsResponse,
  TestLlmSettingsRequest,
  TestLlmSettingsResponse
} from "@readmind/shared";
import { SettingsService } from "./settings.service.js";

/**
 * 用户设置 Controller。
 * 只负责 HTTP 入参校验和 DTO 返回，模型配置读取、保存和测试逻辑由 SettingsService 承载。
 */
@Controller("settings")
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settingsService: SettingsService) {}

  /**
   * 获取可选模型供应商预设。
   * 前端设置页用这些预设展示 DeepSeek、豆包、通义、Kimi 等国产模型选项。
   */
  @Get("llm/providers")
  getLlmProviderPresets(): LlmProviderPreset[] {
    return this.settingsService.getProviderPresets();
  }

  /**
   * 获取当前 AI 模型配置。
   * 返回结果会隐藏 API Key 明文，只暴露 hasApiKey 供 UI 判断是否已配置。
   */
  @Get("llm")
  getLlmSettings(): Promise<LlmSettings> {
    return this.settingsService.getLlmSettings();
  }

  /**
   * 保存当前 AI 模型配置。
   * 请求体通过 shared schema 校验，避免前端提交无效 provider、URL 或模型名。
   */
  @Post("llm")
  async saveLlmSettings(
    @Body() body: SaveLlmSettingsRequest
  ): Promise<SaveLlmSettingsResponse> {
    const parsed = SaveLlmSettingsRequestSchema.parse(body);
    const settings = await this.settingsService.saveLlmSettings(parsed);
    return { settings };
  }

  /**
   * 测试 AI 模型连接。
   * 可以测试已保存配置，也可以测试前端尚未保存的临时表单值。
   */
  @Post("llm/test")
  testLlmSettings(
    @Body() body?: TestLlmSettingsRequest
  ): Promise<TestLlmSettingsResponse> {
    const parsed = TestLlmSettingsRequestSchema.parse(body);
    return this.settingsService.testLlmSettings(parsed);
  }
}
