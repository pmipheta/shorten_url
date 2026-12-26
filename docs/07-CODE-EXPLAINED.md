# 07 — Code Walkthrough

---

## Overview

| File | Language | Purpose |
|---|---|---|
| `app/server.js` | JavaScript (Node.js) | Express routes, Redis/DB access, web page |
| `app/lib.js` | JavaScript (Node.js) | URL/code validation + short URL formatting |
| `app/metrics.js` | JavaScript (Node.js) | Prometheus middleware, registry, `/metrics` handler |
| `app/package.json` | JSON | Dependencies, scripts, `type: module` |
| `tests/lib.test.js`, `tests/metrics.test.js` | JavaScript (Node.js) | Node test suites for helpers and metrics |
| `Dockerfile` | Dockerfile | Builds the image (multi-stage) |
| `docker-compose.yml` | YAML | Defines 3 services + Traefik labels |
| `scripts/backup.sh` | Bash | pg_dump + retention |
| `.env` | dotenv | Secrets (not committed) |

**It is a web application** (not a mobile/desktop app) — it has a server, database, and business logic.

---

## 1. `app/server.js` — Section by section

### 1.1 Imports

```js
import express from "express";   // web framework
import pg from "pg";             // PostgreSQL client
import Redis from "ioredis";     // Redis client
import { nanoid } from "nanoid"; // generates random codes
import { metricsHandler, metricsMiddleware } from "./metrics.js"; // Prometheus metrics
import { formatShortUrl, isValidCode, validateUrlInput } from "./lib.js"; // validation + formatting
```

`"type": "module"` in package.json → uses ESM (`import`) instead of `require`.

### 1.2 Setup

```js
const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));
app.use(metricsMiddleware);
app.get("/metrics", metricsHandler);
```

| Line | Why |
|---|---|
| `trust proxy 1` | Behind a reverse proxy → can read `X-Forwarded-Proto` (knows it's HTTPS) |
| `express.json()` | Parses JSON bodies into `req.body` |
| `limit 16kb` | Prevents giant requests |
| `metricsMiddleware` | Records request count, duration, and in-flight requests; skips `/metrics` itself |
| `GET /metrics` | Serves Prometheus metrics from `app/metrics.js` |

### 1.3 Connection Pool

```js
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
});
```

**Pool vs Client:** a pool opens several connections and reuses them → handles concurrent requests.

### 1.4 Redis — fail fast

```js
const redis = new Redis(process.env.REDIS_URL, {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
});
redis.on("error", (error) => {
  console.error("[redis]", error.message);
});
```

| Option | Why |
|---|---|
| `enableOfflineQueue: false` | If Redis goes down → don't queue requests indefinitely |
| `maxRetriesPerRequest: 1` | Fail fast, then fall back to the DB |
| `.on("error")` | **Mandatory** — Node will crash if unhandled |

### 1.5 Validate URL (`app/lib.js`)

```js
export function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
```

Allows only `http:` and `https:` targets, rejecting schemes such as `javascript:`, `file:`, and `data:` as redirect destinations.

### 1.6 Web page (LANDING_PAGE)

HTML + CSS + JS embedded in a template literal.

**Key point (XSS):**

```js
// ❌ Dangerous
out.innerHTML = data.short;

// ✅ Safe
link.textContent = data.short;
```

### 1.7 Routes

#### `GET /`
```js
res.type("html").send(LANDING_PAGE);
```

#### `GET /health`
```js
const checks = { db: false, redis: false };
try { await pool.query("SELECT 1"); checks.db = true; } catch {}
try { await redis.ping(); checks.redis = true; } catch {}
const ok = checks.db;           // DB is required, Redis is not
res.status(ok ? 200 : 503).json({ ... });
```

- DB down → 503 → container is marked unhealthy and Kuma can alert (the restart policy does not restart on unhealthy)
- Redis down → still 200 (the DB fallback works)

#### `POST /shorten`
```js
const validation = validateUrlInput(req.body?.url);
if (!validation.ok) {
  return res.status(400).json({ error: validation.error });
}
const url = validation.url;
```

`validateUrlInput` in `app/lib.js` trims string input, requires an `http:`/`https:` URL, and enforces `MAX_URL_LENGTH = 2048`.

**SQL injection — must use parameterized queries:**

```js
// ❌
pool.query(`INSERT ... '${url}'`);

// ✅
pool.query("INSERT INTO links (code, url) VALUES ($1, $2)", [code, url]);
```

**Duplicate codes:**
```js
for (let attempt = 0; attempt < 5; attempt += 1) {
  const code = nanoid(7);
  try {
    await pool.query("INSERT INTO links (code, url) VALUES ($1, $2)", [code, url]);
    const base = process.env.APP_URL || `${req.protocol}://${req.get("host")}`;
    return res.status(201).json({ code, short: formatShortUrl(base, code) });
  } catch (error) {
    if (error.code === "23505") continue;
    console.error("[shorten]", error);
    return res.status(500).json({ error: "..." });
  }
}
```
`23505` = PostgreSQL unique violation.

#### `GET /:code` — cache-aside

```
1. Redis get
2. If missing → SELECT from the DB
3. set Redis EX 3600
4. redirect 302
```

```js
if (!isValidCode(code)) return res.status(400).send(...);
```
`isValidCode` checks `CODE_PATTERN` (`/^[A-Za-z0-9_-]{1,32}$/`) in `app/lib.js`, rejecting slashes and other special characters.

**302, not 301** — a 301 would be cached by the browser, making the target impossible to change.

#### 404 fallback
```js
app.use((_req, res) => res.status(404).send("ไม่พบหน้าที่ต้องการ"));
```

### 1.8 initDatabase — retry

```js
for (let i = 1; i <= 30; i++) {
  try { await pool.query("CREATE TABLE IF NOT EXISTS ..."); return; }
  catch { await sleep(2000); }
}
```

Handles the case where the app starts before the DB is ready.

### 1.9 Graceful shutdown

```js
process.on("SIGTERM", () => shutdown("SIGTERM"));
```

- Stop accepting new requests
- Wait for in-flight requests to finish
- Close the pool and Redis
- Exit 0

**Must use `CMD ["node", "server.js"]` (exec form)**; otherwise SIGTERM never reaches Node.

---

## 2. `Dockerfile`

```dockerfile
FROM node:20-alpine AS deps
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=deps /app/node_modules ./node_modules
COPY app/ .
USER node
EXPOSE 3000
CMD ["node", "server.js"]
```

| Line | Why |
|---|---|
| `AS deps` (multi-stage) | The final image contains no build tooling |
| `COPY package*.json` first | Layer cache — code changes don't force a new `npm ci` |
| `npm ci` | Installs exactly per the lock file |
| `--omit=dev` | Excludes devDependencies |
| `USER node` | Non-root |
| `EXPOSE 3000` | Metadata only (does not actually open a port) |
| exec-form `CMD` | Receives SIGTERM |

**`.dockerignore`** matters: it keeps `.env`, `node_modules`, and `.git` out of the image.

---

## 3. `docker-compose.yml`

| Service | Image | Purpose |
|---|---|---|
| app | `ghcr.io/pmipheta/shorten-url:${IMAGE_TAG:-latest}` (also has `build: .` for local builds) | Express + Traefik labels |
| db | postgres:16-alpine | Database |
| redis | redis:7-alpine | Cache |

> The reverse proxy is not part of this compose project — it uses **Traefik already running on the VPS** (`/docker/traefik`).
> Monitoring uses the existing **homelab-uptime-kuma**.

Key points:

```yaml
restart: unless-stopped
depends_on:
  db:
    condition: service_healthy
healthcheck:
  test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
```

- `$$` = escapes `$` in Compose
- `depends_on.condition` waits for the DB to become healthy before starting the app

### Volumes

```yaml
volumes:
  - pgdata:/var/lib/postgresql/data   # persistent data
  - redisdata:/data
```

**`docker compose down`** preserves data / **`down -v`** deletes it ⚠️

---

## 4. Traefik labels (replacing `nginx/default.conf`)

This project's reverse proxy is the **Traefik instance already running on the VPS** — no nginx/certbot needed.
Configured through labels on the `app` service:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`) && !PathPrefix(`/metrics`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

| Label | Role |
|---|---|
| `traefik.enable=true` | Makes Traefik pay attention to this container (because `exposedByDefault=false`) |
| `routers.shorten.rule` | Matches requests to the domain except `/metrics` |
| `routers.shorten.entrypoints` | Accepts traffic on port 443 (`websecure`) |
| `routers.shorten.tls.certresolver` | Requests certificates automatically via the ACME resolver named `letsencrypt` |
| `services.shorten.loadbalancer.server.port` | The port **inside the container** (3000) |

Key points:

- Traefik runs with `network_mode: host` → reads labels via the Docker socket and connects directly to the container IP
- Certificates are issued and renewed automatically (ACME HTTP-01 on port 80) — no certbot required
- Changing the domain = edit `Host(...)` and run `docker compose up -d`
- `X-Forwarded-*` is handled by Traefik; Express already sets `trust proxy`

Why not Nginx: duplicate responsibility, it would compete with the existing Traefik for ports 80/443, and certificates would have to be managed manually.

---

## 5. `scripts/backup.sh`

```bash
docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  | gzip > "$FILE"
find "$BACKUP_DIR" -name 'db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
```

- `-T` = don't allocate a TTY (required when piping)
- Keeps backups for 7 days
- **You must test the restore** into a throwaway database — a backup that has never been restored is no backup

```bash
gunzip -c backup.sql.gz | docker compose exec -T db psql -U shorten -d restore_test
```

The full create → restore → count → drop sequence is in [`02-RUNBOOK.md`](02-RUNBOOK.md#phase-8--backup).

---

## 6. `.env` — variables

| Variable | Used by |
|---|---|
| `POSTGRES_USER/PASSWORD/DB` | db container |
| `DATABASE_URL` | app |
| `REDIS_URL` | app |
| `PORT` | app |
| `APP_URL` | app (builds the short URL) |
| `IMAGE_TAG` | Docker Compose (selects the app image tag) |
| `TZ` | app and db containers via `env_file`; Redis does not receive it |

**Hostnames `db` / `redis`** = service names in compose (Docker DNS).

**Never use `localhost`** — inside a container it refers to the container itself.

---

## 7. Security summary in the code

| Area | Approach |
|---|---|
| SQL injection | `$1, $2` |
| XSS | `textContent` |
| Open redirect | Scheme validation + (a blocklist should be added) |
| Secret leaks | `.env` + gitignore + dockerignore |
| App container | `USER node` (set in the app Dockerfile only) |
| Resilience | Redis fallback, DB retry |
| Shutdown | SIGTERM handler |
| Cache | cache-aside + TTL |

## 8. Not yet implemented (for true production)

- rate limiting
- authentication
- analytics (click counting)
- migration tool
- structured logging
- Redis password
