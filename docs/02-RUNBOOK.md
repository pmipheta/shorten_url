# 02 — RUNBOOK: ขั้นตอนตั้งแต่ศูนย์ถึง deploy

> เอกสารนี้คือลำดับการทำงานจริง (ทำตามได้เลย)
> ทุกคำสั่งที่แตะระบบ ต้องนำหน้าด้วย `sudo`

---

# Phase 0 — เตรียมของ (30 นาที)

## สิ่งที่ต้องมี

- VPS Ubuntu 24.04 LTS (RAM 2GB ขึ้นไป)
- โดเมน (ถ้าจะทำ HTTPS)
- SSH key บนเครื่องตัวเอง

## ขั้นตอน

### 0.1 สร้าง SSH key (บนเครื่องตัวเอง)

```bash
ssh-keygen -t ed25519 -C "my-vps"
# ได้ ~/.ssh/id_ed25519 (private) และ id_ed25519.pub (public)
```

### 0.2 ใส่ public key ให้ VPS

- ตอนสร้าง VPS ใน Hostinger มีช่องให้ใส่ SSH key
- หรือ login ด้วยรหัสแล้วค่อยเพิ่มทีหลัง

### 0.3 ตั้ง DNS

ที่ผู้ให้บริการโดเมน ตั้ง **A record**:

```
s.example.com  →  IP ของ VPS
```

รอ propagate 5–30 นาที

## ✅ เช็ค
```bash
ssh root@YOUR_VPS_IP      # เข้าได้โดยไม่ถามรหัส
```

---

# Phase 1 — Hardening (45 นาที)

## 1.1 อัปเดตระบบ

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git ufw fail2ban unzip
```

**ทำไม:** `apt update` = รีเฟรชสารบัญแพ็กเกจ / `apt upgrade` = อัปเกรดจริง (ปิดช่องโหว่)

## 1.2 สร้าง user ใหม่

```bash
adduser deployer
usermod -aG sudo deployer
rsync --archive --chown=deployer:deployer ~/.ssh /home/deployer
```

**ทำไม:** ไม่ใช้ root ประจำวัน (least privilege + audit log)
`-a` = append (ต้องมี ไม่งั้น group เดิมหาย)

## 1.3 ปิด root login + password login

```bash
sudo nano /etc/ssh/sshd_config
```

แก้เป็น:
```
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
```

```bash
sudo sshd -t              # เช็ค syntax
sudo systemctl restart ssh
```

> ⚠️ เปิด terminal ที่สองค้างไว้ก่อนทำ และเตรียม VPS console ไว้กู้
> ⚠️ เช็ค `/etc/ssh/sshd_config.d/*.conf` ด้วย — อาจ override ค่า

**เช็ค:**
```bash
sudo sshd -T | grep -E 'permitrootlogin|passwordauthentication'
ssh deployer@IP     # ✅ ต้องเข้าได้
ssh root@IP         # ❌ ต้องถูกปฏิเสธ
```

## 1.4 Firewall (UFW)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH        # ⭐ ต้องก่อน enable
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status verbose
```

> ⚠️ `ufw default ...` ไม่แสดงใน `ufw show added` (เป็น policy ไม่ใช่ rule)
> ดู policy ได้จาก `sudo grep DEFAULT_ /etc/default/ufw`

## 1.5 fail2ban

```bash
sudo systemctl enable --now fail2ban
sudo fail2ban-client status
sudo fail2ban-client status sshd
```

**ทำไม:** แบน IP ที่เดารหัสผิดซ้ำๆ (ลด brute-force)

## 1.6 Swap

```bash
# เช็คก่อนว่ามีอยู่แล้วไหม (สำคัญ! ถ้ามีแล้วข้ามได้)
sudo swapon --show
free -h

# ถ้ายังไม่มี
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# ตั้งให้ใช้ RAM ก่อน (ออปชัน)
echo 'vm.swappiness=10' | sudo tee -a /etc/sysctl.conf
sudo sysctl -p
```

> ⚠️ ถ้าเจอ `fallocate: Text file busy` = **swap ทำงานอยู่แล้ว** ไม่ต้องสร้างใหม่
> `tee -a` ต้องมี `-a` (ถ้าใช้ `>` จะลบ fstab ทั้งไฟล์ → เครื่องบูตไม่ขึ้น)

## ✅ เช็ค Phase 1

```bash
whoami                    # deployer
groups                    # มี sudo, docker
sudo ufw status           # active
systemctl is-active fail2ban   # active
free -h                   # มี Swap
grep swap /etc/fstab      # มีบรรทัด swap
```

---

# Phase 2 — ติดตั้ง Docker (15 นาที)

```bash
# วิธีทางการ (แนะนำอ่านก่อนรัน)
curl -fsSL https://get.docker.com -o get-docker.sh
less get-docker.sh
sudo sh get-docker.sh

# ให้ใช้ docker ได้โดยไม่ต้อง sudo
sudo usermod -aG docker $USER
newgrp docker            # หรือ logout/login

# เช็ค
docker --version
docker compose version
docker run --rm hello-world
```

**ทำไม:** `docker compose` คือหัวใจ — จัดการทุก service ในไฟล์เดียว

> ถ้าเจอ `permission denied ... docker.sock` → `newgrp docker` หรือ login ใหม่

## ✅ เช็ค Phase 2

```bash
docker --version              # Docker version ...
docker compose version        # Docker Compose version v2+ ...
docker run --rm hello-world   # Hello from Docker!
groups | grep docker          # มีคำว่า docker
```

---

# Phase 3 — เขียนแอป (เสร็จแล้ว)

โค้ดอยู่ใน repo นี้แล้ว ไม่ต้องเขียนใหม่

```
app/server.js       ← Express + pg + redis + หน้าเว็บ
app/package.json
Dockerfile          ← multi-stage + USER node
```

ทดสอบ build (บน VPS หรือเครื่องที่มี Docker):

```bash
cd /opt/shorten_url
docker build -t shorten-app .
docker images | grep shorten
```

## ✅ เช็ค Phase 3

```bash
docker build -t shorten-app .     # ผ่าน
```

---

# Phase 4 — Deploy บน VPS

## 4.1 เตรียมโฟลเดอร์ + clone

```bash
sudo mkdir -p /opt/shorten_url
sudo chown -R deployer:deployer /opt/shorten_url

# repo private — ต้องมีสิทธิ์อ่าน (deploy key หรือ token)
git clone https://github.com/pmipheta/shorten_url.git /opt/shorten_url
cd /opt/shorten_url
```

## 4.2 สร้าง .env

```bash
cp .env.example .env
nano .env
```

ใส่ค่าจริง (รหัสผ่านต้องตรงกันทั้ง 2 จุด):

```env
POSTGRES_USER=shorten
POSTGRES_PASSWORD=CHANGE_ME
POSTGRES_DB=shorten
DATABASE_URL=postgres://shorten:CHANGE_ME@db:5432/shorten
REDIS_URL=redis://redis:6379
PORT=3000
APP_URL=
TZ=Asia/Bangkok
```

สร้างรหัสที่แข็งแรง:
```bash
openssl rand -base64 32
```

## 4.3 ⚠️ แก้ปัญหา Traefik ก่อน `up`

บน VPS นี้ Traefik จอง 80/443 อยู่ → **อ่าน [`06-VPS-STATE.md`](06-VPS-STATE.md)**

สรุปสั้น:
- **ทางที่ 1:** เปลี่ยน nginx เป็น `"8080:80"` และลบ `certbot`
- **ทางที่ 2:** ลบ `nginx` + `certbot` แล้วใช้ Traefik (ต้องมี network + labels)

## 4.4 รัน

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f app
```

## ✅ เช็ค Phase 4

```bash
docker compose ps                       # ทุก service Up/healthy
curl -s localhost:8080/health           # (ทางที่ 1)
# หรือ curl -s https://s.example.com/health   (ทางที่ 2)
```

ทดสอบ API:
```bash
curl -s -X POST http://localhost:8080/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.google.com"}'
```

---

# Phase 5 — Domain + Reverse proxy

## ถ้าใช้ Nginx (เครื่องที่ไม่มี Traefik)

แก้ `nginx/default.conf`:
1. `server_name _;` → `server_name s.example.com;`
2. เปิด block 443 (ลบ `#`)

```bash
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload
```

## ถ้าใช้ Traefik (VPS นี้)

ดู labels ใน [`06-VPS-STATE.md`](06-VPS-STATE.md) — ไม่ต้องมี nginx/certbot

---

# Phase 6 — HTTPS (Let's Encrypt)

```bash
docker compose run --rm certbot certonly \
  --webroot -w /var/www/certbot \
  -d s.example.com \
  --email you@example.com --agree-tos --no-eff-email

docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload

# ทดสอบต่ออายุ
docker compose run --rm certbot renew --dry-run
```

> ถ้าใช้ Traefik → SSL อัตโนมัติจาก certresolver ไม่ต้องทำขั้นนี้

## ✅ เช็ค Phase 6

```bash
curl -I https://s.example.com       # 200 + ไม่มี warning
```

---

# Phase 7 — Monitoring (Uptime Kuma)

**บน VPS นี้มี Kuma อยู่แล้ว** (`homelab-uptime-kuma`)

เข้าใช้งานผ่าน SSH tunnel (ถ้าไม่ได้ route ผ่าน Traefik):

```bash
ssh -L 3001:127.0.0.1:3001 deployer@YOUR_VPS_IP
# เปิด http://localhost:3001
```

สร้าง monitor:
- Type: `HTTP(s)`
- URL: `https://s.example.com/health`
- Interval: 60s
- Notification: Discord / Telegram / Email

## ✅ เช็ค
```bash
docker compose stop app     # Kuma ต้องแจ้งเตือนภายใน 1–2 นาที
docker compose start app
```

---

# Phase 8 — Backup

```bash
chmod +x scripts/backup.sh
APP_DIR=/opt/shorten_url ./scripts/backup.sh
ls -lh /opt/backups/shorten_url/
```

ตั้ง cron:

```bash
crontab -e
# เพิ่ม:
0 3 * * * APP_DIR=/opt/shorten_url /opt/shorten_url/scripts/backup.sh >> /var/log/shorten-backup.log 2>&1
```

## ทดสอบ restore (ขาดไม่ได้)

```bash
gunzip -c /opt/backups/shorten_url/db-XXXX.sql.gz \
  | docker compose exec -T db psql -U shorten -d shorten
```

**Offsite (แนะนำ):**

```bash
curl https://rclone.org/install.sh | sudo bash
rclone config            # ตั้ง remote
rclone copy /opt/backups/shorten_url remote:shorten-backups
```

## ✅ เช็ค Phase 8

```bash
ls -lh /opt/backups/shorten_url/
tail -n 5 /var/log/shorten-backup.log
```

---

# Phase 9 — CI/CD (GitHub Actions)

## 9.1 สร้าง deploy key บน VPS

```bash
ssh-keygen -t ed25519 -C "gh-deploy" -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub
```

เอา public key ไปใส่: GitHub repo → Settings → Deploy keys (read-only)

## 9.2 ตั้ง secrets ใน GitHub

Settings → Secrets and variables → Actions:

| Secret | ค่า |
|---|---|
| `VPS_HOST` | IP |
| `VPS_USER` | `deployer` |
| `VPS_SSH_KEY` | เนื้อหา `~/.ssh/github_deploy` (private) |

## 9.3 workflow พร้อมแล้ว

`.github/workflows/deploy.yml` จะทำ:
```bash
cd /opt/shorten_url
git pull origin main
docker compose up -d --build
```

## ✅ เช็ค Phase 9

```bash
git commit --allow-empty -m "test deploy"
git push
# ดู GitHub Actions ขึ้นเขียว
```

---

# Phase 10 — Polish

## Nginx security headers (ถ้าใช้ Nginx)

```nginx
add_header X-Frame-Options "SAMEORIGIN" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
```

## README ต้องมี
- architecture diagram
- screenshot: เว็บ HTTPS, Uptime Kuma, Actions เขียว
- วิธี deploy / restore
- trade-offs ที่เลือก
- ตัวเลขจริง: uptime, เวลา deploy, Lighthouse

## อัปเดตระบบสม่ำเสมอ

```bash
sudo apt update && sudo apt upgrade -y
sudo reboot   # ถ้ามี kernel update
```

---

# ไทม์ไลน์รวม

| Phase | เวลา |
|---|---|
| 0 | 30 นาที |
| 1 | 45 นาที |
| 2 | 15 นาที |
| 3 | 1–2 ชม. |
| 4 | 30 นาที |
| 5–6 | 1 ชม. |
| 7 | 30 นาที |
| 8 | 45 นาที |
| 9 | 1 ชม. |
| 10 | 1–2 ชม. |
| **รวม** | **~1–2 วัน** |

---

# Checklist รวม

```
Phase 0
[ ] VPS Ubuntu สร้างเสร็จ
[ ] SSH key ใส่แล้ว
[ ] DNS ชี้ IP

Phase 1
[ ] apt upgrade
[ ] user deployer + sudo
[ ] SSH key คัดลอกให้ deployer
[ ] ปิด root login + password login
[ ] UFW: deny incoming, allow 22/80/443, enable
[ ] fail2ban active
[ ] swap มี + fstab

Phase 2
[ ] docker --version
[ ] docker compose version
[ ] hello-world ผ่าน

Phase 3
[ ] docker build ผ่าน

Phase 4
[ ] clone repo
[ ] .env สร้างแล้ว
[ ] compose up ผ่าน
[ ] /health = ok
[ ] POST /shorten ผ่าน

Phase 5
[ ] domain ชี้
[ ] reverse proxy ทำงาน

Phase 6
[ ] HTTPS ใช้งานได้
[ ] renew --dry-run ผ่าน

Phase 7
[ ] monitor /health
[ ] แจ้งเตือนทำงาน

Phase 8
[ ] backup รันได้
[ ] restore ทดสอบแล้ว
[ ] cron ตั้งแล้ว

Phase 9
[ ] deploy key
[ ] secrets
[ ] push → auto deploy

Phase 10
[ ] README สมบูรณ์
[ ] screenshot ครบ
```
