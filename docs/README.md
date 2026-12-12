# 📚 เอกสารโปรเจกต์ shorten.url

ชุดเอกสารนี้สรุป **ทุกอย่างที่คุยกัน** ตั้งแต่แนวคิด เลือกโปรเจกต์ ตั้งค่า VPS ไปจนถึง deploy, ความรู้พื้นฐาน, คำสั่ง, error ที่เจอจริง และคำถามสัมภาษณ์

ออกแบบให้ **พกไปเครื่องอื่นได้** — clone repo นี้แล้วอ่านได้ทันที

> ⚠️ **เอกสารทั้งหมดไม่มีรหัสผ่านจริง**
> รหัสอยู่ในไฟล์ `.env` ซึ่งไม่ถูก commit ขึ้น Git
> ถ้าเจอ `CHANGE_ME` ให้แทนด้วยค่าจริงจาก `.env`

---

## ไฟล์ในชุดนี้

| ไฟล์ | เนื้อหา | อ่านเมื่อ |
|---|---|---|
| [`01-OVERVIEW.md`](01-OVERVIEW.md) | ภาพรวมโปรเจกต์ สถาปัตยกรรม สถานะปัจจุบัน | เริ่มอ่านครั้งแรก |
| [`02-RUNBOOK.md`](02-RUNBOOK.md) | ขั้นตอน Phase 0–10 พร้อมคำสั่งทั้งหมด | ลงมือทำ |
| [`03-CONCEPTS.md`](03-CONCEPTS.md) | ความรู้พื้นฐาน: VPS, SSH, UFW, Docker, volume ฯลฯ | อยากเข้าใจ "ทำไม" |
| [`04-COMMANDS.md`](04-COMMANDS.md) | ชีตคำสั่งทั้งหมด + คำอธิบาย | ใช้ประจำวัน |
| [`05-TROUBLESHOOTING.md`](05-TROUBLESHOOTING.md) | error ที่เจอจริง + วิธีแก้ | เจอปัญหา |
| [`06-VPS-STATE.md`](06-VPS-STATE.md) | สภาพเครื่องจริง + ปัญหา Traefik + ทางเลือก deploy | ก่อน deploy |
| [`07-CODE-EXPLAINED.md`](07-CODE-EXPLAINED.md) | อธิบายโค้ดทีละไฟล์/บรรทัด | อยากเข้าใจโค้ด |
| [`08-RESUME.md`](08-RESUME.md) | วิธีเขียนลง resume + คำถามสัมภาษณ์ | ก่อนสมัครงาน |

---

## เริ่มต้นเร็ว (TL;DR)

```bash
# บนเครื่องใหม่
git clone https://github.com/pmipheta/shorten_url.git
cd shorten_url
cp .env.example .env
nano .env                 # ใส่รหัสผ่าน

# บน VPS
cd /opt/shorten_url
docker compose up -d --build
docker compose ps
```

⚠️ **เครื่อง VPS นี้มี Traefik จองพอร์ต 80/443 อยู่** → ต้องอ่าน [`06-VPS-STATE.md`](06-VPS-STATE.md) ก่อน deploy

---

## ข้อมูลโปรเจกต์

| รายการ | ค่า |
|---|---|
| ชื่อโปรเจกต์ | shorten.url |
| Repo | `https://github.com/pmipheta/shorten_url` (private) |
| Stack | Node.js 20 + Express, PostgreSQL 16, Redis 7, Traefik (บน VPS), Docker Compose |
| VPS | `srv1971066` (8GB RAM, 4GB swap, 96GB disk) |
| โดเมน | `shorten.srv1971066.hstgr.cloud` |
| สถานะ | Phase 1–9 เสร็จ — เว็บออนไลน์, HTTPS, backup, monitoring, CI/CD ครบ |
