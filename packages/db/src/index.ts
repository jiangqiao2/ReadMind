/**
 * 数据库包统一出口。
 * API、worker 和后续工具包从这里拿 PrismaClient，避免直接绑定生成路径。
 */
export { PrismaClient } from "@prisma/client";
/**
 * Prisma 模型类型导出。
 * 这些类型来自 schema.prisma，是后端持久化实体的 TypeScript 表达。
 */
export type {
  Annotation,
  AgentRun,
  ChatMessage,
  ChatSession,
  Citation,
  Document,
  DocumentChunk,
  DocumentPage,
  User
} from "@prisma/client";
