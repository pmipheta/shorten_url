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
                 │  หรือ     │
                 │  Nginx    │  ← ในเครื่องที่ไม่มี Traefik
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

  Certbot        — ต่ออายุ SSL (ถ้าใช้ Nginx)
  Uptime Kuma    — monitoring (มีอยู่แล้วบน VPS)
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
| Reverse proxy | Nginx / Traefik | รับ traffic, TLS |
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
├── nginx/default.conf         ← reverse proxy config
├── scripts/backup.sh          ← pg_dump + retention
├── docs/                      ← ชุดเอกสารนี้
├── .github/workflows/deploy.yml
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

## สถานะปัจจุบัน (อัปเดต 2026-12-11)

| Phase | รายละเอียด | สถานะ |
|---|---|---|
| 0 | เตรียม VPS, SSH key | ✅ |
| 1 | Hardening: user, SSH, UFW, fail2ban, swap | ✅ ครบ |
| 2 | ติดตั้ง Docker + Compose | ✅ |
| 3 | เขียนแอป + push GitHub | ✅ (commit `516bf4d`) |
| 4 | Deploy บน VPS | ⬜ **กำลังทำ** |
| 5 | Nginx/domain | ⬜ (ติดปัญหา Traefik) |
| 6 | HTTPS | ⬜ |
| 7 | Monitoring | ⬜ (มี Kuma อยู่แล้ว) |
| 8 | Backup + cron | ⬜ |
| 9 | CI/CD | ⬜ (ไฟล์พร้อม) |
| 10 | Polish + README | ⬜ |

---

## สิ่งที่ต้องตัดสินใจก่อน Phase 4

บน VPS มี **Traefik** จองพอร์ต 80/443 อยู่แล้ว → ต้องเลือก:

- **ทางที่ 1:** เปลี่ยน Nginx ไปพอร์ต 8080 (เร็ว แต่ไม่มี HTTPS)
- **ทางที่ 2:** ใช้ Traefik ที่มีอยู่เป็น reverse proxy (ถูกต้อง ได้ HTTPS)

รายละเอียดทั้งหมดอยู่ใน [`06-VPS-STATE.md`](06-VPS-STATE.md)
