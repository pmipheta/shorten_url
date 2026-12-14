# 07 — Code Walkthrough

---

## Overview

| File | Language | Purpose |
|---|---|---|
| `app/server.js` | JavaScript (Node.js) | Backend + web page |
| `app/package.json` | JSON | Dependencies + `type: module` |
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
```

`"type": "module"` in package.json → uses ESM (`import`) instead of `require`.

### 1.2 Setup

```js
const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));
```

| Line | Why |
|---|---|
| `trust proxy 1` | Behind a reverse proxy → can read `X-Forwarded-Proto` (knows it's HTTPS) |
| `express.json()` | Parses JSON bodies into `req.body` |
| `limit 16kb` | Prevents giant requests |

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
redis.on("error", (e) => console.error("[redis]", e.message));
```

| Option | Why |
|---|---|
| `enableOfflineQueue: false` | If Redis goes down → don't queue requests indefinitely |
| `maxRetriesPerRequest: 1` | Fail fast, then fall back to the DB |
| `.on("error")` | **Mandatory** — Node will crash if unhandled |

### 1.5 Validate URL

```js
function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch { return false; }
}
```

Blocks `javascript:`, `file:`, `data:` → reduces XSS / SSRF.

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

- DB down → 503 → Docker restarts it / Kuma alerts
- Redis down → still 200 (the DB fallback works)

#### `POST /shorten`
```js
const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
if (!url) return res.status(400).json({ error: "..." });
if (!isHttpUrl(url)) return res.status(400).json({ error: "..." });
if (url.length > 2048) return res.status(400).json({ error: "..." });
```

**SQL injection — must use parameterized queries:**

```js
// ❌
pool.query(`INSERT ... '${url}'`);

// ✅
pool.query("INSERT INTO links (code, url) VALUES ($1, $2)", [code, url]);
```

**Duplicate codes:**
```js
for (let i = 0; i < 5; i++) {
  const code = nanoid(7);
  try { await pool.query("INSERT ..."); return res.status(201).json(...); }
  catch (e) { if (e.code === "23505") continue; throw e; }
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
if (!/^[A-Za-z0-9_-]{1,32}$/.test(code)) return res.status(400).send(...);
```
Blocks path traversal / special characters.

**302, not 301** — a 301 would be cached by the browser, making the target impossible to change.

#### 404 fallback
```js
app.use((_req, res) => res.status(404).send("Page not found"));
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
| app | build . | Express + Traefik labels |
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
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

| Label | Role |
|---|---|
| `traefik.enable=true` | Makes Traefik pay attention to this container (because `exposedByDefault=false`) |
| `routers.shorten.rule` | Matches requests whose Host equals the domain |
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
- **You must test the restore** — a backup that has never been restored is no backup

```bash
gunzip -c backup.sql.gz | docker compose exec -T db psql -U shorten -d shorten
```

---

## 6. `.env` — variables

| Variable | Used by |
|---|---|
| `POSTGRES_USER/PASSWORD/DB` | db container |
| `DATABASE_URL` | app |
| `REDIS_URL` | app |
| `PORT` | app |
| `APP_URL` | app (builds the short URL) |
| `TZ` | all containers |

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
| Root container | `USER node` |
| Resilience | Redis fallback, DB retry |
| Shutdown | SIGTERM handler |
| Cache | cache-aside + TTL |

## 8. Not yet implemented (for true production)

- rate limiting
- authentication
- analytics (click counting)
- migration tool
- tests
- structured logging
- Redis password
