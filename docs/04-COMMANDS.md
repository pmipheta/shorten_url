# 04 — Command Reference

> Commands that modify the host use `sudo`; Docker and `crontab` commands run as `deployer` (the `docker` group).

---

## apt — package management

```bash
sudo apt update                     # refresh the package index (does not install)
sudo apt upgrade -y                 # upgrade installed packages
sudo apt install -y curl git ufw    # install packages
sudo apt remove <pkg>               # remove a package
sudo apt autoremove                 # remove unused dependencies
apt list --installed | grep nginx   # check what is installed
```

| flag | Meaning |
|---|---|
| `-y` | Answer yes automatically |

> `apt update` ≠ `apt upgrade` — the first refreshes the index, the second actually installs.
> Always `update` before `install`.

---

## user / group

```bash
adduser deployer                       # create user + home + password
usermod -aG sudo deployer              # add to the sudo group (must include -a)
usermod -aG docker $USER               # add to the docker group
groups                                 # list your own groups
id                                     # show uid/gid
whoami                                 # show the current username
passwd                                 # change your own password
sudo passwd root                       # set a root password (not recommended)
sudo passwd -l root                    # lock root
```

**Remember:** always use `-aG` if you don't want to lose existing groups.

---

## sudo

```bash
sudo command        # run a single command as root
sudo -i             # open a root login shell ⭐
sudo -s             # open a root shell with the existing environment
sudo su -           # same as sudo -i
sudo -l             # list what you can run with sudo
exit                # leave the root shell
```

---

## SSH

```bash
ssh deployer@IP                        # connect
ssh -i ~/.ssh/key deployer@IP          # specify a key
ssh-keygen -t ed25519 -C "note"        # generate a key
ssh-copy-id deployer@IP                # copy a public key
ssh -L 3001:127.0.0.1:3001 user@IP     # port forwarding (tunnel)
ssh -t deployer@IP "sudo -i"           # request a root shell in one step
scp -r ./folder deployer@IP:/path      # copy a folder
rsync -avz --exclude node_modules ./ user@IP:/path
```

### Config files

```bash
sudo nano /etc/ssh/sshd_config
sudo sshd -t                                    # check syntax
sudo systemctl restart ssh
sudo sshd -T | grep permitrootlogin             # show effective settings
cat ~/.ssh/authorized_keys                      # list allowed public keys
```

---

## UFW

```bash
sudo ufw status                    # show status
sudo ufw status verbose            # + policy + logging
sudo ufw status numbered           # + rule numbers
sudo ufw show added                # list added rules (policies excluded)
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 8080/tcp
sudo ufw limit OpenSSH             # rate-limit
sudo ufw delete allow 8080/tcp
sudo ufw --force enable
sudo ufw disable
sudo ufw reset                     # ⚠️ clears everything
sudo ufw app list
sudo ufw app info OpenSSH
```

**Check the default policy while inactive:**
```bash
sudo grep -E 'DEFAULT_(INPUT|OUTPUT)_POLICY' /etc/default/ufw
```

**Check which ports are actually open:**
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
sudo swapon --show                 # show active swap
free -h                            # show RAM + swap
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

## systemd / services

```bash
sudo systemctl status <svc>
sudo systemctl start <svc>
sudo systemctl stop <svc>
sudo systemctl restart <svc>
sudo systemctl reload <svc>
sudo systemctl enable <svc>            # start at boot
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

### Volumes

```bash
docker volume ls
docker volume inspect shorten_pgdata
docker volume rm <name>
sudo du -sh /var/lib/docker/volumes/<name>/_data
```

### Networks

```bash
docker network ls
docker network inspect <name>
docker inspect <container> --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}'
```

### Inspect labels

```bash
docker inspect <container> --format '{{json .Config.Labels}}'
```

---

## Docker Compose

```bash
docker compose version
docker compose config                 # validate syntax
docker compose up -d
docker compose up -d --build
docker compose up -d --force-recreate
docker compose ps
docker compose logs -f app
docker compose logs --tail=100 app
docker compose restart app
docker compose stop
docker compose start
docker compose down                   # data is preserved
docker compose down -v                # ⚠️ deletes volumes
docker compose exec app sh
docker compose exec db psql -U shorten -d shorten

# Traefik (outside this compose project)
docker logs traefik-traefik-1 --tail 50
docker restart traefik-traefik-1
curl -sI https://shorten.srv1971066.hstgr.cloud/health
```

---

## PostgreSQL (inside the container)

```bash
docker compose exec db psql -U shorten -d shorten

# Inside psql
\dt                     # list tables
\d links                # table schema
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

# check size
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
git ls-files | grep .env          # verify .env is not tracked
git check-ignore -v .env
```

---

## Machine health check (one-liners)

```bash
echo "host: $(hostname)"; echo "user: $(whoami)"; echo "uptime: $(uptime -p)"
free -h; df -h /; sudo ufw status | head -1
docker --version; docker compose version
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
```

---

## Project status check

```bash
cd /opt/shorten_url
docker compose ps
curl -s localhost:3000/health
docker compose logs --tail=50 app
```

---

## Commands never to run in production

| Command | Risk |
|---|---|
| `docker compose down -v` | Deletes the entire database |
| `sudo ufw reset` | Clears the entire firewall |
| `sudo rm -rf /` | Deletes the whole machine |
| `usermod -G docker user` | Replaces existing groups (use `-aG`) |
| `echo ... > /etc/fstab` | Erases fstab (use `>>` or `tee -a`) |
