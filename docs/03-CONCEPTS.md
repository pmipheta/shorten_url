# 03 — ความรู้พื้นฐาน (Concepts)

อธิบาย "ทำไม" ของทุกอย่างที่ทำในโปรเจกต์นี้

---

## 1. VPS คืออะไร

**VPS (Virtual Private Server)** = เครื่องเซิร์ฟเวอร์จำลองที่เราเช่าและควบคุมได้เต็มที่

| | Shared Hosting | VPS |
|---|---|---|
| ควบคุม | จำกัด (แค่ hPanel) | เต็มที่ (root) |
| ติดตั้งอะไรก็ได้ | ❌ | ✅ |
| Docker | ❌ | ✅ |
| ราคา | ถูก | ปานกลาง |

**โปรเจกต์นี้ต้องใช้ VPS** เพราะต้องรัน Docker, จัดการพอร์ต, ติดตั้ง reverse proxy เอง

---

## 2. SSH และ SSH Key

**SSH** = protocol สำหรับเข้าเครื่องระยะไกลแบบเข้ารหัส

```bash
ssh user@IP        # syntax: ssh <username>@<host>
```

### Password vs Key

| | รหัสผ่าน | SSH Key |
|---|---|---|
| เดาได้ | ✅ dictionary attack | ❌ (ed25519 = 256-bit) |
| ต้องพิมพ์ทุกครั้ง | ✅ | ❌ |
| ปลอดภัย | ปานกลาง | สูงมาก |

**หลักการ:**
- **private key** อยู่ที่เครื่องเรา (`~/.ssh/id_ed25519`) — **ห้ามให้ใคร**
- **public key** อยู่บนเซิร์ฟเวอร์ (`~/.ssh/authorized_keys`) — แชร์ได้

ตอน login เซิร์ฟเวอร์จะท้าให้พิสูจน์ว่ามี private key ที่คู่กับ public key

---

## 3. User, sudo, group

### ทำไมไม่ใช้ root

| เหตุผล | อธิบาย |
|---|---|
| คำสั่งผิด = เครื่องพัง | root ไม่มีเบรก |
| เป้าโจมตีอันดับ 1 | ทุกบอทเดา `root` |
| ไม่มี audit log | ใช้ root ตรงๆ ไม่รู้ใครทำ |
| Least privilege | งานประจำไม่ต้องใช้สิทธิ์สูง |

### `usermod -aG sudo deployer`

- `-a` = **append** (เพิ่มต่อ ไม่ทับ group เดิม)
- `-G` = supplementary groups
- `sudo` = group ที่อนุญาตให้ใช้ `sudo`

> ถ้าใช้ `-G` เดี่ยวๆ จะ **แทนที่** group เดิมทั้งหมด → ของหาย

### sudo vs su

```bash
sudo -i        # เปิด shell เป็น root (แนะนำ)
sudo -s        # shell เป็น root แต่ env เดิม
sudo su -      # เหมือน sudo -i
su             # ❌ ต้องรหัส root (Ubuntu lock ไว้)
sudo command   # รันคำสั่งเดียว
```

### group docker

การอยู่ใน group `docker` ≈ สิทธิ์ root (เข้าถึง docker.sock ได้)
`usermod -aG docker $USER` แล้วต้อง `newgrp docker` หรือ login ใหม่

---

## 4. sshd_config — ปิดประตูอันตราย

```
PermitRootLogin no          # ห้าม login เป็น root ทุกวิธี
PasswordAuthentication no   # ห้ามใช้รหัสผ่าน ต้อง key เท่านั้น
PubkeyAuthentication yes    # เปิดใช้ key
```

**ไม่ได้ปิด SSH** — SSH ยังทำงาน แค่เปลี่ยนกติกา

| สิ่งที่ทำ | SSH ยังรัน | เข้าได้ไหม |
|---|---|---|
| `systemctl stop ssh` | ❌ | ❌ ทุกคน |
| แก้ sshd_config | ✅ | ✅ เฉพาะ key + user ที่อนุญาต |

⚠️ Ubuntu ใหม่มี `/etc/ssh/sshd_config.d/*.conf` ที่ override ได้ → ต้องเช็คด้วย

---

## 5. UFW (Firewall)

**แนวคิด: Whitelist** — ปิดทุกอย่างก่อน เปิดเฉพาะที่จำเป็น

| คำสั่ง | ความหมาย |
|---|---|
| `default deny incoming` | ขาเข้าที่ไม่มีกฎ = บล็อก |
| `default allow outgoing` | ขาออกอนุญาต (apt, docker pull, API) |
| `allow 22/tcp` | เปิด SSH |
| `allow 80/tcp` | HTTP (ACME challenge + redirect) |
| `allow 443/tcp` | HTTPS |
| `enable` | เริ่มบังคับใช้ |

**จุดสำคัญ:**
- `ufw default ...` เป็น **policy** ไม่ใช่ **rule** → ไม่โชว์ใน `ufw show added`
- ดู policy: `grep DEFAULT_ /etc/default/ufw`
- UFW เป็น **stateful** — response ของ connection ที่เราตั้งไปถูกอนุญาตอัตโนมัติ

### 🐳 Docker ไม่สนใจ UFW!

Docker เขียน iptables เอง → `ports: "3001:3001"` จะเปิดสู่อินเทอร์เน็ตแม้ UFW deny

แก้:
- อย่า publish port ออก (ให้ reverse proxy ผ่าน docker network)
- หรือ bind `127.0.0.1:3001:3001`
- หรือใช้ `ufw-docker`

---

## 6. fail2ban

เฝ้า log (`/var/log/auth.log`) แล้วแบน IP ที่ login ผิดซ้ำๆ

```bash
sudo fail2ban-client status
sudo fail2ban-client status sshd
```

- ค่าเริ่มต้น Ubuntu: jail `sshd` เปิดอยู่แล้ว
- `bantime` เริ่มต้น 10 นาที, `maxretry` 5

> `fail2ban-client` ต้อง `sudo` เพราะคุยกับ socket ที่ root เท่านั้น

---

## 7. Swap

พื้นที่บนดิสก์ที่ใช้เป็น RAM สำรอง

```
RAM = โต๊ะทำงาน
Swap = ลิ้นชัก (ของไม่ใช้ย้ายไปพัก)
```

- ช้ากว่า RAM มาก → ไม่ใช่ทางแก้ RAM น้อย แต่เป็น **ตาข่ายกันเครื่อง crash**
- เหมาะกับตอน build Docker / query หนักชั่วคราว

### คำสั่ง

```bash
fallocate -l 2G /swapfile   # สร้างไฟล์
chmod 600 /swapfile         # root เท่านั้น
mkswap /swapfile            # ฟอร์แมต
swapon /swapfile            # เปิดใช้
# fstab = ให้เปิดทุก boot
```

### swappiness

```
60 = ดึงไป swap บ่อย (ค่าเริ่มต้น)
10 = ใช้ RAM ก่อน เหมาะกับ VPS RAM พอ
```

### ระวัง
- `Text file busy` = swap ทำงานอยู่แล้ว
- `tee -a` ต้องมี `-a`

---

## 8. Docker

### Image vs Container

```
Image     = แม่พิมพ์ (read-only)
Container = ตัวที่รันจริง (เขียนได้)
```

- Image มาจาก Docker Hub หรือ build จาก Dockerfile
- Container หลายตัวสร้างจาก image เดียวได้

### Volume

ที่เก็บข้อมูลถาวร นอก container

| ชนิด | ตัวอย่าง | เหมาะกับ |
|---|---|---|
| named volume | `pgdata:/var/lib/postgresql/data` | database |
| bind mount | `./config:/app/config` | config |

Named volume เก็บที่ `/var/lib/docker/volumes/<project>_<name>/_data`

### Network

Container ใน network เดียวกันคุยกันด้วย **ชื่อ service** ได้เลย
เช่น app ต่อ DB ด้วย hostname `db` (ไม่ใช่ localhost)

### คำสั่งพื้นฐาน

```bash
docker images
docker ps
docker ps -a
docker logs <name>
docker exec -it <name> sh
docker stats
docker system df
```

---

## 9. Docker Compose

นิยามหลาย service ในไฟล์ YAML เดียว

```yaml
services:
  app:
    build: .
    depends_on:
      db:
        condition: service_healthy
    networks: [web]

  db:
    image: postgres:16-alpine
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER}"]
    networks: [web]

volumes:
  pgdata:

networks:
  web:
```

### จุดสำคัญ

| คีย์ | ทำอะไร |
|---|---|
| `restart: unless-stopped` | ขึ้นเองเมื่อตาย/reboot |
| `healthcheck` | เช็คว่าพร้อมจริง |
| `depends_on.condition` | รอให้ dependency healthy ก่อน |
| `env_file` | โหลดตัวแปรจาก `.env` |
| `$$` | escape `$` ใน compose |

### คำสั่ง

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f app
docker compose restart app
docker compose down          # ข้อมูลยังอยู่
docker compose down -v       # ⚠️ ลบ volume ด้วย
```

---

## 10. Reverse Proxy (Traefik)

**ทำหน้าที่:** รับ traffic ที่พอร์ต 80/443 แล้วส่งต่อให้ container ข้างใน

```
Internet → Traefik:443 → app:3000
```

**ทำไมต้องมี:**
- container ไม่ควร expose พอร์ตออกนอกโดยตรง
- จัดการ TLS ที่เดียว
- หลาย service ใช้ 80/443 ร่วมกันได้ (แยกตาม domain)

### Traefik ตั้งค่าด้วย labels

Traefik อ่าน label ของ container ผ่าน Docker socket แล้วสร้าง router/service ให้อัตโนมัติ:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

| คำ | ความหมาย |
|---|---|
| EntryPoint | ประตูรับ traffic (`web`=80, `websecure`=443) |
| Router | กฎว่า request ไหนไป service ไหน |
| Service | ปลายทาง + พอร์ตภายใน container |
| CertResolver | ชุดตั้งค่าขอ certificate (เช่น `letsencrypt`) |

**Static vs dynamic config:** entrypoint/certresolver ตั้งตอนรัน Traefik (static) ส่วน router/service มาจาก labels (dynamic — เปลี่ยนแล้วมีผลทันที)

### ถ้าใช้ Nginx (ทางเลือก)

```nginx
location / {
    proxy_pass http://app:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

`X-Forwarded-Proto` ทำให้แอปรู้ว่าผู้ใช้เข้ามาแบบ https (ต้องตั้ง `trust proxy` ใน Express ด้วย)

---

## 11. Let's Encrypt / ACME

ใบรับรอง SSL ฟรี อายุ 90 วัน ต่ออายุอัตโนมัติ

**HTTP-01 challenge:** เซิร์ฟเวอร์ Let's Encrypt จะเรียก `http://domain/.well-known/acme-challenge/...` ผ่านพอร์ต 80
→ **จึงต้องเปิดพอร์ต 80 ไว้เสมอ**

**ACME** คือโปรโตคอลที่ใช้ขอ cert อัตโนมัติ (Let's Encrypt คือ CA ที่รองรับ ACME)
**CertResolver** คือชุดตั้งค่า ACME ที่ตั้งชื่อไว้ใน Traefik เช่น `letsencrypt`

ในโปรเจกต์นี้ Traefik ขอ/ต่ออายุ cert เองเมื่อมี router ที่อ้าง `tls.certresolver`
ไม่ต้องมี certbot และไม่ต้องตั้ง cron ต่ออายุ

ถ้าใช้ Nginx + Certbot (ทางเลือก):

```bash
certbot certonly --webroot -w /var/www/certbot -d s.example.com
certbot renew --dry-run
```

---

## 12. Monitoring

**Uptime Kuma** = เช็คเป็นระยะว่า service ตอบไหม แล้วแจ้งเตือน

- ตั้ง interval 60s
- ชี้ไปที่ `/health`
- แจ้งเตือนผ่าน Discord/Telegram/Email

**ทำไมสำคัญ:** รู้ปัญหาก่อน user

**Health check ที่ดี** ต้องเช็ค dependency จริง (DB) ไม่ใช่แค่ตอบ ok

---

## 13. Backup & Restore

```bash
pg_dump | gzip > backup.sql.gz
```

**กฎเหล็ก:** backup ที่ไม่เคยทดสอบ restore = **ไม่มี backup**

```bash
gunzip -c backup.sql.gz | psql ...
```

**Offsite:** เก็บสำเนาที่อื่นด้วย (rclone → cloud) กัน VPS พังแล้วหายทั้งคู่

---

## 14. CI/CD

```
git push → GitHub Actions → SSH เข้า VPS → git pull + compose up
```

**ทำไม:** deploy อัตโนมัติ, ลด human error, เป็นสกิลที่บริษัทต้องการ

**Secrets** เก็บใน GitHub ไม่ใช่ในโค้ด

---

## 15. หลักความปลอดภัยที่ใช้ในโปรเจกต์นี้

| หลัก | ทำอย่างไร |
|---|---|
| Least privilege | user ธรรมดา + sudo, container `USER node` |
| Secrets out of code | `.env` + `.gitignore` + `.dockerignore` |
| Defense in depth | UFW + fail2ban + key-only SSH |
| Parameterized query | `$1, $2` กัน SQL injection |
| Escape output | `textContent` กัน XSS |
| Non-root container | `USER node` |
| Minimal image | Alpine + multi-stage |
| Graceful shutdown | SIGTERM + close pool |
