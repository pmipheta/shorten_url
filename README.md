# shorten.url

[![CI](https://github.com/pmipheta/shorten_url/actions/workflows/ci.yml/badge.svg)](https://github.com/pmipheta/shorten_url/actions/workflows/ci.yml)

A full-stack URL shortener — Express + PostgreSQL + Redis + Traefik + Docker Compose.
A project for practice and for the resume (self-hosted production stack).

**Container image:** `ghcr.io/pmipheta/shorten-url` (tag `sha-<commit>` / `latest`)

## 📚 Documentation

The full documentation set (concepts, commands, errors, VPS state, code walkthrough) lives in [`docs/`](docs/README.md).

| File | Contents |
|---|---|
| [docs/01-OVERVIEW.md](docs/01-OVERVIEW.md) | Overview + architecture + status |
| [docs/03-CONCEPTS.md](docs/03-CONCEPTS.md) | Fundamentals |
| [docs/04-COMMANDS.md](docs/04-COMMANDS.md) | Command cheat sheet |
| [docs/05-TROUBLESHOOTING.md](docs/05-TROUBLESHOOTING.md) | Errors + fixes |
| [docs/06-VPS-STATE.md](docs/06-VPS-STATE.md) | Actual machine state + Traefik |
| [docs/07-CODE-EXPLAINED.md](docs/07-CODE-EXPLAINED.md) | Code walkthrough |

## Architecture

```
                Internet
                   │
              ┌────▼─────┐
              │ Traefik  │  80 / 443 + Let's Encrypt (already on the VPS)
              └────┬─────┘
                   │ docker network
        ┌──────────▼──────────┐
        │      app :3000      │  Express
        └───┬─────────────┬───┘
            │             │
      ┌─────▼────┐   ┌────▼─────┐
      │ Postgres │   │  Redis   │  1-hour cache
      └──────────┘   └──────────┘

  Uptime Kuma (homelab) — existing instance at https://uptime.srv1971066.hstgr.cloud
  Traefik manages certificates automatically (no certbot in this repo)
```

## File structure

```
shorten_url/
├── app/
│   ├── package.json
│   ├── package-lock.json
│   ├── lib.js
│   ├── metrics.js
│   └── server.js
├── docs/                          ← full documentation set
├── scripts/backup.sh
├── tests/
│   ├── lib.test.js
│   └── metrics.test.js
├── .github/workflows/ci.yml      ← CI + deploy (runner + GHCR)
├── .github/workflows/rollback.yml
├── Dockerfile
├── docker-compose.yml
├── .dockerignore
├── .gitignore
├── .gitattributes
├── .env.example
├── .env              # created from .env.example (never commit)
└── README.md
```

## API

| Method | Path | Description |
|---|---|---|
| GET | `/` | Web page for shortening links |
| GET | `/health` | Health check (used by Docker / Uptime Kuma) |
| POST | `/shorten` | `{ "url": "https://..." }` → `{ "code", "short" }` |
| GET | `/:code` | Redirect to the original URL |
| GET | `/metrics` | Prometheus metrics (not routed by Traefik) |

## Run locally (Docker required)

```bash
cp .env.example .env
# Make POSTGRES_PASSWORD and DATABASE_URL match

docker compose up -d --build
docker compose ps
```

Open http://localhost:3000 (the port is bound to `127.0.0.1` only).

Test the API:

```bash
curl -s -X POST http://localhost:3000/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.google.com"}'

curl -I http://localhost:3000/<code>
```

## Initial VPS bootstrap (manual, one-time)

Use these steps to prepare a new VPS for the first time. Routine updates after bootstrap are automatic through the self-hosted CI/CD workflow described below.

```bash
# 1. On the VPS
sudo mkdir -p /opt/shorten_url
sudo chown -R deployer:deployer /opt/shorten_url

# 2. Clone the project (or rsync/scp from your own machine)
git clone <repo-url> /opt/shorten_url
cd /opt/shorten_url

# 3. Create .env
cp .env.example .env
nano .env            # set real passwords + APP_URL=https://shorten.srv1971066.hstgr.cloud

# 4. Log in to GHCR (the package is private)
echo "<PAT with packages read access>" | docker login ghcr.io -u pmipheta --password-stdin

# 5. Run the image built by CI
docker compose pull app
docker compose up -d --no-build --remove-orphans
docker compose ps
docker compose logs -f app
```

## HTTPS (Traefik + Let's Encrypt)

This repo has **no nginx/certbot** — it uses the Traefik instance already running on the VPS as the reverse proxy,
configured through labels in `docker-compose.yml`:

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.shorten.rule=Host(`shorten.srv1971066.hstgr.cloud`) && !PathPrefix(`/metrics`)"
  - "traefik.http.routers.shorten.entrypoints=websecure"
  - "traefik.http.routers.shorten.tls.certresolver=letsencrypt"
  - "traefik.http.services.shorten.loadbalancer.server.port=3000"
```

- Traefik requests the certificate automatically on the first request to the domain
- The HTTP → HTTPS redirect is already configured in Traefik (the `web` entrypoint)
- Certificates are stored in the `traefik_traefik-letsencrypt` volume and renewed automatically
- To change the domain: edit `Host(...)` in the label, then run `docker compose up -d`

Verify:

```bash
curl -sI https://shorten.srv1971066.hstgr.cloud/health
echo | openssl s_client -connect shorten.srv1971066.hstgr.cloud:443 -servername shorten.srv1971066.hstgr.cloud 2>/dev/null | openssl x509 -noout -dates
```

## Backup

```bash
chmod +x scripts/backup.sh
./scripts/backup.sh

# Schedule a cron job at 3 AM every night
crontab -e
# 0 3 * * * /opt/shorten_url/scripts/backup.sh >> /home/deployer/shorten-backup.log 2>&1
```

Test the restore (important — a backup that has never been restored is no backup):

```bash
cd /opt/shorten_url
docker compose exec -T db dropdb -U shorten --if-exists restore_test
docker compose exec -T db createdb -U shorten restore_test
gunzip -c /opt/backups/shorten_url/db-XXXX.sql.gz \
  | docker compose exec -T db psql -U shorten -d restore_test
docker compose exec -T db psql -U shorten -d restore_test -c 'select count(*) from links;'
docker compose exec -T db dropdb -U shorten restore_test
```

Restore into a throwaway database, never directly over the live one.

## Monitoring

Uses the existing `homelab-uptime-kuma` on the VPS (no new instance is run).
Open its UI at `https://uptime.srv1971066.hstgr.cloud`.
Kuma's port 3001 is internal to the container and is not published on the host, so forwarding host `127.0.0.1:3001` does not reach it.

Create a monitor pointing at `https://shorten.srv1971066.hstgr.cloud/health` every 60 seconds.

The app also exposes `/metrics` (Prometheus format) for the observability stack to scrape and graph:

```text
http_requests_total{method,route,status}
http_request_duration_seconds_bucket{...}
http_requests_in_flight
+ process/nodejs default metrics
```

`/metrics` is excluded from the Traefik router (``!PathPrefix(`/metrics`)``), so it is not exposed publicly.
It is still reachable on the VPS loopback at `http://127.0.0.1:3000/metrics` (or through an SSH tunnel) for local debugging.

## CI/CD (GitHub Actions)

No SSH key and no port 22 required — this uses a **self-hosted runner** on the VPS
(`~/actions-runner-shorten`, documented as `vps-shorten`), the same as the infra-map project.
The workflows select the generic `self-hosted` label, so any eligible self-hosted runner on this repository can pick up deploy or rollback.

```text
CI (ubuntu-latest)
 ├─ npm ci + node --check + npm test
 ├─ docker build
 └─ push → ghcr.io/pmipheta/shorten-url:sha-<commit>, :latest
        │
        ▼
Deploy (self-hosted runner on the VPS)
 ├─ fetch/reset /opt/shorten_url to origin/main; clear leftover source files
 ├─ sync full checkout (minus .git/node_modules) → /opt/shorten_url
 ├─ docker login ghcr.io
 ├─ IMAGE_TAG=sha-<commit> written to .env
 ├─ docker compose pull app
 ├─ docker compose up -d --no-build --remove-orphans
 └─ smoke test over HTTPS
```

The VPS no longer builds anything — it only runs images that CI has built and tested.

> The `VPS_HOST` / `VPS_USER` / `VPS_SSH_KEY` secrets are no longer used and can be removed
> (only `GITHUB_TOKEN`, provided automatically by GitHub, remains).

### Rollback

Every deploy is tagged with the full commit SHA and stored in GHCR, so you can roll back immediately without changing code:

```bash
# On the VPS
cd /opt/shorten_url
sed -i 's|^IMAGE_TAG=.*|IMAGE_TAG=sha-<previous-commit>|' .env
docker compose pull app
docker compose up -d --no-build
```

Or go to Actions → **Rollback** → Run workflow → enter the desired tag.

## Common commands

```bash
docker compose up -d --build     # build + start
docker compose ps                # check status
docker compose logs -f app       # follow app logs
docker compose restart app       # restart the app only
docker compose down              # stop everything (data is preserved)
docker compose exec db psql -U shorten -d shorten   # open psql
docker stats                     # CPU/RAM usage
```

## Security

- `.env` is not tracked by git (listed in `.gitignore` and `.dockerignore`)
- Only the app image sets `USER node` (not root); db/redis use the official images' defaults
- Only Traefik exposes ports 80/443 — the app port is published only on `127.0.0.1:3000`, and db/redis publish no host ports
- Redis has no password but is not exposed externally — use `--requirepass` if you want one
- The intended public app entry is Traefik on ports 80/443. Docker-published ports can bypass UFW, so audit `docker ps` separately; the app, PostgreSQL and Redis ports must not be published on all interfaces. The VPS is shared with unrelated projects, so host firewall status is not a complete isolation boundary.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `app` restart loop | Cannot connect to the database | `docker compose logs app` |
| `db` unhealthy | Password does not match `DATABASE_URL` | Check `.env` |
| 502 Bad Gateway | App not up yet / wrong port | `docker compose ps`, `logs app` |
| Web page loads slowly | SSL not issued yet / DNS not pointing yet | Check the A record |
| `^M: bad interpreter` when running backup | File has CRLF line endings | `sed -i 's/\r$//' scripts/backup.sh` |

## Resume bullets (examples)

> Built and deployed a containerized URL shortener on a VPS (Docker Compose, Express, PostgreSQL, Redis, Traefik) with automated HTTPS via Let's Encrypt, nightly database backups, Uptime Kuma monitoring, and GitHub Actions CI/CD for tested image builds, automated deploys, and rollback.

> Implemented a Redis cache-aside layer (1-hour TTL) with graceful degradation so redirects still work if the cache layer is unavailable.
