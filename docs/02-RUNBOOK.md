# 02 — RUNBOOK: From zero to deployed

> This is the actual sequence of operations (follow it step by step).
> Commands that modify the host are shown with `sudo`; Docker and `crontab` commands run as `deployer`.

---

# Phase 0 — Preparation (30 minutes)

## Prerequisites

- Ubuntu 24.04 LTS VPS (2GB RAM or more)
- A domain (if you want HTTPS)
- An SSH key on your own machine

## Steps

### 0.1 Generate an SSH key (on your own machine)

```bash
ssh-keygen -t ed25519 -C "my-vps"
# Produces ~/.ssh/id_ed25519 (private) and id_ed25519.pub (public)
```

### 0.2 Add the public key to the VPS

- Hostinger provides a field for an SSH key when creating the VPS
- Or log in with a password and add the key afterward

### 0.3 Configure DNS

At your domain provider, create an **A record**:

```
s.example.com  →  VPS IP
```

Wait 5–30 minutes for propagation.

## ✅ Check
```bash
ssh root@YOUR_VPS_IP      # connects without asking for a password
```

---

# Phase 1 — Hardening (45 minutes)

## 1.1 Update the system

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git ufw fail2ban unzip
```

**Why:** `apt update` refreshes the package index / `apt upgrade` installs the updates (closes vulnerabilities).

## 1.2 Create a new user

```bash
sudo adduser deployer
sudo usermod -aG sudo deployer
sudo rsync --archive --chown=deployer:deployer ~/.ssh /home/deployer
```

**Why:** don't use root for day-to-day work (least privilege + audit logging).
`-a` = append (required, otherwise existing groups are lost).

## 1.3 Disable root login + password login

```bash
sudo nano /etc/ssh/sshd_config
```

Change to:
```
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
```

```bash
sudo sshd -t              # check syntax
sudo systemctl restart ssh
```

> ⚠️ Keep a second terminal open before doing this, and have the VPS console ready for recovery.
> ⚠️ Check `/etc/ssh/sshd_config.d/*.conf` as well — those files may override these values.

**Check:**
```bash
sudo sshd -T | grep -E 'permitrootlogin|passwordauthentication'
ssh deployer@IP     # ✅ must succeed
ssh root@IP         # ❌ must be denied
```

## 1.4 Firewall (UFW)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH        # ⭐ must come before enable
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status verbose
```

> ⚠️ `ufw default ...` does not appear in `ufw show added` (it is a policy, not a rule).
> View policies with `sudo grep DEFAULT_ /etc/default/ufw`.

## 1.5 fail2ban

```bash
sudo systemctl enable --now fail2ban
sudo fail2ban-client status
sudo fail2ban-client status sshd
```

**Why:** ban IPs that repeatedly fail password guesses (reduces brute-force attacks).

## 1.6 Swap

```bash
# Check first whether swap already exists (important! skip if it does)
sudo swapon --show
free -h

# If none exists yet
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Prefer RAM first (optional)
echo 'vm.swappiness=10' | sudo tee -a /etc/sysctl.conf
sudo sysctl -p
```

> ⚠️ `fallocate: Text file busy` means **swap is already active**; no need to recreate it.
> `tee -a` must include `-a` (using `>` would erase all of fstab → the machine will not boot).

## ✅ Phase 1 check

```bash
whoami                    # deployer
groups                    # includes sudo, docker
sudo ufw status           # active
systemctl is-active fail2ban   # active
free -h                   # shows Swap
grep swap /etc/fstab      # contains the swap line
```

---

# Phase 2 — Install Docker (15 minutes)

```bash
# Official method (reading the script before running it is recommended)
curl -fsSL https://get.docker.com -o get-docker.sh
less get-docker.sh
sudo sh get-docker.sh

# Allow using docker without sudo
sudo usermod -aG docker $USER
newgrp docker            # or log out and back in

# Verify
docker --version
docker compose version
docker run --rm hello-world
```

**Why:** `docker compose` is the core — it manages every service from a single file.

> If you get `permission denied ... docker.sock` → run `newgrp docker` or log in again.

## ✅ Phase 2 check

```bash
docker --version              # Docker version ...
docker compose version        # Docker Compose version v2+ ...
docker run --rm hello-world   # Hello from Docker!
groups | grep docker          # contains docker
```

---

# Phase 3 — Write the app (done)

The code is already in this repo; no need to rewrite it.

```
app/server.js       ← Express + pg + redis + web page
app/package.json
Dockerfile          ← multi-stage + USER node
```

Test the build (on the VPS or any machine with Docker):

```bash
cd /opt/shorten_url
docker build -t shorten-app .
docker images | grep shorten
```

## ✅ Phase 3 check

```bash
docker build -t shorten-app .     # succeeds
```

---

# Phase 4 — Deploy on the VPS

## 4.1 Prepare the directory + clone

```bash
sudo mkdir -p /opt/shorten_url
sudo chown -R deployer:deployer /opt/shorten_url

# Private repo — read access is required (deploy key or token)
git clone https://github.com/pmipheta/shorten_url.git /opt/shorten_url
cd /opt/shorten_url
```

## 4.2 Create .env

```bash
cp .env.example .env
nano .env
```

Enter the real values (the password must match in both places):

```env
POSTGRES_USER=shorten
POSTGRES_PASSWORD=CHANGE_ME
POSTGRES_DB=shorten
IMAGE_TAG=latest
DATABASE_URL=postgres://shorten:CHANGE_ME@db:5432/shorten
REDIS_URL=redis://redis:6379
PORT=3000
APP_URL=
TZ=Asia/Bangkok
```

Generate a strong password:
```bash
openssl rand -base64 32
```

## 4.3 Reverse proxy (Traefik)

Traefik on this VPS already occupies 80/443, so **use Traefik as the reverse proxy**.
`docker-compose.yml` already has the labels configured (no nginx/certbot needed).

The actual Traefik configuration is documented in [`06-VPS-STATE.md`](06-VPS-STATE.md), section 8.

## 4.4 Start

The VPS runs the image built by CI; it does not build locally. Log in to GHCR before the first pull (see [README.md](../README.md#deploy-on-the-vps)).

```bash
docker compose pull app
docker compose up -d --no-build --remove-orphans
docker compose ps
docker compose logs -f app
```

## ✅ Phase 4 check

```bash
docker compose ps                    # app/db/redis Up (db healthy)
curl -s localhost:3000/health        # direct check on the host
```

Test the API:
```bash
curl -s -X POST http://localhost:3000/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.google.com"}'
```

---

# Phase 5 — Domain + Reverse proxy

Uses the existing Traefik on the VPS — configured through labels in `docker-compose.yml`:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`) && !PathPrefix(`/metrics`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

Requirements:
1. DNS points to the VPS (this domain is already a wildcard)
2. Traefik can see Docker (normally already true — if not, run `docker restart traefik-traefik-1`)
3. The router name does not collide with existing ones (`gitea`, `uptime`, ...)

## ✅ Phase 5 check

```bash
curl -sI https://shorten.srv1971066.hstgr.cloud/health
docker logs traefik-traefik-1 --tail 30
```

---

# Phase 6 — HTTPS (Traefik + Let's Encrypt)

No certbot required — Traefik requests the certificate itself when a router has
`tls.certresolver=letsencrypt`.

```bash
# The first issuance may take 10–60 seconds
curl -sI https://shorten.srv1971066.hstgr.cloud/health

# Check certificate validity
echo | openssl s_client -connect shorten.srv1971066.hstgr.cloud:443 \
  -servername shorten.srv1971066.hstgr.cloud 2>/dev/null \
  | openssl x509 -noout -dates
```

## ✅ Phase 6 check

```bash
curl -I https://shorten.srv1971066.hstgr.cloud   # 200 + no warning
curl -I http://shorten.srv1971066.hstgr.cloud    # 301 → https
```

---

# Phase 7 — Monitoring (Uptime Kuma)

**This VPS already has Kuma** (`homelab-uptime-kuma`) — do not run a new instance.

Access: `https://uptime.srv1971066.hstgr.cloud`
(Kuma's port 3001 is container-internal and not published on the host, so a tunnel to host `127.0.0.1:3001` does not reach it)

Create a monitor:
- Type: `HTTP(s)`
- Friendly Name: `shorten.url`
- URL: `https://shorten.srv1971066.hstgr.cloud/health`
- Interval: 60s
- Accepted codes: `200-299`
- Keyword (optional): `"status":"ok"`
- Notification: Discord / Telegram / Email

## ✅ Check

```bash
docker compose stop app
```

Wait 1–2 minutes for Kuma to alert, then bring the app back:

```bash
docker compose start app
```

---

# Phase 8 — Backup

```bash
sudo mkdir -p /opt/backups/shorten_url
sudo chown -R deployer:deployer /opt/backups

chmod +x /opt/shorten_url/scripts/backup.sh
/opt/shorten_url/scripts/backup.sh
ls -lh /opt/backups/shorten_url/
```

Set up cron (assuming the VPS uses `Asia/Bangkok`):

```bash
crontab -e
# Add:
0 3 * * * /opt/shorten_url/scripts/backup.sh >> /home/deployer/shorten-backup.log 2>&1
```

> If the VPS is on UTC, use `0 20 * * *` (= 3 AM Thailand time).
> Check the timezone with `timedatectl`.

## Restore test (mandatory)

```bash
cd /opt/shorten_url
F=$(ls -t /opt/backups/shorten_url/db-*.sql.gz | head -1)

docker compose exec -T db dropdb -U shorten --if-exists restore_test
docker compose exec -T db createdb -U shorten restore_test
gunzip -c "$F" | docker compose exec -T db psql -U shorten -d restore_test
docker compose exec -T db psql -U shorten -d restore_test -c 'select count(*) from links;'
docker compose exec -T db dropdb -U shorten restore_test
```

**Offsite (recommended):**

```bash
curl https://rclone.org/install.sh | sudo bash
rclone config            # configure the remote
rclone copy /opt/backups/shorten_url remote:shorten-backups
```

## ✅ Phase 8 check

```bash
ls -lh /opt/backups/shorten_url/
crontab -l
tail -n 5 /home/deployer/shorten-backup.log
```

---

# Phase 9 — CI/CD (GitHub Actions + runner + GHCR)

> **Update:** SSH deploy is no longer used — it has been replaced by a self-hosted runner
> (`~/actions-runner-shorten`, documented as `vps-shorten`) that pulls images from GHCR.
> Both workflows use the generic `self-hosted` label, so any eligible self-hosted runner on this repository can pick up the job.

```
push main
 ├─ CI (ubuntu-latest)
 │   ├─ npm ci + node --check + npm test
 │   ├─ docker build
 │   └─ push ghcr.io/pmipheta/shorten-url:sha-<commit> + :latest
 └─ Deploy (self-hosted runner on the VPS)
     ├─ sync full checkout (minus .git/node_modules) → /opt/shorten_url
     ├─ docker login ghcr.io (automatic GITHUB_TOKEN)
     ├─ IMAGE_TAG=sha-<commit> written to .env
     ├─ docker compose pull app
     ├─ docker compose up -d --no-build --remove-orphans
     └─ HTTPS smoke test
```

## 9.1 Required secrets

**None** — uses the `GITHUB_TOKEN` that GitHub generates automatically.

The old secrets `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` **have been removed** and are no longer needed.

## 9.2 Runner on the VPS

```bash
# Check status
pgrep -af actions-runner-shorten

# View logs
tail -f ~/actions-runner-shorten/runner.log

# Restart
pkill -f actions-runner-shorten
cd ~/actions-runner-shorten && setsid nohup ./run.sh >> runner.log 2>&1 &
```

## 9.3 Rollback

Actions → **Rollback** → Run workflow → enter the tag (`sha-<full-sha>`)

Or on the VPS:

```bash
cd /opt/shorten_url
sed -i 's|^IMAGE_TAG=.*|IMAGE_TAG=sha-<previous-commit>|' .env
docker compose pull app && docker compose up -d --no-build
```

## ✅ Phase 9 check

```bash
# On the VPS
cd /opt/shorten_url && cat .deployed-sha
docker inspect --format '{{.Config.Image}}' shorten-app-1
curl -sI https://shorten.srv1971066.hstgr.cloud/health
```

---

# Phase 10 — Polish

## Security headers via Traefik middleware (optional)

Add labels to the `app` service:

```yaml
labels:
  - "traefik.http.middlewares.sec.headers.framedeny=true"
  - "traefik.http.middlewares.sec.headers.contenttypenosniff=true"
  - "traefik.http.middlewares.sec.headers.referrerpolicy=strict-origin-when-cross-origin"
  - "traefik.http.routers.shorten.middlewares=sec@docker"
```

If using Nginx (alternative):

```nginx
add_header X-Frame-Options "SAMEORIGIN" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
```

## README requirements
- Architecture diagram
- Screenshots: HTTPS site, Uptime Kuma, green Actions
- Deploy / restore instructions
- Trade-offs chosen
- Real numbers: uptime, deploy time, Lighthouse

## Keep the system updated

```bash
sudo apt update && sudo apt upgrade -y
sudo reboot   # if there is a kernel update
```

---

# Overall timeline

| Phase | Time |
|---|---|
| 0 | 30 minutes |
| 1 | 45 minutes |
| 2 | 15 minutes |
| 3 | 1–2 hours |
| 4 | 30 minutes |
| 5–6 | 1 hour |
| 7 | 30 minutes |
| 8 | 45 minutes |
| 9 | 1 hour |
| 10 | 1–2 hours |
| **Total** | **~1–2 days** |

---

# Combined checklist

```
Phase 0
[ ] Ubuntu VPS created
[ ] SSH key added
[ ] DNS points to the IP

Phase 1
[ ] apt upgrade
[ ] deployer user + sudo
[ ] SSH key copied to deployer
[ ] Root login + password login disabled
[ ] UFW: deny incoming, allow 22/80/443, enable
[ ] fail2ban active
[ ] Swap present + fstab entry

Phase 2
[ ] docker --version
[ ] docker compose version
[ ] hello-world passes

Phase 3
[ ] docker build passes

Phase 4
[ ] Repo cloned
[ ] .env created
[ ] compose up passes
[ ] /health = ok
[ ] POST /shorten passes

Phase 5
[ ] Domain points to the VPS
[ ] Reverse proxy works

Phase 6
[ ] HTTPS works
[ ] Traefik-issued certificate is valid (no certbot renewal dry-run needed)

Phase 7
[ ] /health monitored
[ ] Alerts work

Phase 8
[ ] Backup runs
[ ] Restore tested
[ ] Cron configured

Phase 9
[ ] Self-hosted runner registered
[ ] GITHUB_TOKEN can push/pull GHCR images
[ ] push → auto deploy

Phase 10
[ ] README complete
[ ] Screenshots complete
```
