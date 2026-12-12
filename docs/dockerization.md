# Ticket-It Dockerization Guide

This guide covers the containerized architecture, security posture, build/run workflows, migrations, and troubleshooting for the **Ticket-It** Event Ticket Booking System.

---

## 1. Container Architecture

```text
User Browser / E2E Client
  │  http://localhost:8080
  ▼
┌──────────────────────────────────────────────────────────┐
│  web  (nginxinc/nginx-unprivileged:1.27-alpine, UID 101) │
│  • Serves Vite SPA static bundle (/usr/share/nginx/html) │
│  • Reverse-proxies /api/*, /healthz, /readyz ───────────┼──┐
│  • Listens on 127.0.0.1:${WEB_PORT:-8080}                │  │
└──────────────────────────────────────────────────────────┘  │
                                                              ▼  http://api:4000 (internal Docker DNS)
┌──────────────────────────────────────────────────────────┐  │
│  api  (node:22-alpine + dumb-init, UID 1000)             │◄─┘
│  • Express 5 + TypeScript REST API                       │
│  • Read-only root FS + /tmp tmpfs + cap_drop: [ALL]      │
│  • Internal port 4000 only (no public host binding)      │
│  • Healthcheck: GET /readyz (DB connectivity check)      │
└───────────────────────────────┬──────────────────────────┘
                                │ postgresql://postgres:5432/${POSTGRES_DB}
                                ▼
┌──────────────────────────────────────────────────────────┐
│  postgres  (postgres:16-alpine)                          │
│  • Strictly internal on ticket_it_net (no host ports)    │
│  • Healthcheck: pg_isready                               │
│  • Volume: postgres_data:/var/lib/postgresql/data        │
└───────────────────────────────▲──────────────────────────┘
                                │
┌───────────────────────────────┴──────────────────────────┐
│  migrate  (one-shot API image)                           │
│  • Runs node apps/api/dist/db/migrate.js                 │
│  • Blocks api startup via service_completed_successfully │
└──────────────────────────────────────────────────────────┘
```

### Supporting Services Audit
- **PostgreSQL 16** is the only backing datastore required by Ticket-It.
- The booking hold countdown in the UI is client-side step state; all real seat reservation locking and zero-oversell guarantees execute inside PostgreSQL transactions via `withTransaction` and atomic conditional `UPDATE` statements. There is no Redis or message broker dependency.

---

## 2. Dockerfile & Nginx Decisions

### API (`apps/api/Dockerfile`)
- **Multi-stage 3-stage build (`builder`, `prod-deps`, `runtime`):**
  - `builder`: installs workspace dependencies, compiles TypeScript (`tsc -p tsconfig.json`), and explicitly copies SQL files from `apps/api/src/db/migrations/` into `apps/api/dist/db/migrations/` because `tsc` only emits `.js`/`.js.map` files while `DEFAULT_MIGRATIONS_DIR` resolves relative to `dist/db/`.
  - `prod-deps`: installs strictly production dependencies (`--omit=dev`), stripping TypeScript, `tsx`, `vitest`, `supertest`, and `@types/*` from the final runtime image.
  - `runtime` (`node:22-alpine`): includes `dumb-init` so `SIGTERM`/`SIGINT` triggers clean HTTP and PostgreSQL pool shutdown (`server.ts`), executes as non-root `node` (`UID 1000`), and verifies readiness via `GET http://127.0.0.1:4000/readyz`.

### Web (`apps/web/Dockerfile` & `apps/web/nginx.conf`)
- **Multi-stage 2-stage build (`builder`, `runtime`):**
  - `builder` (`node:22-slim`): resolves Linux native Tailwind/Rollup/LightningCSS optional binaries reliably across `amd64` and `arm64`, passing `VITE_API_URL=/api` at build time so the frontend always targets same-origin `/api`.
  - `runtime` (`nginxinc/nginx-unprivileged:1.27-alpine`): executes natively as non-root `nginx` (`UID 101`) on port `8080` without root privileges.
- **Same-origin Reverse Proxy:** Docker service names (`http://api:4000`) are only resolvable inside `ticket_it_net`, never by a user's browser. Nginx serves the React SPA (`try_files $uri $uri/ /index.html;`) and proxies `/api/`, `/healthz`, and `/readyz` directly to `http://api:4000`.

### Build Context Hygiene (`.dockerignore`)
Excludes `.git`, `node_modules`, `dist`, `tests`, `docs`, `prompts`, local `.env*` secrets (keeping `.env*.example`), and non-container infra directories so contexts stay small and host secrets are never baked into image layers.

### Measured Image Sizes (`arm64`)
| Image | Base Runtime | Size | Execution User |
| --- | --- | --- | --- |
| `ticket-it-web` | `nginxinc/nginx-unprivileged:1.27-alpine` | `76.6MB` | `nginx` (`UID 101`) |
| `ticket-it-api` / `ticket-it-migrate` | `node:22-alpine` + `dumb-init` | `249MB` | `node` (`UID 1000`) |
| `postgres` | `postgres:16-alpine` | `426MB` | `postgres` (default non-root) |

---

## 3. Networking & Security

- **Bridge Network (`ticket_it_net`):** Connects `postgres`, `migrate`, `seed` (optional profile), `api`, and `web`.
- **Database Isolation:** `postgres` defines zero `ports:` entries—unreachable from the host or external network.
- **API Isolation:** `api` exposes port `4000` only internally (`expose: ["4000"]`); external requests must enter through Nginx on `127.0.0.1:${WEB_PORT:-8080}`.
- **Container Hardening:**
  - Non-root execution (`node` UID 1000 on `api`/`migrate`, `nginx` UID 101 on `web`, `postgres` default non-root runtime).
  - `cap_drop: [ALL]` and `security_opt: [no-new-privileges:true]` on `migrate`, `seed`, `api`, and `web`.
  - `read_only: true` with ephemeral `/tmp` `tmpfs` on `api`, `migrate`, and `seed`.
  - No credentials committed to `Dockerfile`, `docker-compose.yml`, or `.env.docker.example`; Compose enforces required secret interpolation (`${POSTGRES_PASSWORD:?...}`, `${JWT_SECRET:?...}`).

---

## 4. Persistent Storage & Automated Backups

PostgreSQL stores all tables (`users`, `events`, `bookings`, `schema_migrations`) inside the Docker named volume `postgres_data` mounted at `/var/lib/postgresql/data`.

- Restarting containers (`docker compose --env-file .env.docker restart` or `down && up -d`) **preserves all persisted events, users, and bookings**.
- Only `docker compose down -v` intentionally deletes the volume.

### Automated Backups (`db-backup`) & Verified Restores
- **Service:** `db-backup` (`postgres:16-alpine`) runs [`scripts/db/backup.sh`](../scripts/db/backup.sh) as non-root `postgres` (`UID 70`) on startup and every `BACKUP_INTERVAL_SECONDS` (default `86400`s / 24h) into named volume `postgres_backups:/backups`.
- **Backup Format & Integrity:** Compressed custom-format dumps (`pg_dump --format=custom --compress=6 --no-owner --no-acl`), readability pre-verified via `pg_restore --list`, paired with `.sha256` checksums and atomic rename promotion. Automatically prunes beyond `BACKUP_KEEP_COUNT` (default `14`).
- **Restore Workflow ([`scripts/db/restore.sh`](../scripts/db/restore.sh)):**
  1. Verifies SHA-256 checksum (`sha256sum -c`) and validates archive headers (`pg_restore --list`) *before* modifying the database.
  2. Cleanly terminates active DB connections (`pg_terminate_backend`) and restores inside `--single-transaction`.
  3. Recommended production additions beyond single-host Docker: replicate `postgres_backups` off-host to encrypted object storage (S3/GCS with versioning + object lock) and enable WAL archiving / managed PITR snapshots.

```bash
# Trigger an on-demand backup
docker compose --env-file .env.docker exec -T db-backup su-exec 70:70 /scripts/db/backup.sh

# List available backups
docker compose --env-file .env.docker exec -T db-backup ls -lh /backups

# Verify checksum and restore a specific dump
docker compose --env-file .env.docker exec -T db-backup su-exec 70:70 /scripts/db/restore.sh /backups/<backup-file>.dump
```

---

## 5. Environment Variables

Copy `.env.docker.example` to `.env.docker` (gitignored) and replace placeholder secrets before launching:

| Variable | Required | Default / Example | Purpose |
| --- | --- | --- | --- |
| `POSTGRES_USER` | No | `postgres` | PostgreSQL role name |
| `POSTGRES_PASSWORD` | **Yes** | *(set in `.env.docker`)* | PostgreSQL password (required by Compose) |
| `POSTGRES_DB` | No | `event_booking` | Database name |
| `JWT_SECRET` | **Yes** | *(min 16+ chars, 32+ recommended)* | HS256 signing secret validated by `apps/api/src/config/env.ts` |
| `JWT_EXPIRES_IN` | No | `1d` | JWT expiration duration |
| `CORS_ORIGIN` | No | `http://localhost:8080` | Allowed browser origin(s) for Express CORS |
| `WEB_PORT` | No | `8080` | Localhost port bound to Nginx port `8080` |
| `VITE_API_URL` | No | `/api` | Build-time API base path compiled into Vite bundle |
| `SEED_ADMIN_EMAIL` | Only for `seed` | `admin@example.com` | Initial admin account email when running `seed` |
| `SEED_ADMIN_PASSWORD` | Only for `seed` | *(set in `.env.docker`)* | Initial admin password (`>= 8` chars) when running `seed` |

> **Why Compose constructs `DATABASE_URL` directly:** Local dev `.env` files point to `localhost:5432`, which fails inside containers where PostgreSQL lives at `postgres:5432`. `docker-compose.yml` builds `postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}` explicitly.

---

## 6. Build, Startup, Migration & Seed Commands

```bash
# 1. Create your untracked container environment file
cp .env.docker.example .env.docker
# Edit POSTGRES_PASSWORD, JWT_SECRET, and SEED_ADMIN_PASSWORD in .env.docker

# 2. Build all Docker images
docker compose --env-file .env.docker build

# 3. Start PostgreSQL -> run migrations -> start API -> start Web (Nginx)
docker compose --env-file .env.docker up -d

# 4. Inspect service health & migration output
docker compose --env-file .env.docker ps
docker compose --env-file .env.docker logs migrate

# 5. (Optional) Seed initial admin account and 4 sample events idempotently
docker compose --env-file .env.docker --profile seed run --rm seed
```

Access the application at `http://localhost:8080` (and readiness via `http://localhost:8080/readyz`).

To stop containers while keeping database data intact:
```bash
docker compose --env-file .env.docker down
```

---

## 7. Troubleshooting

- **Error: `ENOENT: no such file or directory, scandir '.../dist/db/migrations'`:**
  Ensure `apps/api/Dockerfile` built after commit `3c0026e` or rebuild cleanly with `--no-cache` so SQL migrations are copied into `apps/api/dist/db/migrations/`.
- **API exits immediately with Zod validation error (`JWT_SECRET`):**
  Verify `.env.docker` defines `JWT_SECRET` with at least 16 characters and you passed `--env-file .env.docker` to `docker compose`. Notice `migrate` also invokes `getEnv()` via `getPool()`, so `JWT_SECRET` must be set for migrations too.
- **Browser API requests return `403 CORS_FORBIDDEN`:**
  If accessing the web UI via a non-default port or hostname (e.g. `WEB_PORT=9090` or `http://127.0.0.1:8080`), add that exact origin to `CORS_ORIGIN` in `.env.docker` (comma-separated) and recreate `api`.
- **Port `8080` already bound on host:**
  Set `WEB_PORT=8081` (and update `CORS_ORIGIN=http://localhost:8081`) in `.env.docker`, then re-run `docker compose --env-file .env.docker up -d`.
- **Container cannot connect to PostgreSQL (`ECONNREFUSED localhost:5432`):**
  Confirm you didn't override `DATABASE_URL` with `localhost`; inside Docker Compose it must point to `@postgres:5432`.
