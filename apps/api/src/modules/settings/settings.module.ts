import { Module } from "@nestjs/common";
import { SettingsController } from "./settings.controller.js";
import { SettingsService } from "./settings.service.js";

/**
 * 用户设置模块。
 * 当前聚焦 AI 模型配置，后续可以继续承载主题、快捷键和本地存储位置等桌面端设置。
 */
@Module({
  controllers: [SettingsController],
  providers: [SettingsService],
  exports: [SettingsService]
})
export class SettingsModule {}
