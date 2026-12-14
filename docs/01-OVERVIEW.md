# 01 — ภาพรวมโปรเจกต์

## โปรเจกต์คืออะไร

**shorten.url** — เว็บย่อลิงก์ (URL shortener) แบบ full stack
สร้างขึ้นเพื่อ **ฝึกและใช้ใส่ resume** โดยเน้นที่ **infrastructure** มากกว่าตัวแอป

แนวคิดหลัก:

> "ไม่ใช่แค่เขียนโค้ดให้รันได้ แต่ต้องทำให้มันรันได้แบบมืออาชีพ —
> ปลอดภัย มี HTTPS กู้คืนได้ และ deploy อัตโนมัติ"

---

## ทำไมเลือกโปรเจกต์นี้

| เหตุผล | อธิบาย |
|---|---|
| ใช้ครบทุก layer | HTTP + DB + cache + reverse proxy + TLS |
| มีอะไรให้ monitor | `/health` ใช้กับ Uptime Kuma ได้จริง |
| มีข้อมูลให้ backup | PostgreSQL → ทดสอบ dump/restore ได้ |
| scope ชัด | ทำเสร็จได้ใน 1–2 วัน ไม่บานปลาย |
| ต่อยอดได้ | เพิ่ม analytics, auth, rate limit ทีหลัง |

---

## สถาปัตยกรรม

```
                    Internet
                       │
                 ┌─────▼─────┐
                 │  Traefik  │  ← มีอยู่แล้วบน VPS (จอง 80/443)
                 │ (host net)│  จัดการ HTTPS ให้อัตโนมัติ
                 └─────┬─────┘
                       │ docker network
            ┌──────────▼───────────┐
            │      app :3000       │  Express + HTML
            └───┬──────────────┬───┘
                │              │
          ┌─────▼─────┐   ┌────▼─────┐
          │ PostgreSQL│   │  Redis   │
          │  (ถาวร)   │   │  (cache) │
          └───────────┘   └──────────┘

  Traefik        — reverse proxy + Let's Encrypt (auto renew)
  Uptime Kuma    — monitoring (homelab-uptime-kuma บน VPS)
  GitHub Actions — CI/CD
```

---

## เทคโนโลยีที่ใช้

| Layer | เทคโนโลยี | หน้าที่ |
|---|---|---|
| Runtime | Node.js 20 (Alpine) | รัน JavaScript ฝั่ง server |
| Web framework | Express 4 | routing, middleware |
| Database | PostgreSQL 16 | เก็บลิงก์ถาวร |
| Cache | Redis 7 | cache การ redirect |
| Reverse proxy | Traefik (บน VPS) | รับ traffic, TLS อัตโนมัติผ่าน labels |
| TLS | Let's Encrypt | HTTPS ฟรี |
| Container | Docker + Compose v2 | แพ็กและจัดการ service |
| Monitoring | Uptime Kuma | แจ้งเตือนเมื่อล่ม |
| CI/CD | GitHub Actions | auto deploy |
| OS | Ubuntu (VPS) | host |

---

## API

| Method | Path | คำอธิบาย | Response |
|---|---|---|---|
| GET | `/` | หน้าเว็บย่อลิงก์ | HTML |
| GET | `/health` | health check | `{status, db, redis}` |
| POST | `/shorten` | สร้างลิงก์สั้น | `{code, short}` |
| GET | `/:code` | redirect | 302 |

ตัวอย่าง:

```bash
curl -X POST https://s.example.com/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.google.com"}'
# → {"code":"aB3xK9z","short":"https://s.example.com/aB3xK9z"}
```

---

## โครงสร้างไฟล์

```
shorten_url/
├── app/
│   ├── package.json
│   ├── package-lock.json
│   └── server.js              ← backend + frontend ทั้งหมด
├── scripts/backup.sh          ← pg_dump + retention
├── docs/                      ← ชุดเอกสารนี้
├── .github/workflows/ci.yml    ← CI + deploy (runner + GHCR)
├── .github/workflows/rollback.yml
├── Dockerfile                 ← multi-stage, non-root
├── docker-compose.yml
├── .dockerignore
├── .gitignore
├── .gitattributes             ← บังคับ LF
├── .env.example
├── .env                       ← ไม่ขึ้น Git
└── README.md
```

---

## สถานะปัจจุบัน (อัปเดต 2026-12-12)

| Phase | รายละเอียด | สถานะ |
|---|---|---|
| 0 | เตรียม VPS, SSH key | ✅ |
| 1 | Hardening: user, SSH, UFW, fail2ban, swap | ✅ ครบ |
| 2 | ติดตั้ง Docker + Compose | ✅ |
| 3 | เขียนแอป + push GitHub | ✅ (commit `516bf4d`) |
| 4 | Deploy บน VPS | ✅ (`shorten-app-1` healthy, 2026-12-12) |
| 5 | Reverse proxy / domain | ✅ Traefik + labels + DNS พร้อม |
| 6 | HTTPS | ✅ cert ออกอัตโนมัติ, HTTP→HTTPS redirect ทำงาน |
| 7 | Monitoring | ✅ Kuma monitor `shorten.url` ทุก 60 วิ |
| 8 | Backup + cron | ✅ cron ตี 3 + ทดสอบ restore ผ่าน |
| 9 | CI/CD | ✅ ทดสอบ auto-deploy ผ่าน (push → VPS อัปเดตเอง) |
| 10 | Polish + README/docs | ✅ docs ปรับเป็น Traefik ครบ |

---

## การตัดสินใจเรื่อง reverse proxy (2026-12-12)

เลือก **ทางที่ 2: ใช้ Traefik ที่มีอยู่บน VPS** (ไม่หยุด/ไม่แตะ service เดิม)

สิ่งที่ inspect แล้วพบ:

| รายการ | ค่าจริง |
|---|---|
| Traefik network mode | `host` (ไม่ต้อง join network) |
| EntryPoint | `websecure` (:443), `web` (:80 + redirect) |
| CertResolver | `letsencrypt` (HTTP-01 challenge) |
| exposedByDefault | `false` → ต้องใส่ `traefik.enable=true` |
| โดเมน | `shorten.srv1971066.hstgr.cloud` (DNS ชี้แล้ว) |

รายละเอียดผล inspect ทั้งหมดอยู่ใน [`06-VPS-STATE.md`](06-VPS-STATE.md) หัวข้อ 8
