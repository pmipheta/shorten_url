# shorten.url

[![CI](https://github.com/pmipheta/shorten_url/actions/workflows/ci.yml/badge.svg)](https://github.com/pmipheta/shorten_url/actions/workflows/ci.yml)

URL shortener แบบ full stack — Express + PostgreSQL + Redis + Traefik + Docker Compose
โปรเจกต์สำหรับฝึกและใช้ใส่ resume (self-hosted production stack)

**Container image:** `ghcr.io/pmipheta/shorten-url` (tag `sha-<commit>` / `latest`)

## 📚 เอกสารประกอบ

ชุดเอกสารสรุปทุกอย่าง (แนวคิด, runbook, คำสั่ง, error, สภาพ VPS, คำถามสัมภาษณ์) อยู่ใน [`docs/`](docs/README.md)

| ไฟล์ | เนื้อหา |
|---|---|
| [docs/01-OVERVIEW.md](docs/01-OVERVIEW.md) | ภาพรวม + สถาปัตยกรรม + สถานะ |
| [docs/02-RUNBOOK.md](docs/02-RUNBOOK.md) | ขั้นตอน Phase 0–10 |
| [docs/03-CONCEPTS.md](docs/03-CONCEPTS.md) | ความรู้พื้นฐาน |
| [docs/04-COMMANDS.md](docs/04-COMMANDS.md) | ชีตคำสั่ง |
| [docs/05-TROUBLESHOOTING.md](docs/05-TROUBLESHOOTING.md) | error + วิธีแก้ |
| [docs/06-VPS-STATE.md](docs/06-VPS-STATE.md) | สภาพเครื่องจริง + Traefik |
| [docs/07-CODE-EXPLAINED.md](docs/07-CODE-EXPLAINED.md) | อธิบายโค้ด |
| [docs/08-RESUME.md](docs/08-RESUME.md) | resume + สัมภาษณ์ |

## สถาปัตยกรรม

```
                Internet
                   │
              ┌────▼─────┐
              │ Traefik  │  80 / 443 + Let's Encrypt (มีอยู่แล้วบน VPS)
              └────┬─────┘
                   │ docker network
        ┌──────────▼──────────┐
        │      app :3000      │  Express
        └───┬─────────────┬───┘
            │             │
      ┌─────▼────┐   ┌────▼─────┐
      │ Postgres │   │  Redis   │  cache 1 ชม.
      └──────────┘   └──────────┘

  Uptime Kuma (homelab) — monitoring ผ่าน SSH tunnel :3001
  Traefik จัดการ certificate ให้อัตโนมัติ (ไม่ต้องมี certbot ใน repo)
```

## โครงสร้างไฟล์

```
shorten_url/
├── app/
│   ├── package.json
│   └── server.js
├── scripts/backup.sh
├── .github/workflows/ci.yml      ← CI + deploy (runner + GHCR)
├── .github/workflows/rollback.yml
├── Dockerfile
├── docker-compose.yml
├── .dockerignore
├── .gitignore
├── .gitattributes
├── .env.example
├── .env              # สร้างจาก .env.example (ห้าม commit)
└── README.md
```

## API

| Method | Path | คำอธิบาย |
|---|---|---|
| GET | `/` | หน้าเว็บสำหรับย่อลิงก์ |
| GET | `/health` | health check (ใช้กับ Docker / Uptime Kuma) |
| POST | `/shorten` | `{ "url": "https://..." }` → `{ "code", "short" }` |
| GET | `/:code` | redirect ไป URL ต้นฉบับ |

## รันในเครื่อง (ต้องมี Docker)

```bash
cp .env.example .env
# แก้ POSTGRES_PASSWORD และ DATABASE_URL ให้ตรงกัน

docker compose up -d --build
docker compose ps
```

เปิด http://localhost:3000 (พอร์ตผูกกับ `127.0.0.1` เท่านั้น)

ทดสอบ API:

```bash
curl -s -X POST http://localhost:3000/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.google.com"}'

curl -I http://localhost:3000/<code>
```

## Deploy บน VPS

```bash
# 1. บน VPS
sudo mkdir -p /opt/shorten_url
sudo chown -R deployer:deployer /opt/shorten_url

# 2. clone โปรเจกต์ (หรือ rsync/scp จากเครื่องตัวเอง)
git clone <repo-url> /opt/shorten_url
cd /opt/shorten_url

# 3. สร้าง .env
cp .env.example .env
nano .env            # ตั้งรหัสผ่านจริง + APP_URL=https://shorten.srv1971066.hstgr.cloud

# 4. login GHCR (package เป็น private)
echo "<PAT อ่าน packages>" | docker login ghcr.io -u pmipheta --password-stdin

# 5. รัน image ที่ CI build ไว้
docker compose pull app
docker compose up -d --no-build --remove-orphans
docker compose ps
docker compose logs -f app
```

## HTTPS (Traefik + Let's Encrypt)

repo นี้ **ไม่มี nginx/certbot** — ใช้ Traefik ที่มีอยู่บน VPS เป็น reverse proxy
โดยประกาศผ่าน labels ใน `docker-compose.yml`:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

- Traefik ขอ certificate ให้อัตโนมัติเมื่อมี request แรกเข้ามาที่โดเมน
- HTTP → HTTPS redirect ถูกตั้งไว้ที่ Traefik แล้ว (entrypoint `web`)
- certificate เก็บใน volume `traefik_traefik-letsencrypt` และ renew เอง
- เปลี่ยนโดเมน: แก้ `Host(...)` ใน label แล้ว `docker compose up -d`

ตรวจสอบ:

```bash
curl -sI https://shorten.srv1971066.hstgr.cloud/health
echo | openssl s_client -connect shorten.srv1971066.hstgr.cloud:443 -servername shorten.srv1971066.hstgr.cloud 2>/dev/null | openssl x509 -noout -dates
```

## Backup

```bash
chmod +x scripts/backup.sh
./scripts/backup.sh

# ตั้ง cron ทุกคืนตี 3
crontab -e
# 0 3 * * * /opt/shorten_url/scripts/backup.sh >> /var/log/shorten-backup.log 2>&1
```

ทดสอบ restore (สำคัญ — backup ที่ไม่เคย restore = ไม่มี backup):

```bash
gunzip -c /opt/backups/shorten_url/db-XXXX.sql.gz \
  | docker compose exec -T db psql -U shorten -d shorten
```

## Monitoring

ใช้ `homelab-uptime-kuma` ที่มีอยู่แล้วบน VPS (ไม่รันตัวใหม่)
เข้าใช้งานผ่าน SSH tunnel:

```bash
ssh -L 3001:127.0.0.1:3001 deployer@YOUR_VPS_IP
# แล้วเปิด http://localhost:3001
```

สร้าง monitor ชี้ไปที่ `https://shorten.srv1971066.hstgr.cloud/health` ทุก 60 วินาที

แอปยังเปิด `/metrics` (Prometheus format) ไว้ให้ stack observability ดึงไปวาดกราฟ:

```text
http_requests_total{method,route,status}
http_request_duration_seconds_bucket{...}
http_requests_in_flight
+ process/nodejs default metrics
```

`/metrics` ถูกตัดออกจาก Traefik router (`!PathPrefix(`/metrics`)`) จึงเข้าถึงได้เฉพาะ
ภายใน Docker network เท่านั้น ไม่เปิดสู่ internet

## CI/CD (GitHub Actions)

ไม่มี SSH key และไม่ต้องเปิด port 22 — ใช้ **self-hosted runner** บน VPS
(`~/actions-runner-shorten`, ชื่อ `vps-shorten`) เหมือนโปรเจกต์ infra-map

```text
CI (ubuntu-latest)
 ├─ npm ci + node --check
 ├─ docker build
 └─ push → ghcr.io/pmipheta/shorten-url:sha-<commit>, :latest
        │
        ▼
Deploy (self-hosted runner บน VPS)
 ├─ sync compose files → /opt/shorten_url
 ├─ docker login ghcr.io
 ├─ IMAGE_TAG=sha-<commit> ลง .env
 ├─ docker compose pull app
 ├─ docker compose up -d --no-build
 └─ smoke test ผ่าน https
```

VPS ไม่ build เองแล้ว — ใช้ image ที่ CI build และ test ผ่านเท่านั้น

> secrets `VPS_HOST` / `VPS_USER` / `VPS_SSH_KEY` ไม่ได้ใช้แล้ว ลบออกได้
> (เหลือ `GITHUB_TOKEN` ที่ GitHub ให้มาอัตโนมัติ)

### Rollback

ทุก deploy มี tag เป็น commit SHA เต็ม เก็บอยู่ใน GHCR จึงย้อนกลับได้ทันทีโดยไม่ต้องแก้โค้ด:

```bash
# บน VPS
cd /opt/shorten_url
sed -i 's|^IMAGE_TAG=.*|IMAGE_TAG=sha-<commit-เก่า>|' .env
docker compose pull app
docker compose up -d --no-build
```

หรือไปที่ Actions → **Rollback** → Run workflow → ใส่ tag ที่ต้องการ

## คำสั่งที่ใช้บ่อย

```bash
docker compose up -d --build     # build + start
docker compose ps                # ดูสถานะ
docker compose logs -f app       # ดู log แอป
docker compose restart app       # restart เฉพาะแอป
docker compose down              # หยุดทั้งหมด (ข้อมูลยังอยู่)
docker compose exec db psql -U shorten -d shorten   # เข้า psql
docker stats                     # ดูการใช้ CPU/RAM
```

## ความปลอดภัย

- `.env` ไม่ขึ้น git (อยู่ใน `.gitignore` และ `.dockerignore`)
- container รันด้วย `USER node` (ไม่ใช่ root)
- เฉพาะ Traefik ที่เปิดพอร์ต 80/443 — app ผูกแค่ `127.0.0.1:3000`, db/redis อยู่แต่ใน docker network
- Redis ไม่มีรหัสผ่าน แต่ไม่ถูก expose ออกนอก — ถ้าต้องการเพิ่ม ใช้ `--requirepass`
- UFW: เปิดเฉพาะ 22, 80, 443

## Troubleshooting

| อาการ | สาเหตุ | แก้ |
|---|---|---|
| `app` restart loop | ต่อ DB ไม่ได้ | `docker compose logs app` |
| `db` unhealthy | รหัสผ่านไม่ตรงกับ `DATABASE_URL` | ตรวจ `.env` |
| 502 Bad Gateway | app ยังไม่ขึ้น / พอร์ตผิด | `docker compose ps`, `logs app` |
| หน้าเว็บโหลดช้า | ยังไม่มี SSL / DNS ยังไม่ชี้ | ตรวจ A record |
| `^M: bad interpreter` ตอนรัน backup | ไฟล์เป็น CRLF | `sed -i 's/\r$//' scripts/backup.sh` |

## Resume bullets (ตัวอย่าง)

> Built and deployed a containerized URL shortener on a VPS (Docker Compose, Express, PostgreSQL, Redis, Traefik) with automated HTTPS via Let's Encrypt, nightly database backups, Uptime Kuma monitoring, and GitHub Actions CI/CD for zero-downtime deploys.

> Implemented a Redis write-through cache with graceful degradation so redirects still work if the cache layer is unavailable.
