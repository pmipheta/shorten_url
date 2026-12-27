# 02 — Concepts

Explains the "why" behind everything done in this project.

---

## 1. What is a VPS

**VPS (Virtual Private Server)** = a virtual server that we rent and fully control.

| | Shared Hosting | VPS |
|---|---|---|
| Control | Limited (hPanel only) | Full (root) |
| Install anything | ❌ | ✅ |
| Docker | ❌ | ✅ |
| Price | Low | Moderate |

**This project needs a VPS** because it runs Docker, manages host ports, and routes traffic through the existing Traefik reverse proxy.

---

## 2. SSH and SSH Keys

**SSH** = an encrypted protocol for logging into a remote machine.

```bash
ssh user@IP        # syntax: ssh <username>@<host>
```

### Password vs Key

| | Password | SSH Key |
|---|---|---|
| Guessable | ✅ dictionary attack | ❌ (ed25519 = 256-bit) |
| Must type every time | ✅ | ❌ |
| Security | Moderate | Very high |

**Principles:**
- The **private key** stays on your machine (`~/.ssh/id_ed25519`) — **never give it to anyone**
- The **public key** goes on the server (`~/.ssh/authorized_keys`) — safe to share

At login, the server challenges you to prove you hold the private key matching the public key.

---

## 3. Users, sudo, groups

### Why not use root

| Reason | Explanation |
|---|---|
| A typo can break the machine | root has no guardrails |
| Top attack target | Every bot guesses `root` |
| No audit trail | With direct root use, you can't tell who did what |
| Least privilege | Daily work doesn't need elevated privileges |

### `usermod -aG sudo deployer`

- `-a` = **append** (adds to existing groups instead of replacing them)
- `-G` = supplementary groups
- `sudo` = the group allowed to use `sudo`

> Using `-G` alone **replaces** all existing groups → you lose access.

### sudo vs su

```bash
sudo -i        # open a root shell (recommended)
sudo -s        # root shell but keeps the existing environment
sudo su -      # same as sudo -i
su             # ❌ requires the root password (locked on Ubuntu)
sudo command   # run a single command
```

### The docker group

Being in the `docker` group ≈ root privileges (it grants access to docker.sock).
After `usermod -aG docker $USER`, you must run `newgrp docker` or log in again.

---

## 4. sshd_config — closing dangerous doors

```
PermitRootLogin no          # forbid root login by any method
PasswordAuthentication no   # forbid passwords; keys only
PubkeyAuthentication yes    # enable key auth
```

**SSH is not disabled** — it still runs, only the rules change.

| Action | SSH still running | Can you log in |
|---|---|---|
| `systemctl stop ssh` | ❌ | ❌ Nobody |
| Edit sshd_config | ✅ | ✅ Only with an allowed key + user |

⚠️ Newer Ubuntu releases include `/etc/ssh/sshd_config.d/*.conf` files that can override settings → check those too.

---

## 5. UFW (Firewall)

**Concept: whitelist** — block everything first, then open only what's needed.

| Command | Meaning |
|---|---|
| `default deny incoming` | Incoming traffic with no matching rule is blocked |
| `default allow outgoing` | Outgoing traffic is allowed (apt, docker pull, APIs) |
| `allow 22/tcp` | Open SSH |
| `allow 80/tcp` | HTTP (ACME challenge + redirect) |
| `allow 443/tcp` | HTTPS |
| `enable` | Start enforcing the rules |

**Key points:**
- `ufw default ...` is a **policy**, not a **rule** → it does not show up in `ufw show added`
- View policies: `grep DEFAULT_ /etc/default/ufw`
- UFW is **stateful** — responses to connections we initiated are allowed automatically

### 🐳 Docker ignores UFW!

Docker writes its own iptables rules → `ports: "3001:3001"` exposes the port to the internet even when UFW denies it.

Fixes:
- Don't publish the port; let the reverse proxy reach it over the Docker network
- Or bind to `127.0.0.1:3001:3001`
- Or use `ufw-docker`

---

## 6. fail2ban

Watches logs (`/var/log/auth.log`) and bans IPs that repeatedly fail logins.

```bash
sudo fail2ban-client status
sudo fail2ban-client status sshd
```

- Ubuntu default: the `sshd` jail is already enabled
- Default `bantime` is 10 minutes, `maxretry` is 5

> `fail2ban-client` needs `sudo` because it talks to a root-only socket.

---

## 7. Swap

Disk space used as extra RAM.

```
RAM = desktop
Swap = drawer (unused items are moved there temporarily)
```

- Much slower than RAM → not a fix for low RAM, but a **safety net against crashes**
- Useful during Docker builds or temporary heavy queries

### Commands

```bash
fallocate -l 2G /swapfile   # create the file
chmod 600 /swapfile         # root only
mkswap /swapfile            # format
swapon /swapfile            # enable
# fstab = enable on every boot
```

### swappiness

```
60 = swap aggressively (default)
10 = prefer RAM, suited to a VPS with enough RAM
```

### Watch out
- `Text file busy` = swap is already active
- `tee -a` must include `-a`

---

## 8. Docker

### Image vs Container

```
Image     = template (read-only)
Container = running instance (writable)
```

- Images come from Docker Hub or are built from a Dockerfile
- Multiple containers can be created from the same image

### Volumes

Persistent storage outside the container.

| Type | Example | Best for |
|---|---|---|
| named volume | `pgdata:/var/lib/postgresql/data` | databases |
| bind mount | `./config:/app/config` | config files |

Named volumes are stored at `/var/lib/docker/volumes/<project>_<name>/_data`.

### Networks

Containers on the same network can reach each other by **service name**.
For example, the app connects to the database using hostname `db` (not `localhost`).

### Basic commands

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

Defines multiple services in a single YAML file.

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

### Key points

| Key | What it does |
|---|---|
| `restart: unless-stopped` | Restarts on failure or reboot |
| `healthcheck` | Verifies the service is actually ready |
| `depends_on.condition` | Waits for a dependency to become healthy |
| `env_file` | Loads variables from `.env` |
| `$$` | Escapes `$` in Compose |

### Commands

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f app
docker compose restart app
docker compose down          # data is preserved
docker compose down -v       # ⚠️ also deletes volumes
```

---

## 10. Reverse Proxy (Traefik)

**Role:** accepts traffic on ports 80/443 and forwards it to containers inside.

```
Internet → Traefik:443 → app:3000
```

**Why it's needed:**
- Containers should not expose ports directly to the outside
- TLS is managed in one place
- Multiple services can share 80/443 (routed by domain)

### Traefik is configured through labels

Traefik reads container labels from the Docker socket and creates routers/services automatically:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`) && !PathPrefix(`/metrics`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

| Term | Meaning |
|---|---|
| EntryPoint | Traffic entry port (`web`=80, `websecure`=443) |
| Router | Rule deciding which requests go to which service |
| Service | Destination + internal container port |
| CertResolver | Certificate-issuance configuration (e.g. `letsencrypt`) |

**Static vs dynamic config:** entrypoints and certresolvers are set when Traefik starts (static), while routers/services come from labels (dynamic — changes take effect immediately).

### If using Nginx (alternative)

```nginx
location / {
    proxy_pass http://app:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

`X-Forwarded-Proto` tells the app the request came in over HTTPS (Express must also set `trust proxy`).

---

## 11. Let's Encrypt / ACME

Free SSL certificates, valid for 90 days, renewed automatically.

**HTTP-01 challenge:** the Let's Encrypt server requests `http://domain/.well-known/acme-challenge/...` on port 80
→ **so port 80 must always remain open**

**ACME** is the protocol used to request certificates automatically (Let's Encrypt is a CA that supports ACME).
A **CertResolver** is a named ACME configuration in Traefik, such as `letsencrypt`.

In this project, Traefik requests and renews certificates whenever a router references `tls.certresolver`.
No certbot and no renewal cron job are needed.

If using Nginx + Certbot (alternative):

```bash
certbot certonly --webroot -w /var/www/certbot -d s.example.com
certbot renew --dry-run
```

---

## 12. Monitoring

**Uptime Kuma** periodically checks whether a service responds and sends alerts.

- Interval: 60s
- Target: `/health`
- Notifications via Discord/Telegram/Email

**Why it matters:** learn about problems before users do.

**A good health check** verifies real dependencies (DB), not just returning ok.

---

## 13. Backup & Restore

```bash
pg_dump | gzip > backup.sql.gz
```

**Golden rule:** a backup that has never been restore-tested is **not a backup**.

```bash
gunzip -c backup.sql.gz | psql ...
```

**Offsite:** keep a copy elsewhere too (rclone → cloud) so losing the VPS doesn't lose both.

---

## 14. CI/CD

```
git push → GitHub Actions CI → build + push image to GHCR
         → self-hosted runner on VPS → sync checkout + docker compose pull/up
```

**Why:** automated deploys, fewer human errors, and a skill companies expect.

**Secrets** live in GitHub, not in the code.

---

## 15. Security principles applied in this project

| Principle | How it's applied |
|---|---|
| Least privilege | Regular user + sudo, app container runs as `USER node` |
| Secrets out of code | `.env` + `.gitignore` + `.dockerignore` |
| Defense in depth | UFW + fail2ban + key-only SSH |
| Parameterized queries | `$1, $2` prevent SQL injection |
| Escape output | `textContent` prevents XSS |
| Non-root app container | `USER node` in the app Dockerfile |
| Minimal image | Alpine + multi-stage |
| Graceful shutdown | SIGTERM + close pool |
