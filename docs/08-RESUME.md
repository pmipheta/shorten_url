# 08 — Resume & Interview

---

## 1. How to describe this project on a resume

### One-liner

> Built and deployed a containerized URL shortener on a VPS (Docker Compose, Express, PostgreSQL, Redis, Traefik) with automated HTTPS, nightly database backups, uptime monitoring, and GitHub Actions CI/CD.

---

### Bullet points (pick 3–5)

- Designed a multi-container architecture (app, PostgreSQL, Redis, reverse proxy) with Docker Compose, healthchecks, and dependency ordering.
- Configured automatic HTTPS via Traefik + Let's Encrypt (ACME HTTP-01) using container labels.
- Implemented automated database backups (pg_dump + gzip + retention) and verified restore.
- Set up uptime monitoring with Uptime Kuma polling `/health` every 60s with alerting.
- Built a GitHub Actions CI/CD pipeline for automatic deploys on push to `main`.
- Hardened the server: key-only SSH, UFW, fail2ban, and non-root containers.

---

### Numbers worth measuring and including (important!)

| Metric | How to measure | Example |
|---|---|---|
| Uptime | Uptime Kuma | 99.9% |
| Deploy time | Actions log | ~40 seconds |
| Image size | `docker images` | 150 MB |
| Lighthouse | Chrome DevTools | 95+ |
| Number of links | `SELECT count(*)` | 1,200 |
| Cache hit ratio | Redis `info stats` | 92% |
| Backup time | log | 3 seconds |

> Numbers make a project tangible — don't just write "built a URL shortener".

---

## 2. Interview narrative structure (STAR)

| | Content |
|---|---|
| **S**ituation | Wanted a project that proves production skills, not just coding |
| **T**ask | Build a real deployed web app with HTTPS, backups, monitoring, and CI/CD |
| **A**ction | Docker Compose + Express + Postgres + Redis, hardening, Traefik + Let's Encrypt, Actions |
| **R**esult | Live app, automated deploys, backups/restores verified, working alerting |

---

## 3. Interview questions to prepare for

### DevOps / Infra

**Q: If the database goes down at 2 AM, how would you know?**
> Uptime Kuma checks `/health` every 60s, which runs `SELECT 1` against the real DB — if the DB is down the endpoint returns 503 and Kuma alerts via Telegram/Discord.

**Q: How do you deploy?**
> push to `main` → CI (test/build) → push the image to GHCR (`sha-<commit>`) → the self-hosted runner on the VPS (`vps-shorten`) syncs compose + runs `docker compose pull` for that tag, then `up -d --no-build`. Takes ~40 seconds — the VPS never builds anything itself.

**Q: If a deploy breaks things, how do you roll back?**
> Use the **Rollback** workflow (or change `IMAGE_TAG=sha-<old commit>` in `.env`), then `docker compose pull && up -d --no-build` — rolls back in seconds without reverting Git or rebuilding.

**Q: How do backups work? Have you tested them?**
> A 3 AM cron runs `pg_dump | gzip`, keeps 7 days, plus rclone to cloud storage, and restores are **actually tested** with `gunzip | psql` (a backup that has never been restored doesn't count as a backup).

**Q: Are the containers secure?**
> They run as `USER node`, not root; only the reverse proxy exposes ports; DB/Redis stay inside the Docker network; secrets come from `.env` and are never baked into the image.

**Q: Why use Redis?**
> Cache-aside for redirects — reduces DB load, 1-hour TTL, and designed to **fall back to the DB** if Redis goes down (health still returns 200).

### Backend

**Q: How do you prevent SQL injection?**
> Parameterized queries (`$1, $2`) everywhere — no string concatenation.

**Q: How do you prevent XSS?**
> On the client, `textContent` + `createElement` instead of `innerHTML`; on the server, URL scheme validation.

**Q: What if nanoid generates a duplicate code?**
> `nanoid(7)` = 62^7 ≈ 3.5 trillion combinations, and the code catches error `23505` (unique violation) and retries up to 5 times.

**Q: What should a health check verify?**
> Real dependencies (the DB), not just returning 200 — and it marks the waterline that Redis is non-critical.

### Trade-offs (a favorite interview topic)

**Q: Why not Kubernetes?**
> Overkill for one service — Compose is sufficient and easier to operate. Revisit if scaling becomes necessary.

**Q: Why is there no auth?**
> Deliberately avoided scope creep — focused on infra first, and knows what would be added (rate limiting, API keys) and how.

**Q: Why are there no tests?**
> This project focused on infra — but knows integration tests (supertest + testcontainers) should be added.

---

## 4. Things to openly acknowledge as missing (honesty scores points)

| Gap | How to address it if continuing |
|---|---|
| No rate limiting | `express-rate-limit` or Nginx limits |
| Open redirect abuse | Domain blocklist check |
| No analytics | `clicks` table + counter |
| No migrations | Prisma / Knex |
| No tests | Vitest + supertest |
| Redis has no password | `requirepass` (it isn't exposed anyway) |
| No structured logging | pino |

> Knowing your gaps and **explaining why they were left out** beats pretending everything is perfect.

---

## 5. Evidence that should be on GitHub

- [ ] README with an architecture diagram
- [ ] Screenshot of the HTTPS web page
- [ ] Screenshot of Uptime Kuma (green)
- [ ] Screenshot of GitHub Actions (green)
- [ ] Example API call + response
- [ ] Deploy and restore steps
- [ ] Trade-offs documented
- [ ] License (if public)

---

## 6. Closing summary sentence (for a cover letter / LinkedIn)

> This project taught me that "deploying" is more than a `git push` — it's designing for resilience, security, and recoverability. That's why health checks, tested backups, and CI/CD were part of the build from day one.
