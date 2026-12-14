# 📚 shorten.url Project Documentation

This documentation set summarizes **everything discussed** — from concepts, project selection, and VPS setup through deployment, fundamentals, commands, real errors encountered, and interview questions.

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
| [`08-RESUME.md`](08-RESUME.md) | How to write it on a resume + interview questions | Before applying for jobs |

---

## Quick start (TL;DR)

```bash
# On a new machine
git clone https://github.com/pmipheta/shorten_url.git
cd shorten_url
cp .env.example .env
nano .env                 # enter the passwords

# On the VPS
cd /opt/shorten_url
docker compose up -d --build
docker compose ps
```

⚠️ **Traefik on this VPS already occupies ports 80/443** → read [`06-VPS-STATE.md`](06-VPS-STATE.md) before deploying.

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
