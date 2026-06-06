import "reflect-metadata";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });
config();

import { NestFactory } from "@nestjs/core";

const port = Number(process.env.PORT ?? 4000);

/**
 * 启动 NestJS API 服务。
 * 这里配置桌面端开发地址的 CORS，并把所有业务模块交给 AppModule 组装。
 */
async function bootstrap() {
  const { AppModule } = await import("./modules/app.module.js");
  const app = await NestFactory.create(AppModule);
  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(",") ?? ["http://localhost:5173"],
    credentials: true
  });

  await app.listen(port);
  console.log(`ReadMind API listening on http://localhost:${port}`);
}

void bootstrap();
