# 📚 shorten.url Project Documentation

This documentation set summarizes **everything discussed** — from concepts, project selection, and VPS setup through deployment, fundamentals, commands, real errors encountered, and a code walkthrough.

It is designed to be **portable** — clone this repo and read it immediately.

> ⚠️ **None of these documents contain real passwords**
> Passwords live in `.env`, which is not committed to Git.
> Whenever you see `CHANGE_ME`, replace it with the real value from `.env`.

---

## Files in this set

| File | Contents | Read when |
|---|---|---|
| [`01-OVERVIEW.md`](01-OVERVIEW.md) | Project overview, architecture, current status | First time reading |
| [`02-RUNBOOK.md`](02-RUNBOOK.md) | Phase 0–10 steps with all commands | Hands-on work |
| [`03-CONCEPTS.md`](03-CONCEPTS.md) | Fundamentals: VPS, SSH, UFW, Docker, volumes, etc. | You want to understand "why" |
| [`04-COMMANDS.md`](04-COMMANDS.md) | Full command cheat sheet + explanations | Daily use |
| [`05-TROUBLESHOOTING.md`](05-TROUBLESHOOTING.md) | Real errors encountered + fixes | When something breaks |
| [`06-VPS-STATE.md`](06-VPS-STATE.md) | Actual machine state + Traefik issues + deployment options | Before deploying |
| [`07-CODE-EXPLAINED.md`](07-CODE-EXPLAINED.md) | Code walkthrough file by file / line by line | You want to understand the code |

---

## Quick start (TL;DR)

```bash
# On a new machine
git clone https://github.com/pmipheta/shorten_url.git
cd shorten_url
cp .env.example .env
nano .env                 # enter the passwords

# On the VPS, after the image is available in GHCR and .env is configured
cd /opt/shorten_url
docker compose pull app
docker compose up -d --no-build --remove-orphans
docker compose ps
```

⚠️ **Traefik on this VPS already occupies ports 80/443** → read [`06-VPS-STATE.md`](06-VPS-STATE.md) before deploying. The first manual pull also needs a GHCR login and a configured `.env`; see the root [README.md](../README.md#deploy-on-the-vps).

---

## Project information

| Item | Value |
|---|---|
| Project name | shorten.url |
| Repo | `https://github.com/pmipheta/shorten_url` (private) |
| Stack | Node.js 20 + Express, PostgreSQL 16, Redis 7, Traefik (on the VPS), Docker Compose |
| VPS | `srv1971066` (8GB RAM, 4GB swap, 96GB disk) |
| Domain | `shorten.srv1971066.hstgr.cloud` |
| Status | Phases 1–9 complete — site online, HTTPS, backups, monitoring, and CI/CD all in place |
