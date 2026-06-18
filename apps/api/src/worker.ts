import "reflect-metadata";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { NestFactory } from "@nestjs/core";
import { Worker } from "bullmq";
import {
  documentIndexingQueueName,
  getRedisUrl,
  type DocumentIndexingJobData
} from "./modules/documents/document-indexing.constants.js";
import { DocumentIndexerService } from "./modules/documents/document-indexer.service.js";

config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });
config();

async function bootstrap() {
  const { AppModule } = await import("./modules/app.module.js");
  const app = await NestFactory.createApplicationContext(AppModule);
  const indexer = app.get(DocumentIndexerService);

  const worker = new Worker<DocumentIndexingJobData>(
    documentIndexingQueueName,
    async (job) => {
      await indexer.indexDocument(job.data);
    },
    {
      connection: {
        url: getRedisUrl()
      },
      concurrency: Number(process.env.DOCUMENT_INDEXING_CONCURRENCY ?? 1)
    }
  );

  worker.on("completed", (job) => {
    console.log(`Document indexing completed: ${job.data.documentId}`);
  });
  worker.on("failed", (job, error) => {
    console.error(
      `Document indexing failed: ${job?.data.documentId ?? "unknown"} ${error.message}`
    );
  });

  async function shutdown() {
    await worker.close();
    await app.close();
    process.exit(0);
  }

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  console.log(`ReadMind document indexing worker listening on ${documentIndexingQueueName}`);
}

void bootstrap();
