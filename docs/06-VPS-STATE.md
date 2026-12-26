# 06 — Actual VPS State + Deployment Options

> Snapshot as of 2026-12-11 (from real command output on host `srv1971066`)

---

## 1. Machine information

| Item | Value |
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

> This machine has 8GB of RAM — memory is not a major concern.

---

## 2. Running containers (pre-existing, not ours)

| Name | Image | Published ports |
|---|---|---|
| `traefik-traefik-1` | traefik:latest | **0.0.0.0:80, 0.0.0.0:443** |
| `hermes-dashboard-route` | traefik:latest | - |
| `homelab-gitea` | gitea/gitea:1 | `0.0.0.0:2222->22` (3000 internal) |
| `homelab-uptime-kuma` | louislam/uptime-kuma:1 | 3001 internal |
| `finance-app` | prince-finance:latest | 8000 internal |
| `finance-telegram` | prince-finance:latest | 8000 internal |
| `hermes-workspace-furg-hermes-workspace-1` | ghcr.io/... | - |
| `hermes-workspace-furg-hermes-agent-1` | nousresearch/... | `0.0.0.0:32768->3000` |

---

## 3. Ports already reserved on the host

```bash
$ sudo ss -tulpn | grep -E ':(80|443|3000|3001)\b'
tcp LISTEN *:80   users:(("traefik",pid=1343))
tcp LISTEN *:443  users:(("traefik",pid=1343))
```

| Port | Status | Held by |
|---|---|---|
| **80** | 🔴 Reserved | Traefik |
| **443** | 🔴 Reserved | Traefik |
| 3000 | 🟢 Free (gitea uses it internally only) | - |
| 3001 | 🟢 Free (kuma uses it internally only) | - |

**Conclusion:** our Nginx **cannot bind 80/443** → a plain `docker compose up` will fail.

```
Error: Bind for 0.0.0.0:80 failed: port is already allocated
```

> ⚠️ **Never stop Traefik** — gitea / uptime-kuma / finance / hermes all depend on it.

---

## 4. Two options

> **Update (2026-12-12): Option 2 was chosen** — this section is kept as a decision record.
> See **section 8** for the actual inspection results and the configuration in use.

### Option 1: Fast — Nginx on port 8080

**Pros:** no changes to existing services, done in 10 minutes.
**Cons:** no HTTPS, no domain.

**Edit `docker-compose.yml`:**

```yaml
  nginx:
    image: nginx:alpine
    restart: unless-stopped
    ports:
      - "8080:80"          # ← changed from 80:80 / 443:443
    volumes:
      - ./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on:
      - app
    networks:
      - web
```

**Remove the entire `certbot` service** (no port 80 for ACME).

**Remove the `uptime-kuma` service** or change it to:
```yaml
    ports:
      - "127.0.0.1:3002:3001"
```
(because `homelab-uptime-kuma` already exists)

**Run:**
```bash
sudo ufw allow 8080/tcp
docker compose up -d --build
docker compose ps
curl -s localhost:8080/health
```

Open: `http://YOUR_VPS_IP:8080`

---

### Option 2: Correct — use the existing Traefik ⭐ Recommended

**Concept:**

```
Internet → Traefik (80/443) → app:3000
              ▲
              └─ handles SSL automatically
```

**Steps:**

1. **Remove** the `nginx` and `certbot` services from compose
2. **Connect `app` to the same network as Traefik**
3. **Add labels** so Traefik discovers it

#### 4.1 Four things to find out first

```bash
echo "===== 1. traefik networks ====="
docker inspect traefik-traefik-1 --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}'

echo "===== 2. all networks ====="
docker network ls

echo "===== 3. traefik command ====="
docker inspect traefik-traefik-1 --format '{{json .Config.Cmd}}'

echo "===== 4. traefik mounts (config file) ====="
docker inspect traefik-traefik-1 --format '{{json .Mounts}}'

echo "===== 5. labels of routed services ====="
docker inspect homelab-gitea --format '{{json .Config.Labels}}'
docker inspect homelab-uptime-kuma --format '{{json .Config.Labels}}'
```

#### 4.2 What to look for

| Information | Example | Used for |
|---|---|---|
| network name | `traefik_default` / `proxy` | Connecting the app to it |
| certresolver | `letsencrypt` / `myresolver` | Asking Traefik for SSL |
| entrypoint | `websecure` / `https` | Selecting port 443 |
| provider | docker | Using labels |

#### 4.3 Example compose (adjust names to match inspection output)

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
      - traefik_net        # ← actual name from inspection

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
    name: traefik_net        # ← actual name
```

#### 4.4 DNS

Create an A record `s.example.com → VPS IP`.
Traefik will request the certificate automatically on the first incoming request.

---

## 5. Monitoring

`homelab-uptime-kuma` already exists — **do not run a new instance**.

Add a monitor pointing at:
```
https://s.example.com/health
```

Open the existing Kuma UI at `https://uptime.srv1971066.hstgr.cloud` (also documented in [`02-RUNBOOK.md`](02-RUNBOOK.md#phase-7--monitoring-uptime-kuma)).
Kuma's port 3001 is container-internal and is not published on the host, so tunneling to host `127.0.0.1:3001` does not reach it.

---

## 6. Decision summary

| | Option 1 (8080) | Option 2 (Traefik) |
|---|---|---|
| Time | 10 minutes | 30–45 minutes |
| HTTPS | ❌ | ✅ |
| Domain | ❌ | ✅ |
| Affects existing services | ❌ | ❌ |
| Resume value | 🟡 | ✅ |
| Requires inspection | ❌ | ✅ |

**Recommendation:** do Option 1 first to confirm the app works, then migrate to Option 2.
Or, if you want the polished result right away → go straight to Option 2.

---

## 7. Additional caveats

| Topic | Details |
|---|---|
| Don't stop Traefik | Multiple services depend on it |
| Ports 3000/3001 | Free on the host but used internally by containers — easy to confuse |
| Disk | 72GB free is plenty (all images ~2GB) |
| RAM | 8GB is sufficient for our stack (~500MB) |
| Backups | Don't keep backups on a single machine — use rclone to cloud storage |
| Git repo | Private → the VPS needs a deploy key/token |

---

## 8. Actual inspection results (2026-12-12) — Option 2 chosen

### 8.1 Findings

| Item | Result |
|---|---|
| Traefik network | **`host`** — Traefik runs with `network_mode: host` (not attached to any bridge network) |
| Docker networks | `bridge`, `host`, `none`, `finance-app_default`, `hermes-workspace-furg_default`, `homelab_homelab` |
| EntryPoints | `web` = :80, `websecure` = :443 |
| Redirect | `web` → `websecure` (scheme https) already enabled |
| CertResolver | **`letsencrypt`**, using the HTTP-01 challenge over the `web` entrypoint |
| ACME email | `admin@srv1971066.hstgr.cloud` |
| ACME storage | volume `traefik_traefik-letsencrypt` → `/letsencrypt/acme.json` |
| Docker provider | `exposedByDefault=false` → every container must set `traefik.enable=true` itself |
| Static config | No `traefik.yml` file — configured entirely through command flags |
| Sample labels | `gitea` / `uptime` use `routers.<name>`, `entrypoints=websecure`, `tls.certresolver=letsencrypt` |

### 8.2 Why no external network is needed

Because Traefik runs in the **host network**, it can already reach every container through its Docker network IP.
(Proven by `homelab-gitea`, which is on the `homelab_homelab` network yet is routed by Traefik.)
→ Our `app` can keep its existing `web` network; no need to make it external.

### 8.3 What changed in `docker-compose.yml`

- **Removed** the `nginx` and `certbot` services (Traefik replaces them)
- **Removed** the `uptime-kuma` service (uses the existing `homelab-uptime-kuma`)
- **Added** `ports: 127.0.0.1:3000:3000` for app (for health checks/debugging via tunnel)
- **Added** labels to `app`:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`) && !PathPrefix(`/metrics`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

> Router/service names must not collide with existing ones — `shorten` was unused.

### 8.4 DNS

`shorten.srv1971066.hstgr.cloud` already resolves to the VPS (wildcard `*.srv1971066.hstgr.cloud`).
No A record needs to be added — Traefik will request the certificate on the first request.

### 8.5 Deployment steps

```bash
cd /opt/shorten_url

# Set APP_URL in .env
grep -q '^APP_URL=' .env \
  && sed -i 's|^APP_URL=.*|APP_URL=https://shorten.srv1971066.hstgr.cloud|' .env \
  || echo 'APP_URL=https://shorten.srv1971066.hstgr.cloud' >> .env

# Use the image from GHCR (no build on the VPS)
export IMAGE_TAG=latest        # or sha-<commit>
docker compose pull app
docker compose up -d --no-build --remove-orphans
docker compose ps
docker compose logs -f app
```

> Normally CI/CD handles this automatically (self-hosted runner documented as `vps-shorten`) — do it manually only for the first deploy.

> `--remove-orphans` is necessary because the new compose file removed the `nginx`/`certbot`/`uptime-kuma`
> services, so leftover containers must be cleaned up.

Verify:

```bash
curl -s localhost:3000/health
curl -sI https://shorten.srv1971066.hstgr.cloud/health
```

### 8.6 Caveats

| Topic | Details |
|---|---|
| Router name | Must not collide with other Traefik routers (`gitea`, `uptime`, ...) |
| `traefik.enable` | Forgetting it means Traefik ignores the container |
| First certificate | May take ~10–60 seconds, and port 80 must be reachable from the internet |
| Don't publish 80/443 | The app does not need to publish those ports |
| Logs | `docker logs traefik-traefik-1` shows ACME errors for more detail |

---

## 9. Post-deployment status (2026-12-12)

| Item | Value |
|---|---|
| Domain | `https://shorten.srv1971066.hstgr.cloud` |
| Containers | `shorten-app-1`, `shorten-db-1`, `shorten-redis-1` (healthy) |
| Reverse proxy | Traefik (host network, entrypoint `websecure`, resolver `letsencrypt`) |
| Certificate | Requested/renewed automatically by Traefik (ACME HTTP-01) |
| Monitoring | `homelab-uptime-kuma` → monitors `/health` every 60s |
| Backup | cron `0 3 * * *` (Asia/Bangkok), 7-day retention, restore test passed |
| CI/CD | push `main` → CI (test/build/push GHCR) → Deploy on runner `vps-shorten` (pull image + up) |
| Secrets | None — uses automatic `GITHUB_TOKEN` (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` removed) |

### Quick health check

```bash
cd /opt/shorten_url
docker compose ps
curl -s localhost:3000/health
curl -sI https://shorten.srv1971066.hstgr.cloud/health
docker logs traefik-traefik-1 --tail 30
```

### Lessons from the first incident

A Docker daemon restart caused Traefik to lose its connection to `docker.sock` (mount pointed at the old inode).
→ Symptom: HTTPS 404 + default certificate
→ Fix: `docker restart traefik-traefik-1` (see [`05-TROUBLESHOOTING.md`](05-TROUBLESHOOTING.md), item 16)
