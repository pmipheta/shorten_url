# 07 — อธิบายโค้ดทั้งหมด

---

## ภาพรวม

| ไฟล์ | ภาษา | หน้าที่ |
|---|---|---|
| `app/server.js` | JavaScript (Node.js) | backend + หน้าเว็บ |
| `app/package.json` | JSON | dependency + `type: module` |
| `Dockerfile` | Dockerfile | สร้าง image (multi-stage) |
| `docker-compose.yml` | YAML | นิยาม 3 services + Traefik labels |
| `scripts/backup.sh` | Bash | pg_dump + retention |
| `.env` | dotenv | secrets (ไม่ commit) |

**เป็น Web Application** (ไม่ใช่ mobile/desktop app) — มี server + database + logic

---

## 1. `app/server.js` — อธิบายทีละส่วน

### 1.1 Imports

```js
import express from "express";   // web framework
import pg from "pg";             // PostgreSQL client
import Redis from "ioredis";     // Redis client
import { nanoid } from "nanoid"; // สร้างรหัสสุ่ม
```

`"type": "module"` ใน package.json → ใช้ ESM (`import`) แทน `require`

### 1.2 ตั้งค่า

```js
const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));
```

| บรรทัด | ทำไม |
|---|---|
| `trust proxy 1` | อยู่หลัง reverse proxy → อ่าน `X-Forwarded-Proto` ได้ (รู้ว่า https) |
| `express.json()` | แปลง body JSON → `req.body` |
| `limit 16kb` | กัน request ยักษ์ |

### 1.3 Connection Pool

```js
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
});
```

**Pool vs Client:** Pool เปิด connection หลายตัวใช้ซ้ำ → รองรับ request พร้อมกัน

### 1.4 Redis — fail fast

```js
const redis = new Redis(process.env.REDIS_URL, {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
});
redis.on("error", (e) => console.error("[redis]", e.message));
```

| option | ทำไม |
|---|---|
| `enableOfflineQueue: false` | Redis ล่ม → ไม่ต่อคิวค้าง |
| `maxRetriesPerRequest: 1` | fail เร็ว แล้ว fallback DB |
| `.on("error")` | **ขาดไม่ได้** — ถ้าไม่ดัก Node จะ crash |

### 1.5 Validate URL

```js
function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch { return false; }
}
```

กัน `javascript:`, `file:`, `data:` → ลด XSS / SSRF

### 1.6 หน้าเว็บ (LANDING_PAGE)

HTML + CSS + JS ฝังใน template literal

**จุดสำคัญ (XSS):**

```js
// ❌ อันตราย
out.innerHTML = data.short;

// ✅ ปลอดภัย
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
const ok = checks.db;           // DB จำเป็น, Redis ไม่
res.status(ok ? 200 : 503).json({ ... });
```

- DB ล่ม → 503 → Docker restart / Kuma แจ้งเตือน
- Redis ล่ม → ยัง 200 (fallback DB ได้)

#### `POST /shorten`
```js
const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
if (!url) return res.status(400).json({ error: "..." });
if (!isHttpUrl(url)) return res.status(400).json({ error: "..." });
if (url.length > 2048) return res.status(400).json({ error: "..." });
```

**SQL injection — ต้อง parameterized:**

```js
// ❌
pool.query(`INSERT ... '${url}'`);

// ✅
pool.query("INSERT INTO links (code, url) VALUES ($1, $2)", [code, url]);
```

**รหัสซ้ำ:**
```js
for (let i = 0; i < 5; i++) {
  const code = nanoid(7);
  try { await pool.query("INSERT ..."); return res.status(201).json(...); }
  catch (e) { if (e.code === "23505") continue; throw e; }
}
```
`23505` = PostgreSQL unique violation

#### `GET /:code` — cache-aside

```
1. Redis get
2. ถ้าไม่มี → SELECT จาก DB
3. set Redis EX 3600
4. redirect 302
```

```js
if (!/^[A-Za-z0-9_-]{1,32}$/.test(code)) return res.status(400).send(...);
```
กัน path traversal / ตัวอักษรพิเศษ

**302 ไม่ใช่ 301** — 301 ถูก browser cache ทำให้เปลี่ยน target ไม่ได้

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

กันกรณี app start ก่อน DB พร้อม

### 1.9 Graceful shutdown

```js
process.on("SIGTERM", () => shutdown("SIGTERM"));
```

- หยุดรับ request ใหม่
- รอ request ค้างทำเสร็จ
- ปิด pool + redis
- exit 0

**ต้องใช้ `CMD ["node", "server.js"]` (exec form)** ไม่งั้น SIGTERM ไม่ถึง Node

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

| บรรทัด | ทำไม |
|---|---|
| `AS deps` (multi-stage) | image สุดท้ายไม่มีเครื่องมือ build |
| `COPY package*.json` ก่อน | layer cache — แก้โค้ดไม่ต้อง `npm ci` ใหม่ |
| `npm ci` | ใช้ lock file ตรงเป๊ะ |
| `--omit=dev` | ไม่เอา devDependencies |
| `USER node` | non-root |
| `EXPOSE 3000` | metadata เท่านั้น (ไม่เปิดพอร์ตจริง) |
| exec form `CMD` | รับ SIGTERM ได้ |

**`.dockerignore`** สำคัญ: กัน `.env`, `node_modules`, `.git` เข้า image

---

## 3. `docker-compose.yml`

| service | image | หน้าที่ |
|---|---|---|
| app | build . | Express + Traefik labels |
| db | postgres:16-alpine | ฐานข้อมูล |
| redis | redis:7-alpine | cache |

> reverse proxy ไม่ได้อยู่ใน compose นี้ — ใช้ **Traefik ที่รันอยู่บน VPS** (`/docker/traefik`)
> ส่วน monitoring ใช้ **homelab-uptime-kuma** ที่มีอยู่แล้ว

จุดสำคัญ:

```yaml
restart: unless-stopped
depends_on:
  db:
    condition: service_healthy
healthcheck:
  test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
```

- `$$` = escape `$` ใน compose
- `depends_on.condition` รอ DB healthy ก่อน start app

### Volume

```yaml
volumes:
  - pgdata:/var/lib/postgresql/data   # ข้อมูลถาวร
  - redisdata:/data
```

**`docker compose down`** = ข้อมูลอยู่ / **`down -v`** = ลบข้อมูล ⚠️

---

## 4. Traefik labels (แทน `nginx/default.conf`)

reverse proxy ของโปรเจกต์นี้คือ **Traefik ที่รันอยู่บน VPS** — เราไม่ต้องมี nginx/certbot
ตั้งค่าผ่าน labels บน service `app`:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

| label | หน้าที่ |
|---|---|
| `traefik.enable=true` | ให้ Traefik สนใจ container นี้ (เพราะ `exposedByDefault=false`) |
| `routers.shorten.rule` | จับ request ที่ Host ตรงกับโดเมน |
| `routers.shorten.entrypoints` | รับที่พอร์ต 443 (`websecure`) |
| `routers.shorten.tls.certresolver` | ขอ cert อัตโนมัติผ่าน ACME resolver ชื่อ `letsencrypt` |
| `services.shorten.loadbalancer.server.port` | พอร์ต **ภายใน container** (3000) |

จุดสำคัญ:

- Traefik อยู่ `network_mode: host` → อ่าน label ผ่าน Docker socket แล้วต่อตรงไปที่ IP ของ container
- certificate ขอ/ต่ออายุอัตโนมัติ (ACME HTTP-01 ผ่านพอร์ต 80) — ไม่ต้องใช้ certbot
- เปลี่ยนโดเมน = แก้ `Host(...)` แล้ว `docker compose up -d`
- `X-Forwarded-*` จัดการโดย Traefik; Express ตั้ง `trust proxy` ไว้แล้ว

ทำไมไม่ใช้ nginx: ซ้ำหน้าที่ + แย่งพอร์ต 80/443 กับ Traefik ที่มีอยู่ และต้องดูแล cert เอง

---

## 5. `scripts/backup.sh`

```bash
docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  | gzip > "$FILE"
find "$BACKUP_DIR" -name 'db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete
```

- `-T` = ไม่ allocate TTY (จำเป็นเมื่อ pipe)
- เก็บ 7 วัน
- **ต้องทดสอบ restore** — backup ที่ไม่เคย restore = ไม่มี backup

```bash
gunzip -c backup.sql.gz | docker compose exec -T db psql -U shorten -d shorten
```

---

## 6. `.env` — ตัวแปร

| ตัวแปร | ใครใช้ |
|---|---|
| `POSTGRES_USER/PASSWORD/DB` | container db |
| `DATABASE_URL` | app |
| `REDIS_URL` | app |
| `PORT` | app |
| `APP_URL` | app (สร้าง short URL) |
| `TZ` | ทุก container |

**hostname `db` / `redis`** = ชื่อ service ใน compose (Docker DNS)

**ห้ามใช้ `localhost`** — ใน container หมายถึงตัวเอง

---

## 7. สรุปความปลอดภัยในโค้ด

| จุด | วิธี |
|---|---|
| SQL injection | `$1, $2` |
| XSS | `textContent` |
| Open redirect | validate scheme + (ควรเพิ่ม blocklist) |
| Secret leak | `.env` + gitignore + dockerignore |
| Container root | `USER node` |
| Resilient | Redis fallback, DB retry |
| Shutdown | SIGTERM handler |
| Cache | cache-aside + TTL |

## 8. จุดที่ยังไม่มี (ถ้าจะ production จริง)

- rate limiting
- authentication
- analytics (นับคลิก)
- migration tool
- test
- structured logging
- Redis password
