# 05 — TROUBLESHOOTING: Real Errors Encountered

Every error here actually occurred while building this project.

---

## 1. `ufw: ERROR: You need to be root to run this script`

**Cause:** Running `ufw` as a regular user (deployer).

**Fix:**
```bash
sudo ufw default deny incoming
```

**If `sudo` still doesn't work:**
```bash
sudo whoami
# deployer is not in the sudoers file
```

→ Add the user to the group (log in as root first):
```bash
usermod -aG sudo deployer
```
Then log out and back in, or run `newgrp sudo`.

---

## 2. `ufw status` shows `Status: inactive`

**Cause:** UFW has not been enabled — rules are stored but not enforced yet.

**Fix:**
```bash
sudo ufw show added          # verify the rules are all there
sudo ufw --force enable
sudo ufw status verbose
```

**Before enabling, make sure OpenSSH is allowed**, otherwise you will lock yourself out.

---

## 3. `ufw show added` only shows `allow 22/tcp`

**Two causes:**
1. `ufw default ...` is a **policy**, not a **rule** → it does not appear in `show added`
2. The `allow 80`, `allow 443` commands did not finish successfully (perhaps an earlier error)

**Fix:**
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw show added          # should show 22, 80, 443
```

**View policies:**
```bash
sudo grep DEFAULT_ /etc/default/ufw
```

---

## 4. `fail2ban: Permission denied to socket`

**Cause:** Running `fail2ban-client` without `sudo`
(the socket `/var/run/fail2ban/fail2ban.sock` is owned by root).

**Fix:**
```bash
sudo fail2ban-client status
sudo fail2ban-client status sshd
```

**If the service is not running:**
```bash
sudo systemctl enable --now fail2ban
sudo systemctl status fail2ban
```

---

## 5. `fallocate: fallocate failed: Text file busy`

**Cause:** `/swapfile` is already in use as swap (the kernel holds the file open).

**Fix — check first:**
```bash
sudo swapon --show
free -h
```

If swap already exists → **do nothing**; just check fstab:
```bash
grep swap /etc/fstab
```

If swap is working but fstab lacks the entry:
```bash
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

If a stale file remains but swap is not active:
```bash
sudo swapoff /swapfile 2>/dev/null
sudo rm -f /swapfile
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
```

If `fallocate` still fails (unsupported filesystem) → use `dd`:
```bash
sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=progress
```

---

## 6. Docker: `permission denied while trying to connect to the Docker daemon socket`

**Cause:** The user is not in the `docker` group yet, or the session has not refreshed.

**Fix:**
```bash
sudo usermod -aG docker $USER
newgrp docker
# or log out and back in
docker ps
```

---

## 7. `'compose' is not a docker command`

**Cause:** The Compose plugin is missing.

**Fix:**
```bash
sudo apt install -y docker-compose-plugin
docker compose version
```

> Use `docker compose` (space), not the deprecated `docker-compose` (hyphen).

---

## 8. `Error: Bind for 0.0.0.0:80 failed: port is already allocated`

**Cause:** Something already owns ports 80/443 (on this machine it is **Traefik**).

**Find the owner of the port:**
```bash
sudo ss -tulpn | grep -E ':(80|443)\b'
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
```

**Fix (choose one):**
```yaml
# Option 1: change the nginx port
ports:
  - "8080:80"
```

```yaml
# Option 2: use Traefik instead (remove nginx + add labels)
```

See [`06-VPS-STATE.md`](06-VPS-STATE.md) for details.

> **This project went with Option 2** — the compose file has no nginx/certbot and uses Traefik labels instead.

---

## 9. `npm ci` fails: `package-lock.json not found`

**Cause:** The lock file is missing.

**Fix:**
```bash
cd app
npm install --package-lock-only
# or
npm install
git add package-lock.json
```

> This project already includes the lock file — cloning it avoids this problem.

---

## 10. `^M: bad interpreter` (when running `backup.sh`)

**Cause:** The file has CRLF (Windows) line endings.

**Fix:**
```bash
sed -i 's/\r$//' scripts/backup.sh
# or
dos2unix scripts/backup.sh
```

**Prevention:** `.gitattributes` enforces `*.sh text eol=lf` (already present in the project).

---

## 11. `app` restart loop / `DB not ready`

**Cause:** Cannot connect to the database.

**Fix:**
```bash
docker compose logs app
docker compose ps          # is db healthy?
docker compose exec db psql -U shorten -d shorten -c "SELECT 1"
```

**Check:**
- Does the password in `DATABASE_URL` match `POSTGRES_PASSWORD`?
- Does `POSTGRES_DB` match the path in the URL?
- The hostname must be `db` (not `localhost`).

---

## 12. `404 page not found` or `502 Bad Gateway` from Traefik

**Causes:**
- `404` = Traefik cannot see the router (missing labels / Docker provider not connected)
- `502` = Router exists but cannot reach the backend (container down / wrong port)

**Fix:**
```bash
docker compose ps                              # is app Up/healthy?
docker compose logs app
docker inspect shorten-app-1 --format '{{json .Config.Labels}}'   # are all labels present?
docker logs traefik-traefik-1 --tail 50        # provider error?
```

Verify that the `loadbalancer.server.port=3000` label matches the port the app listens on.

---

## 13. HTTPS not working / certificate not issued

**Causes:**
- DNS does not point here yet
- Port 80 is blocked (the ACME HTTP-01 challenge requires port 80)
- Traefik cannot see the router (labels / provider)
- The `certresolver` name in the label does not match Traefik's configuration

**Fix:**
```bash
dig +short shorten.srv1971066.hstgr.cloud   # must return the VPS IP
sudo ufw status | grep -E '80|443'
docker logs traefik-traefik-1 --tail 80     # look for ACME errors
docker inspect shorten-app-1 --format '{{json .Config.Labels}}'
```

If you see Traefik's default certificate, no certificate has been issued for that domain yet.

---

## 14. `git push` rejected (non-fast-forward)

**Cause:** The remote has commits you don't have (for example, a README created when the repo was initialized).

**Fix:**
```bash
git pull --rebase origin main
git push -u origin main
```

> If you are sure you want to overwrite the remote: `git push --force` (careful).

---

## 15. Cannot clone the private repo

**Cause:** No read access.

**Fix — choose one:**
```bash
# Personal Access Token
git clone https://USER:TOKEN@github.com/pmipheta/shorten_url.git

# Deploy key
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub   # add it in repo → Settings → Deploy keys
```

---

## 16. Traefik returns 404 + default cert after a Docker restart

**Symptoms:**
- HTTPS returns `404 page not found`
- The certificate is Traefik's default (not trusted by the browser)
- `docker logs traefik-traefik-1` shows:

```text
Cannot connect to the Docker daemon at unix:///var/run/docker.sock
```

**Cause:** When the Docker daemon restarts, it creates a new `docker.sock`, but the Traefik container still has the old inode mounted → the provider sees no containers at all (existing routers remain from cache, but new routers are never added).

**Fix:**
```bash
docker restart traefik-traefik-1
sleep 5
docker logs traefik-traefik-1 --tail 20
curl -sI https://shorten.srv1971066.hstgr.cloud/health
```

If it still doesn't recover, recreate the container (which re-creates the mount):

```bash
cd /docker/traefik
docker compose up -d --force-recreate
```

> ⚠️ Never run `systemctl restart docker`, as it would affect gitea / uptime-kuma / finance / hermes all at once.

---

## Error → quick answer summary

| Error | Fix |
|---|---|
| `You need to be root` | Add `sudo` |
| `not in the sudoers file` | `usermod -aG sudo user` + log in again |
| `Status: inactive` | `sudo ufw enable` |
| `show added` incomplete | Re-run `allow 80/443` |
| `Permission denied to socket` (fail2ban) | Add `sudo` |
| `Text file busy` (swap) | Swap already exists |
| `docker.sock permission denied` | `newgrp docker` |
| `'compose' is not a docker command` | `apt install docker-compose-plugin` |
| `port is already allocated` | Change the port / use Traefik |
| `npm ci: no lock file` | `npm install --package-lock-only` |
| `^M bad interpreter` | `sed -i 's/\r$//' file.sh` |
| restart loop | Check `logs app`, verify `.env` |
| `502 Bad Gateway` (Traefik) | App not up / wrong port in label |
| `404 page not found` (Traefik) | Missing labels / Docker provider not connected |
| Cert not issued | DNS / port 80 / misspelled `certresolver` |
| Traefik 404 after Docker restart | `docker restart traefik-traefik-1` |
| push rejected | `git pull --rebase` |
| Cannot clone private repo | Token / deploy key |
