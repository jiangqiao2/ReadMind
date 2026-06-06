import { Controller, Get } from "@nestjs/common";
import type { HealthResponse } from "@readmind/shared";

/**
 * 健康检查控制器。
 * Controller 只返回服务状态，避免把业务依赖引入启动探针。
 */
@Controller("health")
export class HealthController {
  /**
   * 返回 API 服务可用状态。
   * 桌面端启动后会调用它来显示后端连接状态。
   */
  @Get()
  getHealth(): HealthResponse {
    return {
      status: "ok",
      service: "readmind-api",
      timestamp: new Date().toISOString()
    };
  }
}
