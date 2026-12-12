# 05 — TROUBLESHOOTING: error ที่เจอจริง

ทุก error ในนี้คือของจริงที่เจอระหว่างทำโปรเจกต์

---

## 1. `ufw: ERROR: You need to be root to run this script`

**สาเหตุ:** รัน `ufw` ด้วย user ธรรมดา (deployer)

**แก้:**
```bash
sudo ufw default deny incoming
```

**ถ้า `sudo` ยังไม่ได้:**
```bash
sudo whoami
# deployer is not in the sudoers file
```

→ ต้องเพิ่ม group (login เป็น root ก่อน):
```bash
usermod -aG sudo deployer
```
แล้ว logout/login ใหม่ หรือ `newgrp sudo`

---

## 2. `ufw status` ขึ้น `Status: inactive`

**สาเหตุ:** ยังไม่ได้ `enable` — กฎถูกเก็บไว้แต่ยังไม่บังคับใช้

**แก้:**
```bash
sudo ufw show added          # ดูว่ากฎครบไหม
sudo ufw --force enable
sudo ufw status verbose
```

**ก่อน enable ต้องแน่ใจว่า allow OpenSSH แล้ว** ไม่งั้นล็อกตัวเองออก

---

## 3. `ufw show added` เห็นแค่ `allow 22/tcp`

**สาเหตุ 2 อย่าง:**
1. `ufw default ...` เป็น **policy** ไม่ใช่ **rule** → ไม่แสดงใน `show added`
2. คำสั่ง `allow 80`, `allow 443` ยังไม่ได้รันสำเร็จ (อาจติด error ก่อนหน้า)

**แก้:**
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw show added          # ต้องเห็น 22, 80, 443
```

**ดู policy:**
```bash
sudo grep DEFAULT_ /etc/default/ufw
```

---

## 4. `fail2ban: Permission denied to socket`

**สาเหตุ:** รัน `fail2ban-client` โดยไม่ใช้ `sudo`
(socket `/var/run/fail2ban/fail2ban.sock` เป็นของ root)

**แก้:**
```bash
sudo fail2ban-client status
sudo fail2ban-client status sshd
```

**ถ้า service ไม่รัน:**
```bash
sudo systemctl enable --now fail2ban
sudo systemctl status fail2ban
```

---

## 5. `fallocate: fallocate failed: Text file busy`

**สาเหตุ:** `/swapfile` ถูกใช้เป็น swap อยู่แล้ว (kernel ถือไฟล์อยู่)

**แก้ — เช็คก่อน:**
```bash
sudo swapon --show
free -h
```

ถ้ามี swap อยู่แล้ว → **ไม่ต้องทำอะไร** แค่เช็ค fstab:
```bash
grep swap /etc/fstab
```

ถ้าไม่มี fstab แต่ swap ทำงาน:
```bash
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

ถ้าไฟล์ค้างแต่ swap ไม่ทำงาน:
```bash
sudo swapoff /swapfile 2>/dev/null
sudo rm -f /swapfile
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
```

ถ้า `fallocate` ยังไม่ผ่าน (filesystem ไม่รองรับ) → ใช้ `dd`:
```bash
sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=progress
```

---

## 6. Docker: `permission denied while trying to connect to the Docker daemon socket`

**สาเหตุ:** user ยังไม่อยู่ใน group `docker` หรือ session ยังไม่ refresh

**แก้:**
```bash
sudo usermod -aG docker $USER
newgrp docker
# หรือ logout/login
docker ps
```

---

## 7. `'compose' is not a docker command`

**สาเหตุ:** ไม่มี compose plugin

**แก้:**
```bash
sudo apt install -y docker-compose-plugin
docker compose version
```

> ใช้ `docker compose` (เว้นวรรค) ไม่ใช่ `docker-compose` (ขีดกลาง) ที่เลิกใช้แล้ว

---

## 8. `Error: Bind for 0.0.0.0:80 failed: port is already allocated`

**สาเหตุ:** มีอะไรจองพอร์ต 80/443 อยู่ (ในเครื่องนี้คือ **Traefik**)

**หาเจ้าของพอร์ต:**
```bash
sudo ss -tulpn | grep -E ':(80|443)\b'
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
```

**แก้ (เลือกอย่างใดอย่างหนึ่ง):**
```yaml
# ทางที่ 1: เปลี่ยนพอร์ต nginx
ports:
  - "8080:80"
```

```yaml
# ทางที่ 2: ใช้ Traefik แทน (ลบ nginx ออก + ใส่ labels)
```

ดูรายละเอียดใน [`06-VPS-STATE.md`](06-VPS-STATE.md)

> **ในโปรเจกต์นี้เลือกทางที่ 2 แล้ว** — compose ไม่มี nginx/certbot ใช้ Traefik labels แทน

---

## 9. `npm ci` fail: `package-lock.json not found`

**สาเหตุ:** ไม่มี lock file

**แก้:**
```bash
cd app
npm install --package-lock-only
# หรือ
npm install
git add package-lock.json
```

> โปรเจกต์นี้มี lock file แล้ว — ถ้า clone มาจะไม่เจอปัญหานี้

---

## 10. `^M: bad interpreter` (ตอนรัน `backup.sh`)

**สาเหตุ:** ไฟล์เป็น CRLF (Windows line ending)

**แก้:**
```bash
sed -i 's/\r$//' scripts/backup.sh
# หรือ
dos2unix scripts/backup.sh
```

**ป้องกัน:** `.gitattributes` บังคับ `*.sh text eol=lf` (มีในโปรเจกต์แล้ว)

---

## 11. `app` restart loop / `DB not ready`

**สาเหตุ:** ต่อ database ไม่ได้

**แก้:**
```bash
docker compose logs app
docker compose ps          # db healthy ไหม
docker compose exec db psql -U shorten -d shorten -c "SELECT 1"
```

**ตรวจ:**
- รหัสใน `DATABASE_URL` ตรงกับ `POSTGRES_PASSWORD` ไหม
- `POSTGRES_DB` ตรงกับ path ใน URL ไหม
- hostname ต้องเป็น `db` (ไม่ใช่ `localhost`)

---

## 12. `404 page not found` หรือ `502 Bad Gateway` จาก Traefik

**สาเหตุ:**
- `404` = Traefik ไม่เห็น router (label ไม่ครบ / provider ต่อ Docker ไม่ได้)
- `502` = เห็น router แต่ต่อ backend ไม่ได้ (container ล่ม / พอร์ตผิด)

**แก้:**
```bash
docker compose ps                              # app Up/healthy ไหม
docker compose logs app
docker inspect shorten-app-1 --format '{{json .Config.Labels}}'   # label ครบไหม
docker logs traefik-traefik-1 --tail 50        # provider error?
```

ตรวจว่า label `loadbalancer.server.port=3000` ตรงกับพอร์ตที่ app ฟัง

---

## 13. HTTPS ยังไม่ทำงาน / certificate ไม่ออก

**สาเหตุ:**
- DNS ยังไม่ชี้มา
- พอร์ต 80 ถูกบล็อก (ACME HTTP-01 ต้องใช้ 80)
- Traefik มองไม่เห็น router (label / provider)
- ชื่อ `certresolver` ใน label ไม่ตรงกับที่ตั้งใน Traefik

**แก้:**
```bash
dig +short shorten.srv1971066.hstgr.cloud   # ต้องได้ IP ของ VPS
sudo ufw status | grep -E '80|443'
docker logs traefik-traefik-1 --tail 80     # ดู ACME error
docker inspect shorten-app-1 --format '{{json .Config.Labels}}'
```

ถ้าเห็น cert default ของ Traefik แปลว่ายังไม่มีการออก cert ให้โดเมนนั้น

---

## 14. `git push` ถูกปฏิเสธ (non-fast-forward)

**สาเหตุ:** remote มี commit ที่เราไม่มี (เช่นสร้าง README ตอนสร้าง repo)

**แก้:**
```bash
git pull --rebase origin main
git push -u origin main
```

> ถ้าแน่ใจว่าจะทับของ remote: `git push --force` (ระวัง)

---

## 15. clone repo private ไม่ได้

**สาเหตุ:** ไม่มีสิทธิ์อ่าน

**แก้ — เลือก 1:**
```bash
# Personal Access Token
git clone https://USER:TOKEN@github.com/pmipheta/shorten_url.git

# Deploy key
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub   # ไปใส่ใน repo → Settings → Deploy keys
```

---

## 16. Traefik ขึ้น 404 + cert default หลัง Docker restart

**อาการ:**
- เปิด HTTPS แล้วได้ `404 page not found`
- certificate เป็นตัว default ของ Traefik (browser ไม่เชื่อถือ)
- `docker logs traefik-traefik-1` ขึ้น:

```text
Cannot connect to the Docker daemon at unix:///var/run/docker.sock
```

**สาเหตุ:** Docker daemon restart แล้วสร้าง `docker.sock` ใหม่ แต่ container Traefik ยัง mount ชี้ inode เก่า → provider มองไม่เห็น container ใดเลย (router เดิมยังอยู่จาก cache แต่ router ใหม่ไม่ถูกเพิ่ม)

**แก้:**
```bash
docker restart traefik-traefik-1
sleep 5
docker logs traefik-traefik-1 --tail 20
curl -sI https://shorten.srv1971066.hstgr.cloud/health
```

ถ้ายังไม่หาย ให้ recreate container (mount จะถูกสร้างใหม่):

```bash
cd /docker/traefik
docker compose up -d --force-recreate
```

> ⚠️ ห้าม `systemctl restart docker` เพราะจะกระทบ gitea / uptime-kuma / finance / hermes ทั้งหมด

---

## ตารางสรุป error → คำตอบสั้น

| Error | แก้ |
|---|---|
| `You need to be root` | เติม `sudo` |
| `not in the sudoers file` | `usermod -aG sudo user` + login ใหม่ |
| `Status: inactive` | `sudo ufw enable` |
| `show added` ไม่ครบ | รัน `allow 80/443` ใหม่ |
| `Permission denied to socket` (fail2ban) | เติม `sudo` |
| `Text file busy` (swap) | มี swap อยู่แล้ว |
| `docker.sock permission denied` | `newgrp docker` |
| `'compose' is not a docker command` | `apt install docker-compose-plugin` |
| `port is already allocated` | เปลี่ยนพอร์ต / ใช้ Traefik |
| `npm ci: no lock file` | `npm install --package-lock-only` |
| `^M bad interpreter` | `sed -i 's/\r$//' file.sh` |
| restart loop | ดู `logs app`, ตรวจ `.env` |
| `502 Bad Gateway` (Traefik) | app ไม่ขึ้น / พอร์ตใน label ผิด |
| `404 page not found` (Traefik) | label ไม่ครบ / provider ต่อ Docker ไม่ได้ |
| cert ไม่ออก | DNS / พอร์ต 80 / `certresolver` ชื่อผิด |
| Traefik 404 หลัง Docker restart | `docker restart traefik-traefik-1` |
| push rejected | `git pull --rebase` |
| clone private ไม่ได้ | token / deploy key |
