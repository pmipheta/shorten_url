# 08 — Resume & Interview

---

## 1. วิธีเล่าโปรเจกต์นี้ใน resume

### บรรทัดเดียว (one-liner)

**ไทย:**
> พัฒนาและ deploy เว็บย่อลิงก์แบบ containerized บน VPS (Docker Compose, Express, PostgreSQL, Redis, Traefik) พร้อม HTTPS อัตโนมัติ, backup ฐานข้อมูลรายคืน, monitoring และ CI/CD ด้วย GitHub Actions

**อังกฤษ:**
> Built and deployed a containerized URL shortener on a VPS (Docker Compose, Express, PostgreSQL, Redis, Traefik) with automated HTTPS, nightly database backups, uptime monitoring, and GitHub Actions CI/CD.

---

### Bullet points (เลือก 3–5 ข้อ)

**ไทย:**
- ออกแบบสถาปัตยกรรม multi-container (app, PostgreSQL, Redis, reverse proxy) ด้วย Docker Compose พร้อม healthcheck และ dependency ordering
- ตั้งค่า HTTPS อัตโนมัติด้วย Traefik + Let's Encrypt (ACME HTTP-01) ผ่าน container labels
- ทำระบบ backup ฐานข้อมูลอัตโนมัติ (pg_dump + gzip + retention) และทดสอบ restore จริง
- ตั้ง monitoring ด้วย Uptime Kuma ตรวจ `/health` ทุก 60 วินาที พร้อมแจ้งเตือน
- ทำ CI/CD ด้วย GitHub Actions ให้ deploy อัตโนมัติเมื่อ push ไป `main`
- Hardening เซิร์ฟเวอร์: ปิด root/password SSH, ใช้ key-based auth, UFW, fail2ban, non-root container

**อังกฤษ:**
- Designed a multi-container architecture (app, PostgreSQL, Redis, reverse proxy) with Docker Compose, healthchecks, and dependency ordering.
- Configured automatic HTTPS via Traefik + Let's Encrypt (ACME HTTP-01) using container labels.
- Implemented automated database backups (pg_dump + gzip + retention) and verified restore.
- Set up uptime monitoring with Uptime Kuma polling `/health` every 60s with alerting.
- Built a GitHub Actions CI/CD pipeline for automatic deploys on push to `main`.
- Hardened the server: key-only SSH, UFW, fail2ban, and non-root containers.

---

### ตัวเลขที่ควรวัดและใส่ (สำคัญ!)

| ตัวชี้วัด | วิธีวัด | ตัวอย่าง |
|---|---|---|
| Uptime | Uptime Kuma | 99.9% |
| เวลา deploy | Actions log | ~40 วินาที |
| ขนาด image | `docker images` | 150 MB |
| Lighthouse | Chrome DevTools | 95+ |
| จำนวนลิงก์ | `SELECT count(*)` | 1,200 |
| Cache hit ratio | Redis `info stats` | 92% |
| เวลา backup | log | 3 วินาที |

> ตัวเลขทำให้โปรเจกต์ "จับต้องได้" — อย่าเขียนแค่ "ทำเว็บย่อลิงก์"

---

## 2. โครงสร้างการเล่าในสัมภาษณ์ (STAR)

| | เนื้อหา |
|---|---|
| **S**ituation | ต้องการโปรเจกต์ที่พิสูจน์ทักษะ production ไม่ใช่แค่เขียนโค้ด |
| **T**ask | สร้างเว็บที่ deploy จริง มี HTTPS, backup, monitoring, CI/CD |
| **A**ction | Docker Compose + Express + Postgres + Redis, hardening, Traefik + Let's Encrypt, Actions |
| **R**esult | เว็บทำงานจริง, deploy อัตโนมัติ, backup/restore ผ่าน, monitor แจ้งเตือนได้ |

---

## 3. คำถามสัมภาษณ์ที่ควรเตรียม

### DevOps / Infra

**Q: ถ้า database ล่มกลางดึก จะรู้ได้ยังไง?**
> Uptime Kuma เช็ค `/health` ทุก 60 วิ ซึ่ง query `SELECT 1` กับ DB จริง — ถ้า DB ล่ม endpoint จะตอบ 503 และ Kuma แจ้งเตือนผ่าน Telegram/Discord

**Q: deploy ยังไง?**
> push ไป `main` → CI (test/build) → push image ขึ้น GHCR (`sha-<commit>`) → self-hosted runner บน VPS (`vps-shorten`) sync compose + `docker compose pull` ตาม tag แล้ว `up -d --no-build` ใช้เวลา ~40 วิ — VPS ไม่ build เอง

**Q: ถ้า deploy แล้วพัง จะ rollback ยังไง?**
> ใช้ workflow **Rollback** (หรือเปลี่ยน `IMAGE_TAG=sha-<commit เก่า>` ใน `.env`) แล้ว `docker compose pull && up -d --no-build` — ย้อนได้ในไม่กี่วินาที ไม่ต้อง revert Git หรือ build ใหม่

**Q: backup ทำยังไง ทดสอบหรือยัง?**
> cron ตี 3 รัน `pg_dump | gzip` เก็บ 7 วัน + rclone ขึ้น cloud และ**ทดสอบ restore จริง** ด้วย `gunzip | psql` (backup ที่ไม่เคย restore ถือว่าไม่มี backup)

**Q: container ปลอดภัยไหม?**
> รันด้วย `USER node` ไม่ใช่ root, เฉพาะ reverse proxy ที่เปิดพอร์ต, DB/Redis อยู่แต่ใน docker network, secrets ผ่าน `.env` ไม่ bake เข้า image

**Q: ทำไมใช้ Redis?**
> cache-aside สำหรับ redirect — ลด load DB, TTL 1 ชม. และออกแบบให้ **fallback ไป DB ได้** ถ้า Redis ล่ม (health ยัง 200)

### Backend

**Q: กัน SQL injection ยังไง?**
> parameterized query `$1, $2` ทั้งหมด ไม่ต่อ string

**Q: กัน XSS ยังไง?**
> ฝั่ง client ใช้ `textContent` + `createElement` ไม่ใช้ `innerHTML`, ฝั่ง server validate URL scheme

**Q: ถ้า nanoid สร้างรหัสซ้ำ?**
> `nanoid(7)` = 62^7 ≈ 3.5 ล้านล้าน combinatorics และจับ error `23505` (unique violation) แล้ว retry สูงสุด 5 ครั้ง

**Q: health check ควรเช็คอะไร?**
> dependency จริง (DB) ไม่ใช่แค่ตอบ 200 — และแยก waterline ว่า Redis ไม่ critical

### Trade-offs (คำถามชอบถาม)

**Q: ทำไมไม่ใช้ Kubernetes?**
> overkill สำหรับ 1 service — Compose เพียงพอและดูแลง่ายกว่า ถ้าต้อง scale ค่อยพิจารณา

**Q: ทำไมไม่มี auth?**
> จงใจเลี่ยง scope creep — โฟกัส infra ก่อน รู้ว่าต้องเพิ่มอะไร (rate limit, API key) และวางแผนไว้

**Q: ทำไมไม่เขียน test?**
> โปรเจกต์นี้เน้น infra — แต่รู้ว่าควรมี integration test (supertest + testcontainers)

---

## 4. สิ่งที่ "ควรรู้ว่ายังไม่มี" (พูดตรงๆ = ได้คะแนน)

| จุดอ่อน | วิธีแก้ถ้าทำต่อ |
|---|---|
| ไม่มี rate limiting | `express-rate-limit` หรือ Nginx limit |
| Open redirect abuse | ตรวจ blocklist โดเมน |
| ไม่มี analytics | ตาราง `clicks` + counter |
| ไม่มี migration | Prisma / Knex |
| ไม่มี test | Vitest + supertest |
| Redis ไม่มี password | `requirepass` (แต่ไม่ expose อยู่แล้ว) |
| ไม่มี log แบบ structured | pino |

> การรู้จุดอ่อนและ **อธิบายเหตุผลที่ยังไม่ทำ** ดีกว่าการแกล้งทำเป็นสมบูรณ์แบบ

---

## 5. หลักฐานที่ควรมีใน GitHub

- [ ] README มี architecture diagram
- [ ] Screenshot หน้าเว็บ HTTPS
- [ ] Screenshot Uptime Kuma (สีเขียว)
- [ ] Screenshot GitHub Actions (สีเขียว)
- [ ] ตัวอย่าง API call + response
- [ ] ขั้นตอน deploy และ restore
- [ ] ระบุ trade-offs
- [ ] License (ถ้า public)

---

## 6. ประโยคสรุปปิดท้าย (ใช้ใน cover letter / LinkedIn)

**ไทย:**
> โปรเจกต์นี้ทำให้ผมเข้าใจว่า "การ deploy" ไม่ใช่แค่ `git push` แต่คือการออกแบบให้ระบบทนทาน ปลอดภัย และกู้คืนได้ — ผมจึงให้ความสำคัญกับ health check, backup ที่ทดสอบ restore ได้, และ CI/CD ตั้งแต่ต้น

**อังกฤษ:**
> This project taught me that "deploying" is more than a `git push` — it's designing for resilience, security, and recoverability. That's why health checks, tested backups, and CI/CD were part of the build from day one.
