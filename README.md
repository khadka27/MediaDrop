# MediaDrop

All-in-one social media video downloader built with Next.js App Router, NestJS, PostgreSQL, Prisma, Redis, and BullMQ.

## Folder Structure

```text
media-drop/
├── fe/                     # Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui
├── be/                     # NestJS, TypeScript, PostgreSQL, Prisma, Redis, BullMQ
├── docker-compose.yml      # Local PostgreSQL 16 & Redis 7 services
├── .env.example            # Root environment variables template
└── package.json            # Root pnpm convenience scripts
```

## Prerequisites

- **Node.js** `>= 22`
- **pnpm** `11.x` (`corepack enable` or standalone `pnpm`)
- **Docker & Docker Compose** (or local PostgreSQL 16 and Redis 7 instances)

## Quick Start

### 1. Configure Environment Variables

Copy the example environment files for the root, frontend, and backend:

```bash
cp .env.example .env
cp fe/.env.example fe/.env.local
cp be/.env.example be/.env
```

### 2. Start PostgreSQL and Redis

```bash
pnpm docker:up
```

### 3. Install Dependencies & Generate Prisma Client

```bash
pnpm --dir fe install
pnpm --dir be install
pnpm prisma:generate
```

When starting from a clean database, apply the Prisma schema:

```bash
pnpm prisma:migrate
```

### 4. Run Both Applications

In separate terminals (or via root scripts):

```bash
# Terminal 1 — Backend API (http://localhost:3001)
pnpm dev:be

# Terminal 2 — Frontend Web App (http://localhost:3000)
pnpm dev:fe
```

## Available Scripts

From the repository root:

- `pnpm dev:fe` / `pnpm dev:be` — Start the frontend or backend in watch mode
- `pnpm build` — Build both backend and frontend
- `pnpm lint` — Run ESLint (plus backend `oxlint`) across `be/` and `fe/`
- `pnpm format` / `pnpm format:check` — Format or verify formatting with Prettier
- `pnpm typecheck` — Run strict TypeScript checks (`tsc --noEmit`)
- `pnpm test` / `pnpm test:e2e` — Run backend unit and e2e tests with Vitest
- `pnpm prisma:generate` / `pnpm prisma:migrate` — Generate Prisma Client or run migrations
- `pnpm docker:up` / `pnpm docker:down` — Start or stop PostgreSQL and Redis containers

## Health Check

- Backend root: `GET http://localhost:3001/`
- Backend health (PostgreSQL + Redis): `GET http://localhost:3001/api/health`
- Frontend UI: `http://localhost:3000`
