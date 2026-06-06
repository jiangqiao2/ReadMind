import { Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service.js";

/**
 * 数据库模块。
 * 统一提供 PrismaService，避免各业务模块自行创建数据库连接。
 */
@Module({
  providers: [PrismaService],
  exports: [PrismaService]
})
export class DatabaseModule {}
