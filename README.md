# ReadMind

ReadMind is a desktop-first AI paper reading assistant. The monorepo contains a cross-platform desktop app, a TypeScript backend, shared DTOs, and placeholders for RAG, Agent, and database layers.

## Stack

- Desktop: Tauri 2, React, TypeScript, Vite, Tailwind
- API: NestJS, TypeScript
- Data: PostgreSQL, Prisma, pgvector
- Queue: Redis, BullMQ
- AI: OpenAI Agents SDK for TypeScript

## Layout

```text
apps/
  desktop/        Tauri + React application
  api/            NestJS API
packages/
  shared/         Zod schemas and inferred types
  db/             Prisma schema and database package placeholder
  rag-core/       Retrieval/chunk/citation interfaces
  agent-core/     Reader agent interface and tool contracts
infra/
  docker-compose.yml
```

## Getting Started

```bash
pnpm install
pnpm dev:api
pnpm dev:worker
pnpm dev:desktop
```

If `pnpm` is not on your PATH, use Corepack:

```bash
corepack pnpm install
corepack pnpm dev:api
corepack pnpm dev:worker
corepack pnpm dev:desktop
```

Run local infrastructure:

```bash
docker compose -f infra/docker-compose.yml up
```

Create a local env file:

```bash
cp .env.example .env
```

Generate Prisma client once database dependencies are installed:

```bash
corepack pnpm db:generate
```

Push the Prisma schema to the local PostgreSQL database:

```bash
corepack pnpm --filter @readmind/db prisma db push --schema prisma/schema.prisma
```

Run the app in development:

```bash
corepack pnpm dev:api
corepack pnpm dev:worker
corepack pnpm dev:desktop
```

Then open:

```text
http://localhost:5173
```

## MVP Status

The app now supports opening a real local PDF in the browser development shell, rendering it with PDF.js, selecting text, and sending selection actions to the backend. The backend stores documents, pages, chunks, chat messages, citations, and annotations through Prisma.

PDF uploads return immediately with an `indexing` status. Run the document indexing worker alongside the API so BullMQ can read PDFs from RustFS/S3, extract page text and chunks, and update documents to `ready` or `failed`.

AI model settings are configurable from the desktop left sidebar `设置` entry. The MVP includes presets for DeepSeek, 豆包/火山方舟, 通义千问/百炼, Kimi, 智谱 GLM, MiniMax, 百度千帆, 腾讯混元, 讯飞星火, and a custom OpenAI-compatible endpoint. If no API key is configured, the backend returns a local fallback answer. Saved local settings live under `storage/settings` and are ignored by git because they may contain a model API key.

See [docs/ROADMAP.md](docs/ROADMAP.md) for the staged product and engineering checklist.
