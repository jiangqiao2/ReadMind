import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { Queue } from "bullmq";
import {
  documentIndexingQueueName,
  getRedisUrl,
  type DocumentIndexingJobData
} from "./document-indexing.constants.js";

@Injectable()
export class DocumentIndexingQueue implements OnModuleDestroy {
  private readonly queue = new Queue<DocumentIndexingJobData>(documentIndexingQueueName, {
    connection: {
      url: getRedisUrl()
    },
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: {
        age: 24 * 60 * 60,
        count: 1000
      },
      removeOnFail: {
        age: 7 * 24 * 60 * 60,
        count: 1000
      }
    }
  });

  async enqueue(input: DocumentIndexingJobData): Promise<void> {
    await this.queue.add("index-document", input, {
      jobId: input.documentId
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
  }
}
