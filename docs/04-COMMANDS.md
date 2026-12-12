# 04 — ชีตคำสั่ง (Command Reference)

> ทุกคำสั่งที่แตะระบบ ต้องนำหน้าด้วย `sudo`

---

## apt — จัดการแพ็กเกจ

```bash
sudo apt update                     # รีเฟรชสารบัญแพ็กเกจ (ไม่ติดตั้ง)
sudo apt upgrade -y                 # อัปเกรดของที่มีอยู่
sudo apt install -y curl git ufw    # ติดตั้ง
sudo apt remove <pkg>               # ลบ
sudo apt autoremove                 # ลบ dependency ที่ไม่ใช้
apt list --installed | grep nginx   # ดูว่าลงอะไรไว้
```

| flag | ความหมาย |
|---|---|
| `-y` | ตอบ yes อัตโนมัติ |

> `apt update` ≠ `apt upgrade` — ตัวแรกอัปเดตสารบัญ ตัวหลังติดตั้งจริง
> ต้อง `update` ก่อน `install` เสมอ

---

## user / group

```bash
adduser deployer                       # สร้าง user + home + รหัส
usermod -aG sudo deployer              # เพิ่มเข้า group sudo (ต้องมี -a)
usermod -aG docker $USER               # เพิ่มเข้า group docker
groups                                 # ดู group ของตัวเอง
id                                     # ดู uid/gid
whoami                                 # ดูชื่อ user
passwd                                 # เปลี่ยนรหัสตัวเอง
sudo passwd root                       # ตั้งรหัส root (ไม่แนะนำ)
sudo passwd -l root                    # ล็อก root
```

**จำ:** `-aG` เสมอ ถ้าไม่อยากให้ group เดิมหาย

---

## sudo

```bash
sudo command        # รันคำสั่งเดียวด้วยสิทธิ์ root
sudo -i             # เปิด root shell (login shell) ⭐
sudo -s             # เปิด root shell (env เดิม)
sudo su -           # เหมือน sudo -i
sudo -l             # ดูว่าตัวเองใช้ sudo อะไรได้
exit                # ออกจาก root shell
```

---

## SSH

```bash
ssh deployer@IP                        # เชื่อมต่อ
ssh -i ~/.ssh/key deployer@IP          # ระบุ key
ssh-keygen -t ed25519 -C "note"        # สร้าง key
ssh-copy-id deployer@IP                # คัดลอก public key
ssh -L 3001:127.0.0.1:3001 user@IP     # port forwarding (tunnel)
ssh -t deployer@IP "sudo -i"           # ขอ root shell ทางเดียว
scp -r ./folder deployer@IP:/path      # คัดลอกโฟลเดอร์
rsync -avz --exclude node_modules ./ user@IP:/path
```

### ไฟล์ config

```bash
sudo nano /etc/ssh/sshd_config
sudo sshd -t                                    # เช็ค syntax
sudo systemctl restart ssh
sudo sshd -T | grep permitrootlogin             # ดูค่าที่มีผลจริง
cat ~/.ssh/authorized_keys                      # ดู public key ที่อนุญาต
```

---

## UFW

```bash
sudo ufw status                    # ดูสถานะ
sudo ufw status verbose            # + policy + logging
sudo ufw status numbered           # + เลขลำดับ
sudo ufw show added                # ดู rule ที่เพิ่ม (ไม่รวม policy)
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 8080/tcp
sudo ufw limit OpenSSH             # จำกัด rate
sudo ufw delete allow 8080/tcp
sudo ufw --force enable
sudo ufw disable
sudo ufw reset                     # ⚠️ ล้างทั้งหมด
sudo ufw app list
sudo ufw app info OpenSSH
```

**เช็ค default policy ตอน inactive:**
```bash
sudo grep -E 'DEFAULT_(INPUT|OUTPUT)_POLICY' /etc/default/ufw
```

**เช็คว่าพอร์ตอะไรเปิดจริง:**
```bash
sudo ss -tulpn
sudo ss -tulpn | grep -E ':(80|443|3000|3001)\b'
```

---

## fail2ban

```bash
sudo systemctl status fail2ban
sudo systemctl enable --now fail2ban
sudo fail2ban-client status
sudo fail2ban-client status sshd
sudo fail2ban-client get sshd maxretry
sudo fail2ban-client get sshd bantime
sudo fail2ban-client set sshd unbanip 1.2.3.4
sudo journalctl -u fail2ban -n 50 --no-pager
```

---

## Swap

```bash
sudo swapon --show                 # ดู swap ที่เปิด
free -h                            # ดู RAM + swap
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
sudo swapoff /swapfile
cat /proc/sys/vm/swappiness
echo 'vm.swappiness=10' | sudo tee -a /etc/sysctl.conf
sudo sysctl -p
grep swap /etc/fstab
```

---

## systemd / service

```bash
sudo systemctl status <svc>
sudo systemctl start <svc>
sudo systemctl stop <svc>
sudo systemctl restart <svc>
sudo systemctl reload <svc>
sudo systemctl enable <svc>            # เริ่มตอน boot
sudo systemctl enable --now <svc>      # enable + start
systemctl is-active <svc>
systemctl list-units --type=service --state=running
sudo journalctl -u <svc> -n 50 --no-pager
sudo journalctl -u <svc> -f
```

---

## Docker

```bash
docker --version
docker info
docker pull nginx:alpine
docker images
docker image ls
docker image prune -f
docker ps
docker ps -a
docker logs -f <name>
docker logs --tail=100 <name>
docker exec -it <name> sh
docker run --rm -p 8080:80 nginx:alpine
docker stop <name>
docker rm <name>
docker stats
docker system df
docker system prune -f
```

### Volume

```bash
docker volume ls
docker volume inspect shorten_pgdata
docker volume rm <name>
sudo du -sh /var/lib/docker/volumes/<name>/_data
```

### Network

```bash
docker network ls
docker network inspect <name>
docker inspect <container> --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}'
```

### ดู labels

```bash
docker inspect <container> --format '{{json .Config.Labels}}'
```

---

## Docker Compose

```bash
docker compose version
docker compose config                 # ตรวจ syntax
docker compose up -d
docker compose up -d --build
docker compose up -d --force-recreate
docker compose ps
docker compose logs -f app
docker compose logs --tail=100 app
docker compose restart app
docker compose stop
docker compose start
docker compose down                   # ข้อมูลอยู่
docker compose down -v                # ⚠️ ลบ volume
docker compose exec app sh
docker compose exec db psql -U shorten -d shorten

# Traefik (อยู่นอก compose นี้)
docker logs traefik-traefik-1 --tail 50
docker restart traefik-traefik-1
curl -sI https://shorten.srv1971066.hstgr.cloud/health
```

---

## PostgreSQL (ใน container)

```bash
docker compose exec db psql -U shorten -d shorten

# ใน psql
\dt                     # ดูตาราง
\d links                # โครงสร้างตาราง
SELECT * FROM links;
SELECT count(*) FROM links;
\q
```

### Backup / Restore

```bash
# dump
docker compose exec -T db pg_dump -U shorten -d shorten | gzip > backup.sql.gz

# restore
gunzip -c backup.sql.gz | docker compose exec -T db psql -U shorten -d shorten

# ดูขนาด
ls -lh backup.sql.gz
```

---

## Redis

```bash
docker compose exec redis redis-cli
docker compose exec redis redis-cli ping
docker compose exec redis redis-cli keys '*'
docker compose exec redis redis-cli get <code>
docker compose exec redis redis-cli info stats
```

---

## Traefik

```bash
docker logs traefik-traefik-1 --tail 50
docker restart traefik-traefik-1
docker inspect traefik-traefik-1 --format '{{json .Config.Cmd}}'
docker inspect shorten-app-1 --format '{{json .Config.Labels}}'
curl -sI https://shorten.srv1971066.hstgr.cloud/health
```

## Backup / cron

```bash
/opt/shorten_url/scripts/backup.sh
ls -lh /opt/backups/shorten_url/
crontab -l
crontab -e
tail -f /home/deployer/shorten-backup.log
```

---

## Git

```bash
git init
git status
git add .
git diff --cached
git commit -m "message"
git branch -M main
git remote add origin <url>
git push -u origin main
git pull
git log --oneline -5
git ls-files | grep .env          # ตรวจว่า .env ไม่ถูก track
git check-ignore -v .env
```

---

## ตรวจสุขภาพเครื่อง (one-liner)

```bash
echo "host: $(hostname)"; echo "user: $(whoami)"; echo "uptime: $(uptime -p)"
free -h; df -h /; sudo ufw status | head -1
docker --version; docker compose version
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
```

---

## ตรวจสถานะโปรเจกต์

```bash
cd /opt/shorten_url
docker compose ps
curl -s localhost:8080/health
docker compose logs --tail=50 app
```

---

## คำสั่งที่ห้ามใช้บน production

| คำสั่ง | อันตราย |
|---|---|
| `docker compose down -v` | ลบ database ทั้งหมด |
| `sudo ufw reset` | ล้าง firewall ทั้งหมด |
| `sudo rm -rf /` | ลบทั้งเครื่อง |
| `usermod -G docker user` | แทนที่ group เดิม (ต้อง `-aG`) |
| `echo ... > /etc/fstab` | ลบ fstab (ต้อง `>>` หรือ `tee -a`) |
