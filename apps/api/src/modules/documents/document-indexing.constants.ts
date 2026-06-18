export const documentIndexingQueueName = "document-indexing";
export const staleIndexingError = "索引任务超时或 worker 未运行";

export interface DocumentIndexingJobData {
  documentId: string;
  storageKey: string;
}

export function getRedisUrl(): string {
  return process.env.REDIS_URL ?? "redis://localhost:6379";
}

export function getDocumentIndexingStaleAfterMs(): number {
  const value = Number(process.env.DOCUMENT_INDEXING_STALE_AFTER_MS);
  return Number.isFinite(value) && value > 0 ? value : 15 * 60 * 1000;
}
