# 01 — Project Overview

## What the project is

**shorten.url** — a full-stack URL shortener web app.
Built for **practice and resume use**, with a focus on **infrastructure** rather than the app itself.

Core idea:

> "It's not just about writing code that runs — it has to run professionally:
> secure, served over HTTPS, recoverable, and deployed automatically."

---

## Why this project

| Reason | Explanation |
|---|---|
| Covers every layer | HTTP + DB + cache + reverse proxy + TLS |
| Something to monitor | `/health` works with Uptime Kuma |
| Data worth backing up | PostgreSQL → dump/restore can be tested |
| Clear scope | Finishes in 1–2 days without scope creep |
| Room to grow | Add analytics, auth, and rate limiting later |

---

## Architecture

```
                    Internet
                       │
                 ┌─────▼─────┐
                 │  Traefik  │  ← already on the VPS (owns 80/443)
                 │ (host net)│  manages HTTPS automatically
                 └─────┬─────┘
                       │ docker network
            ┌──────────▼───────────┐
            │      app :3000       │  Express + HTML
            └───┬──────────────┬───┘
                │              │
          ┌─────▼─────┐   ┌────▼─────┐
          │ PostgreSQL│   │  Redis   │
          │ (persistent)│  │ (cache) │
          └───────────┘   └──────────┘

  Traefik        — reverse proxy + Let's Encrypt (auto renew)
  Uptime Kuma    — monitoring (homelab-uptime-kuma on the VPS)
  GitHub Actions — CI/CD
```

---

## Technology stack

| Layer | Technology | Role |
|---|---|---|
| Runtime | Node.js 20 (Alpine) | Server-side JavaScript |
| Web framework | Express 4 | Routing, middleware |
| Database | PostgreSQL 16 | Persistent link storage |
| Cache | Redis 7 | Redirect cache |
| Reverse proxy | Traefik (on the VPS) | Traffic handling, automatic TLS via labels |
| TLS | Let's Encrypt | Free HTTPS |
| Container | Docker + Compose v2 | Packaging and service management |
| Monitoring | Uptime Kuma | Alerts when the service goes down |
| CI/CD | GitHub Actions | Automatic deployment |
| OS | Ubuntu (VPS) | Host |

---

## API

| Method | Path | Description | Response |
|---|---|---|---|
| GET | `/` | Link shortener web page | HTML |
| GET | `/health` | Health check | `{status, db, redis, uptime}` |
| POST | `/shorten` | Create a short link | `{code, short}` |
| GET | `/:code` | Redirect | 302 |
| GET | `/metrics` | Prometheus metrics (excluded from the Traefik router) | text |

Example:

```bash
curl -X POST https://s.example.com/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.google.com"}'
# → {"code":"aB3xK9z","short":"https://s.example.com/aB3xK9z"}
```

---

## File structure

```
shorten_url/
├── app/
│   ├── package.json
│   ├── package-lock.json
│   ├── lib.js                 ← URL/code validation + short URL formatting
│   ├── metrics.js             ← Prometheus metrics middleware + handler
│   └── server.js              ← Express routes, Redis/DB access, web page
├── scripts/backup.sh          ← pg_dump + retention
├── docs/                      ← this documentation set
├── tests/
│   ├── lib.test.js
│   └── metrics.test.js
├── .github/workflows/ci.yml    ← CI + deploy (runner + GHCR)
├── .github/workflows/rollback.yml
├── Dockerfile                 ← multi-stage, non-root
├── docker-compose.yml
├── .dockerignore
├── .gitignore
├── .gitattributes             ← enforces LF
├── .env.example
├── .env                       ← not tracked by Git
└── README.md
```

---

## Current status (updated 2026-12-27)

| Phase | Details | Status |
|---|---|---|
| 0 | VPS setup, SSH key | ✅ |
| 1 | Hardening: user, SSH, UFW, fail2ban, swap | ✅ Complete |
| 2 | Install Docker + Compose | ✅ |
| 3 | Write the app + push to GitHub | ✅ (commit `516bf4d`) |
| 4 | Deploy on the VPS | ✅ (`shorten-app-1` healthy, 2026-12-12) |
| 5 | Reverse proxy / domain | ✅ Traefik + labels + DNS ready |
| 6 | HTTPS | ✅ Certificate issued automatically, HTTP→HTTPS redirect working |
| 7 | Monitoring | ✅ Kuma monitor `shorten.url` every 60s |
| 8 | Backup + cron | ✅ 3 AM cron + restore test passed |
| 9 | CI/CD | ✅ Auto-deploy tested (push → VPS updates itself) |
| 10 | Polish + README/docs | ✅ Docs aligned with current code, tests, and CI/CD |

---

## Reverse proxy decision (2026-12-12)

Chose **Option 2: use the existing Traefik on the VPS** (without stopping or touching existing services).

What inspection revealed:

| Item | Actual value |
|---|---|
| Traefik network mode | `host` (does not need to join a network) |
| EntryPoints | `websecure` (:443), `web` (:80 + redirect) |
| CertResolver | `letsencrypt` (HTTP-01 challenge) |
| exposedByDefault | `false` → must set `traefik.enable=true` |
| Domain | `shorten.srv1971066.hstgr.cloud` (DNS already points to the VPS) |

Full inspection results are in [`05-VPS-STATE.md`](05-VPS-STATE.md), section 8.
