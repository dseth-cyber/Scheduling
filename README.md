# FlexPack Manufacturing Scheduler

Production scheduling app for flexible packaging manufacturing. Optimizes job sequences across multiple machines considering due dates, minimum run quantities, and planned downtime.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, i18next (TH/EN/JA/MY/ZH) |
| Backend | Express, TypeScript |
| Database | PostgreSQL 15 |
| Auth | JWT + bcrypt, role-based (superadmin / admin / planner / viewer) |
| Infrastructure | Docker Compose (Node + Nginx + Postgres) |

## Quick Start

```bash
docker compose up -d
```

Open **https://localhost** (Nginx terminates TLS with a self-signed cert).

### Default Accounts

| Role | Username | Password |
|---|---|---|
| Admin | `admin` | `changeme-manager` |
| Planner | `planner` | `changeme-planner` |
| Viewer | `viewer` | `changeme-viewer` |

Passwords are set via `SUPERADMIN_PASSWORD` / `ADMIN_PASSWORD` / `PLANNER_PASSWORD` / `VIEWER_PASSWORD` env vars.

## Features

- **Job Management** — CRUD, drag-reorder, Excel import/export template
- **Machine Management** — CRUD with min-run and changeover config
- **Downtime Scheduling** — planned maintenance per machine
- **Auto-Scheduling** — Greedy MST algorithm respecting due dates, min runs, changeovers, and Sunday skip
- **Gantt Chart** — drag to reschedule, lock individual entries
- **Role-Based Access** — granular permissions per endpoint
- **Audit Log** — full change history with search, stats, export
- **Idle Auto-Logout** — configurable timeout with countdown warning
- **Multi-Language** — Thai, English, Japanese, Burmese, Chinese
- **Configurable Settings** — idle timeout, changeover time, minimum run hours

## Project Structure

```
├── server.ts               Express API server
├── scheduler-pg.ts         Scheduling algorithm (Postgres)
├── auth.ts                 JWT auth & role middleware
├── config.ts               App configuration
├── audit.ts                Audit logging helpers
├── db-pg.ts                Postgres connection
├── db/migrations/          SQL migrations (applied on first boot)
├── src/                    React frontend
│   ├── AuthContext.jsx     Auth state + idle timer
│   ├── components/         UI components
│   ├── locales/            i18n translations (5 languages)
│   └── api.js              Axios client with JWT interceptor
├── nginx/                  Nginx reverse proxy (TLS termination)
├── test/                   Server-side tests
└── docker-compose.yml      Service orchestration
```

## Development

Rebuild and restart after any code change:

```bash
docker compose build scheduler
docker compose up -d --force-recreate scheduler
```

Frontend-only changes require rebuild (static assets are baked at build time). Hard refresh (Ctrl+F5) after deploy to bypass browser cache.

## Roles & Permissions

| Feature | viewer | planner | admin | superadmin |
|---|---|---|---|---|
| View schedule | ✓ | ✓ | ✓ | ✓ |
| Manage jobs | | ✓ | ✓ | ✓ |
| Manage machines | | ✓ | ✓ | ✓ |
| Manage downtime | | ✓ | ✓ | ✓ |
| Generate schedule | | ✓ | ✓ | ✓ |
| Manage users | | | ✓ | ✓ |
| System settings | | | ✓ | ✓ |
| Audit log | | | | ✓ |

## API Endpoints

All under `/api`. See `server.ts` for full route definitions.

- `GET/POST /jobs`, `PUT/DELETE /jobs/:id`
- `GET/POST /machines`, `PUT/DELETE /machines/:id`
- `GET/POST /downtime`, `DELETE /downtime/:id`
- `POST /schedule/generate`, `PUT /schedule/move`, `PUT /schedule/lock/:id`
- `GET/PUT /config`
- `GET /audit-logs`, `GET /audit-logs/export`, `GET /audit-logs/stats`
- `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`

## Database

PostgreSQL runs in a container with data persisted in a named volume (`pgdata`). Migrations in `db/migrations/` run automatically on first boot. Exposed on host port **5433** to avoid port conflicts.

## Backup

```bash
./scripts/backup-db.sh        # dump to backups/ via pg_dump
./scripts/restore-db.sh <file> # restore from dump
```
