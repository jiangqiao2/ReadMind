import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller.js";

/**
 * 健康检查模块。
 * 给桌面端和部署探针提供轻量连通性检查，不依赖数据库或模型服务。
 */
@Module({
  controllers: [HealthController]
})
export class HealthModule {}
