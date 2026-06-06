import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@readmind/db";

/**
 * Prisma 数据库服务。
 * Prisma 会在第一次查询时懒连接数据库，让 /health 不被本地数据库启动状态阻塞。
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  /** 关闭数据库连接，避免开发热重载后连接泄露。 */
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
