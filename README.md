# shorten.url

URL shortener แบบ full stack — Express + PostgreSQL + Redis + Nginx + Docker Compose
โปรเจกต์สำหรับฝึกและใช้ใส่ resume (self-hosted production stack)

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
              │  Nginx   │  80 / 443 + Let's Encrypt
              └────┬─────┘
                   │ (docker network "web")
        ┌──────────▼──────────┐
        │      app :3000      │  Express
        └───┬─────────────┬───┘
            │             │
      ┌─────▼────┐   ┌────▼─────┐
      │ Postgres │   │  Redis   │  cache 1 ชม.
      └──────────┘   └──────────┘

  Uptime Kuma (127.0.0.1:3001) — monitoring
  Certbot — ต่ออายุ certificate อัตโนมัติ
```

## โครงสร้างไฟล์

```
shorten_url/
├── app/
│   ├── package.json
│   └── server.js
├── nginx/default.conf
├── scripts/backup.sh
├── .github/workflows/deploy.yml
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

เปิด http://localhost

ทดสอบ API:

```bash
curl -s -X POST http://localhost/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.google.com"}'

curl -I http://localhost/<code>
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
nano .env            # ตั้งรหัสผ่านจริง

# 4. รัน
docker compose up -d --build
docker compose ps
docker compose logs -f app
```

## เปิด HTTPS (Let's Encrypt)

```bash
# 1. ขอ certificate ครั้งแรก
docker compose run --rm certbot certonly \
  --webroot -w /var/www/certbot \
  -d app.example.com \
  --email you@example.com --agree-tos --no-eff-email

# 2. แก้ nginx/default.conf ตามคอมเมนต์ในไฟล์ (เปิด block 443)
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload

# 3. ทดสอบการต่ออายุ
docker compose run --rm certbot renew --dry-run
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

Uptime Kuma ผูกกับ `127.0.0.1:3001` เพื่อไม่ให้เปิดสู่อินเทอร์เน็ต
เข้าใช้งานผ่าน SSH tunnel:

```bash
ssh -L 3001:127.0.0.1:3001 deployer@YOUR_VPS_IP
# แล้วเปิด http://localhost:3001
```

สร้าง monitor ชี้ไปที่ `https://app.example.com/health` ทุก 60 วินาที

## CI/CD (GitHub Actions)

ตั้ง secrets ใน repo → Settings → Secrets and variables → Actions:

| Secret | ค่า |
|---|---|
| `VPS_HOST` | IP ของ VPS |
| `VPS_USER` | `deployer` |
| `VPS_SSH_KEY` | private key สำหรับ deploy |

จากนั้นทุก `git push` ไป `main` จะ deploy อัตโนมัติ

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
- เฉพาะ Nginx ที่เปิดพอร์ต 80/443 — app/db/redis อยู่แต่ใน docker network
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

> Built and deployed a containerized URL shortener on a VPS (Docker Compose, Express, PostgreSQL, Redis, Nginx) with automated HTTPS via Let's Encrypt, nightly database backups, Uptime Kuma monitoring, and GitHub Actions CI/CD for zero-downtime deploys.

> Implemented a Redis write-through cache with graceful degradation so redirects still work if the cache layer is unavailable.
