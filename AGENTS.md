# Repository Guidelines

## Project Structure & Module Organization

ReadMind is a pnpm workspace for a desktop-first AI paper reading assistant. Application code lives in `apps/`: `apps/desktop` is the Tauri 2 + React + Vite client, and `apps/api` is the NestJS backend. Shared libraries live in `packages/`: `shared` for Zod schemas and types, `db` for Prisma, `rag-core` for retrieval contracts, and `agent-core` for agent/tool interfaces. Local infrastructure is in `infra/docker-compose.yml`. Static assets belong in `apps/desktop/public`; React UI belongs in `apps/desktop/src/ui`.

## Build, Test, and Development Commands

Use Corepack so the repo uses the pinned pnpm version:

- `corepack pnpm install` installs workspace dependencies.
- `corepack pnpm dev:api` runs the API with `tsx watch`.
- `corepack pnpm dev:desktop` starts the Vite desktop shell at `http://localhost:5173`.
- `corepack pnpm dev` runs all package dev scripts in parallel.
- `corepack pnpm build` builds all workspaces.
- `corepack pnpm typecheck` runs TypeScript checks across the monorepo.
- `corepack pnpm lint` currently aliases TypeScript no-emit checks.
- `docker compose -f infra/docker-compose.yml up` starts PostgreSQL, pgvector, and Redis.
- `corepack pnpm db:generate` generates the Prisma client.
- `corepack pnpm db:push` pushes the Prisma schema using `.env`.

## Coding Style & Naming Conventions

The codebase uses strict TypeScript, ES modules, and workspace imports such as `@readmind/shared`. Prefer named exports for shared packages. Follow existing patterns: Nest modules, controllers, and services use `feature.module.ts`, `feature.controller.ts`, and `feature.service.ts`; React components use PascalCase filenames such as `PDFViewer.tsx`; package entry points are `src/index.ts`. Keep cross-app DTOs and validation schemas in shared packages.

## Testing Guidelines

No dedicated test runner is configured yet. Before opening a PR, run `corepack pnpm typecheck` and `corepack pnpm lint`; run `corepack pnpm build` for package-boundary or production-output changes. When adding tests, place them near the code under test and use `*.spec.ts` or `*.test.ts`. Prioritize backend services, shared schemas, and PDF/annotation workflows.

## Commit & Pull Request Guidelines

Current history uses short, imperative commit subjects, for example `Initial ReadMind project`. Keep commits focused and descriptive, such as `Add annotation persistence`. PRs should include a summary, validation commands, linked issues when relevant, and screenshots or recordings for desktop UI changes. Mention schema changes and required `.env` updates.

## Security & Configuration Tips

Copy `.env.example` to `.env` for local configuration and never commit secrets. Model provider settings may be stored under `storage/settings`; keep that path ignored because it can contain API keys. Configure providers through settings instead of hard-coding credentials.
