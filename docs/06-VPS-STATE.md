# 06 — สภาพ VPS จริง + ทางเลือก deploy

> Snapshot ณ 2026-12-11 (จากผลคำสั่งจริงบนเครื่อง `srv1971066`)

---

## 1. ข้อมูลเครื่อง

| รายการ | ค่า |
|---|---|
| Hostname | `srv1971066` |
| User | `deployer` (groups: docker, sudo, users, deployer) |
| RAM | 7.8 GiB total / 3.5 GiB used / 4.3 GiB available |
| Swap | 4.0 GiB total / 2.3 GiB used |
| Disk | 96 GB total / 25 GB used / **72 GB available** (26%) |
| UFW | active |
| fail2ban | active |
| Docker | 29.10.1 |
| Docker Compose | v5.8.1 |
| Git | 2.43.0 |

> เครื่องนี้ RAM 8GB — ไม่ต้องกังวลเรื่อง memory มากนัก

---

## 2. Container ที่รันอยู่ (ของเดิม ไม่ใช่ของเรา)

| ชื่อ | Image | พอร์ตที่ publish |
|---|---|---|
| `traefik-traefik-1` | traefik:latest | **0.0.0.0:80, 0.0.0.0:443** |
| `hermes-dashboard-route` | traefik:latest | - |
| `homelab-gitea` | gitea/gitea:1 | `0.0.0.0:2222->22` (3000 ภายใน) |
| `homelab-uptime-kuma` | louislam/uptime-kuma:1 | 3001 ภายใน |
| `finance-app` | prince-finance:latest | 8000 ภายใน |
| `finance-telegram` | prince-finance:latest | 8000 ภายใน |
| `hermes-workspace-furg-hermes-workspace-1` | ghcr.io/... | - |
| `hermes-workspace-furg-hermes-agent-1` | nousresearch/... | `0.0.0.0:32768->3000` |

---

## 3. พอร์ตที่ถูกจองบน host

```bash
$ sudo ss -tulpn | grep -E ':(80|443|3000|3001)\b'
tcp LISTEN *:80   users:(("traefik",pid=1343))
tcp LISTEN *:443  users:(("traefik",pid=1343))
```

| พอร์ต | สถานะ | ใครถือ |
|---|---|---|
| **80** | 🔴 ถูกจอง | Traefik |
| **443** | 🔴 ถูกจอง | Traefik |
| 3000 | 🟢 ว่าง (gitea ใช้ภายในเท่านั้น) | - |
| 3001 | 🟢 ว่าง (kuma ใช้ภายในเท่านั้น) | - |

**สรุป:** Nginx ของเรา **ไม่สามารถ bind 80/443 ได้** → `docker compose up` ตามเดิมจะ error

```
Error: Bind for 0.0.0.0:80 failed: port is already allocated
```

> ⚠️ **ห้ามหยุด Traefik** — gitea / uptime-kuma / finance / hermes ทั้งหมดพึ่งมันอยู่

---

## 4. ทางเลือก 2 ทาง

> **อัปเดต (2026-12-12): เลือกทางที่ 2 แล้ว** — หัวข้อนี้เก็บไว้เป็นบันทึกการตัดสินใจ
> ผล inspect จริงและ config ที่ใช้อยู่ดูที่ **หัวข้อ 8**

### ทางที่ 1: เร็ว — Nginx บนพอร์ต 8080

**ข้อดี:** ไม่แตะของเดิม, ได้ผลใน 10 นาที
**ข้อเสีย:** ไม่มี HTTPS, ไม่มีโดเมน

**แก้ `docker-compose.yml`:**

```yaml
  nginx:
    image: nginx:alpine
    restart: unless-stopped
    ports:
      - "8080:80"          # ← เปลี่ยนจาก 80:80 / 443:443
    volumes:
      - ./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on:
      - app
    networks:
      - web
```

**ลบ service `certbot` ออกทั้งบล็อก** (ไม่มีพอร์ต 80 ให้ ACME)

**ลบ service `uptime-kuma`** หรือเปลี่ยนเป็น:
```yaml
    ports:
      - "127.0.0.1:3002:3001"
```
(เพราะมี `homelab-uptime-kuma` อยู่แล้ว)

**รัน:**
```bash
sudo ufw allow 8080/tcp
docker compose up -d --build
docker compose ps
curl -s localhost:8080/health
```

เข้าเว็บ: `http://YOUR_VPS_IP:8080`

---

### ทางที่ 2: ถูกต้อง — ใช้ Traefik ที่มีอยู่ ⭐ แนะนำ

**แนวคิด:**

```
Internet → Traefik (80/443) → app:3000
              ▲
              └─ จัดการ SSL ให้อัตโนมัติ
```

**ขั้นตอน:**

1. **ลบ** service `nginx` และ `certbot` ออกจาก compose
2. **ต่อ `app` เข้า network เดียวกับ Traefik**
3. **ใส่ labels** ให้ Traefik รู้จัก

#### 4.1 ต้องรู้ข้อมูล 4 อย่างก่อน

```bash
echo "===== 1. network ของ traefik ====="
docker inspect traefik-traefik-1 --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}'

echo "===== 2. network ทั้งหมด ====="
docker network ls

echo "===== 3. traefik command ====="
docker inspect traefik-traefik-1 --format '{{json .Config.Cmd}}'

echo "===== 4. traefik mounts (config file) ====="
docker inspect traefik-traefik-1 --format '{{json .Mounts}}'

echo "===== 5. labels ของ service ที่ route อยู่ ====="
docker inspect homelab-gitea --format '{{json .Config.Labels}}'
docker inspect homelab-uptime-kuma --format '{{json .Config.Labels}}'
```

#### 4.2 สิ่งที่ต้องหา

| ข้อมูล | ตัวอย่าง | ใช้ทำอะไร |
|---|---|---|
| network name | `traefik_default` / `proxy` | ให้ app ต่อเข้า |
| certresolver | `letsencrypt` / `myresolver` | ให้ Traefik ขอ SSL |
| entrypoint | `websecure` / `https` | กำหนดพอร์ต 443 |
| provider | docker | ใช้ labels |

#### 4.3 ตัวอย่าง compose (ปรับชื่อตามผล inspect)

```yaml
services:
  app:
    build: .
    image: shorten-app:latest
    restart: unless-stopped
    env_file: .env
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_started
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.shorten.rule=Host(`s.example.com`)"
      - "traefik.http.routers.shorten.entrypoints=websecure"
      - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
      - "traefik.http.services.shorten.loadbalancer.server.port=3000"
    networks:
      - web
      - traefik_net        # ← ชื่อจริงจาก inspect

  db:
    image: postgres:16-alpine
    restart: unless-stopped
    env_file: .env
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
    networks:
      - web

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redisdata:/data
    networks:
      - web

volumes:
  pgdata:
  redisdata:

networks:
  web:
  traefik_net:
    external: true
    name: traefik_net        # ← ชื่อจริง
```

#### 4.4 DNS

ตั้ง A record `s.example.com → IP ของ VPS`
Traefik จะขอ certificate ให้เองเมื่อมี request แรกเข้ามา

---

## 5. Monitoring

มี `homelab-uptime-kuma` อยู่แล้ว — **ไม่ต้องรันตัวใหม่**

เพิ่ม monitor ชี้ไปที่:
```
https://s.example.com/health
```

ถ้าเข้า Kuma ไม่ได้ ให้ tunnel:
```bash
ssh -L 3001:127.0.0.1:3001 deployer@YOUR_VPS_IP
# เปิด http://localhost:3001
```

---

## 6. สรุปการตัดสินใจ

| | ทางที่ 1 (8080) | ทางที่ 2 (Traefik) |
|---|---|---|
| เวลา | 10 นาที | 30–45 นาที |
| HTTPS | ❌ | ✅ |
| โดเมน | ❌ | ✅ |
| กระทบของเดิม | ❌ | ❌ |
| เหมาะ resume | 🟡 | ✅ |
| ต้อง inspect | ❌ | ✅ |

**คำแนะนำ:** ทำทางที่ 1 ก่อนเพื่อยืนยันว่าแอปทำงาน แล้วค่อยย้ายไปทางที่ 2
หรือถ้าอยากได้ผลลัพธ์สวยทันที → ทางที่ 2 เลย

---

## 7. ข้อควรระวังเพิ่มเติม

| เรื่อง | รายละเอียด |
|---|---|
| อย่าหยุด Traefik | หลาย service พึ่งมันอยู่ |
| พอร์ต 3000/3001 | ว่างบน host แต่มี container ใช้ภายใน — ระวังสับสน |
| Disk | เหลือ 72GB เพียงพอ (image ทั้งหมด ~2GB) |
| RAM | 8GB เพียงพอสำหรับ stack เรา (~500MB) |
| Backup | อย่าเก็บ backup ไว้เครื่องเดียว — ใช้ rclone ขึ้น cloud |
| Git repo | private → VPS ต้องมี deploy key/token |

---

## 8. ผล inspect จริง (2026-12-12) — เลือกทางที่ 2

### 8.1 ข้อมูลที่ได้

| หัวข้อ | ผล |
|---|---|
| Network ของ Traefik | **`host`** — Traefik รัน `network_mode: host` (ไม่ได้อยู่ใน bridge network ใด) |
| Docker networks | `bridge`, `host`, `none`, `finance-app_default`, `hermes-workspace-furg_default`, `homelab_homelab` |
| EntryPoints | `web` = :80, `websecure` = :443 |
| Redirect | `web` → `websecure` (scheme https) เปิดอยู่แล้ว |
| CertResolver | **`letsencrypt`** ใช้ HTTP-01 challenge ผ่าน entrypoint `web` |
| ACME email | `admin@srv1971066.hstgr.cloud` |
| ACME storage | volume `traefik_traefik-letsencrypt` → `/letsencrypt/acme.json` |
| Docker provider | `exposedByDefault=false` → ทุก container ต้องใส่ `traefik.enable=true` เอง |
| Static config | ไม่มีไฟล์ `traefik.yml` — ตั้งค่าผ่าน command flags ล้วน |
| ตัวอย่าง labels | `gitea` / `uptime` ใช้ `routers.<name>`, `entrypoints=websecure`, `tls.certresolver=letsencrypt` |

### 8.2 เหตุผลที่ไม่ต้องสร้าง external network

เพราะ Traefik อยู่ใน **host network** จึงมองเห็น container ทุกตัวผ่าน IP ใน docker network ของมันอยู่แล้ว
(พิสูจน์ได้จาก `homelab-gitea` ที่อยู่ network `homelab_homelab` แต่ Traefik route ให้ได้)
→ `app` ของเราเก็บ network `web` เดิมไว้ได้ ไม่ต้องแก้เป็น external

### 8.3 สิ่งที่เปลี่ยนใน `docker-compose.yml`

- **ลบ** service `nginx` และ `certbot` (Traefik ทำแทน)
- **ลบ** service `uptime-kuma` (ใช้ `homelab-uptime-kuma` ที่มีอยู่)
- **เพิ่ม** `ports: 127.0.0.1:3000:3000` ให้ app (ไว้ health-check/debug ผ่าน tunnel)
- **เพิ่ม** labels ให้ `app`:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

> ชื่อ router/service ต้องไม่ซ้ำกับของเดิม — ใช้ `shorten` ซึ่งยังไม่มีใครใช้

### 8.4 DNS

`shorten.srv1971066.hstgr.cloud` resolve ไป VPS แล้ว (wildcard `*.srv1971066.hstgr.cloud`)
ไม่ต้องเพิ่ม A record — Traefik จะขอ certificate เองเมื่อมี request แรก

### 8.5 ขั้นตอน deploy

```bash
cd /opt/shorten_url

# ตั้ง APP_URL ใน .env
grep -q '^APP_URL=' .env \
  && sed -i 's|^APP_URL=.*|APP_URL=https://shorten.srv1971066.hstgr.cloud|' .env \
  || echo 'APP_URL=https://shorten.srv1971066.hstgr.cloud' >> .env

# ใช้ image จาก GHCR (ไม่ build บน VPS)
export IMAGE_TAG=latest        # หรือ sha-<commit>
docker compose pull app
docker compose up -d --no-build --remove-orphans
docker compose ps
docker compose logs -f app
```

> ปกติขั้นนี้ CI/CD ทำอัตโนมัติ (runner `vps-shorten`) — ทำมือเฉพาะครั้งแรก

> `--remove-orphans` จำเป็นเพราะ compose ใหม่ลบ service `nginx`/`certbot`/`uptime-kuma`
> ออกแล้ว ต้องเก็บ container เก่าที่ค้างอยู่ทิ้ง

ตรวจสอบ:

```bash
curl -s localhost:3000/health
curl -sI https://shorten.srv1971066.hstgr.cloud/health
```

### 8.6 ข้อควรระวัง

| เรื่อง | รายละเอียด |
|---|---|
| Router name | ต้องไม่ชนกับ router อื่นใน Traefik (`gitea`, `uptime`, ...) |
| `traefik.enable` | ลืมใส่ = Traefik มองไม่เห็น container |
| Certificate ครั้งแรก | อาจใช้เวลา ~10–60 วินาที และต้องเข้าถึง port 80 จากอินเทอร์เน็ตได้ |
| อย่า publish 80/443 | app ไม่ต้อง publish พอร์ตเหล่านั้น |
| Logs | `docker logs traefik-traefik-1` ดู error ของ ACME ได้ถ้าอยากละเอียด |

---

## 9. สถานะหลัง deploy (2026-12-12)

| รายการ | ค่า |
|---|---|
| โดเมน | `https://shorten.srv1971066.hstgr.cloud` |
| Containers | `shorten-app-1`, `shorten-db-1`, `shorten-redis-1` (healthy) |
| Reverse proxy | Traefik (host network, entrypoint `websecure`, resolver `letsencrypt`) |
| Certificate | Traefik ขอ/ต่ออายุอัตโนมัติ (ACME HTTP-01) |
| Monitoring | `homelab-uptime-kuma` → monitor `/health` ทุก 60 วิ |
| Backup | cron `0 3 * * *` (Asia/Bangkok), เก็บ 7 วัน, ทดสอบ restore ผ่าน |
| CI/CD | push `main` → CI (test/build/push GHCR) → Deploy บน runner `vps-shorten` (pull image + up) |
| Secrets | ไม่มี — ใช้ `GITHUB_TOKEN` อัตโนมัติ (ลบ `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` แล้ว) |

### ตรวจสุขภาพเร็ว

```bash
cd /opt/shorten_url
docker compose ps
curl -s localhost:3000/health
curl -sI https://shorten.srv1971066.hstgr.cloud/health
docker logs traefik-traefik-1 --tail 30
```

### บทเรียนจาก incident แรก

Docker daemon restart ทำให้ Traefik หลุดจาก `docker.sock` (mount ชี้ inode เก่า)
→ อาการ: HTTPS 404 + cert default
→ แก้: `docker restart traefik-traefik-1` (ดู [`05-TROUBLESHOOTING.md`](05-TROUBLESHOOTING.md) ข้อ 16)
