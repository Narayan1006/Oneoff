# OneOff Production Deployment Runbook (Ubuntu VM + Docker Compose + Caddy)

This guide covers deploying OneOff on a single Ubuntu 24.04 LTS VM with automatic HTTPS via Caddy, PostgreSQL (`pgvector/pgvector:pg16`), and persistent Docker volumes.

> **Your Account Actions (Do These Yourself)**
> 1. **Cloud VM & Network**: Create the Azure resource group, Ubuntu LTS VM, static public IP, managed disk, and Network Security Group (or equivalent at another provider).
> 2. **Domain & DNS**: Register/own a domain and create an `A` record pointing `@` (or `oneoff.yourdomain.com`) to the VM's static public IP.
> 3. **SSH Keys & Deploy Key**: Generate your personal SSH key (`ssh-keygen -t ed25519`) and add a read-only GitHub Deploy Key for cloning the private repository onto the VM.
> 4. **Secrets (`.env.prod`)**: Generate strong `POSTGRES_PASSWORD`, `JWT_SECRET`, and `ADMIN_PASSWORD` on the VM using `openssl`.

---

## 1. Fresh Ubuntu VM Hardening

SSH into the fresh VM as `root` (or the initial cloud user) and run:

```bash
# 1. Create a non-root sudo user (replace "deploy" if desired)
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy
mkdir -p /home/deploy/.ssh
cp ~/.ssh/authorized_keys /home/deploy/.ssh/
chown -R deploy:deploy /home/deploy/.ssh
chmod 700 /home/deploy/.ssh
chmod 600 /home/deploy/.ssh/authorized_keys

# 2. SSH keys only: disable password login and root SSH
sudo tee /etc/ssh/sshd_config.d/99-oneoff-hardening.conf > /dev/null <<'EOF'
PasswordAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
EOF
sudo systemctl reload ssh

# 3. UFW firewall (second layer behind cloud NSG): allow 22, 80, 443 only
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable

# 4. Unattended security upgrades
sudo apt-get update
sudo apt-get install -y unattended-upgrades apt-listchanges
sudo dpkg-reconfigure -f noninteractive unattended-upgrades

# 5. Add a 2 GiB swapfile (safety buffer for image processing and builds on 4 GiB RAM)
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-oneoff-swap.conf
sudo sysctl -p /etc/sysctl.d/99-oneoff-swap.conf
# Note: vm.swappiness=10 keeps active JVM and Postgres pages in RAM unless memory pressure spikes.
```

---

## 2. Install Docker from the Official Repository

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker deploy
# Log out and back in as deploy for group membership to take effect
```

---

## 3. DNS, Repository Clone & `.env.prod`

1. **DNS**: In your DNS provider, add an `A` record (`oneoff.yourdomain.com` -> `<VM_STATIC_PUBLIC_IP>`). Wait for propagation (`dig +short oneoff.yourdomain.com`).
2. **Clone with Deploy Key** (for a private repo):
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/oneoff_deploy -N ""
   cat ~/.ssh/oneoff_deploy.pub
   # Add this public key in GitHub -> Repo Settings -> Deploy keys (read-only)

   cat >> ~/.ssh/config <<'EOF'
   Host github.com
     IdentityFile ~/.ssh/oneoff_deploy
     IdentitiesOnly yes
   EOF
   chmod 600 ~/.ssh/config

   sudo mkdir -p /opt/oneoff && sudo chown deploy:deploy /opt/oneoff
   git clone git@github.com:Narayan1006/Oneoff.git /opt/oneoff
   cd /opt/oneoff
   ```
3. **Create `.env.prod`** (never committed to git):
   ```bash
   cp .env.prod.example .env.prod
   chmod 600 .env.prod
   # Generate strong values:
   openssl rand -base64 32   # -> POSTGRES_PASSWORD
   openssl rand -base64 48   # -> JWT_SECRET
   openssl rand -base64 24   # -> ADMIN_PASSWORD (only needed during first boot / rotation)
   nano .env.prod
   ```

---

## 4. First Start, Initial Admin & Password Rotation

1. **Create initial admin on first boot**: Set `ADMIN_EMAIL` (your real email; the `prod` profile rejects `admin@oneoff.local`, `*.local`, and placeholders), `ADMIN_PASSWORD` (strong unique password, `>= 12` chars), and `ADMIN_SEED_ENABLED=true` in `.env.prod` **before** the first start. Then start the stack and immediately turn seeding off:
   ```bash
   docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
   docker compose --env-file .env.prod -f docker-compose.prod.yml ps
   # Once backend is healthy and logs show "Seeded initial ADMIN account", disable seeding:
   sed -i 's/^ADMIN_SEED_ENABLED=true/ADMIN_SEED_ENABLED=false/' .env.prod
   docker compose --env-file .env.prod -f docker-compose.prod.yml up -d backend
   ```
   - **Important**: Changing `ADMIN_EMAIL` later (with seeding enabled) creates a **second** admin and keeps the first. Changing `ADMIN_PASSWORD` later does **not** change an existing admin's password.
2. **How to rotate the admin password or promote/demote an admin later**: Use the one-shot server-side `OperatorCommandRunner` (which hashes passwords with `Argon2PasswordEncoder`, revokes all active refresh tokens, and records an `admin_audit_events` row):
   ```bash
   # Rotate admin password (minimum 12 chars)
   docker compose --env-file .env.prod -f docker-compose.prod.yml run --rm --no-deps \
     -e ONEOFF_OP_ACTION=rotate-password \
     -e ONEOFF_OP_EMAIL="admin@yourdomain.com" \
     -e ONEOFF_OP_PASSWORD="<new-strong-password>" \
     backend --spring.main.web-application-type=none --spring.task.scheduling.enabled=false

   # Promote or demote a user (ONEOFF_OP_ACTION=promote | demote)
   docker compose --env-file .env.prod -f docker-compose.prod.yml run --rm --no-deps \
     -e ONEOFF_OP_ACTION=promote \
     -e ONEOFF_OP_EMAIL="user@yourdomain.com" \
     backend --spring.main.web-application-type=none --spring.task.scheduling.enabled=false
   ```
   Existing access tokens remain valid until their short TTL expires (`900s` default); all refresh tokens for the user are revoked immediately.

---

## 5. Smoke Test Checklist & Launch Upload

1. **Post-Deploy Acceptance Smoke Script (`deploy/scripts/smoke.mjs`)**: Run after every deploy (requires Node 22+; credentials via env vars only, never printed):
   ```bash
   SMOKE_BASE_URL="https://oneoff.yourdomain.com" \
   ADMIN_EMAIL="admin@yourdomain.com" \
   ADMIN_PASSWORD="<your-admin-password>" \
   node deploy/scripts/smoke.mjs --seed-upcoming
   ```
   This verifies HTTP->HTTPS redirect, valid TLS certificate chain, security headers (`HSTS`, `CSP`, `nosniff`, `Referrer-Policy`, `frame-ancestors 'none'`), `/api/health` 200, blocked actuator/swagger/guessed storage paths returning 404, anonymous `UPCOMING` preview returning 404, `oneoff_refresh` cookie flags (`Secure; HttpOnly; SameSite=Strict; Path=/api/auth`), and that spoofed `X-Forwarded-For` headers cannot bypass login rate limiting. Pass `--insecure` only when testing locally against Caddy `tls internal`.
2. **Upload Launch Components** (from your workstation or CI runner, never with `--force`, credentials via env vars only; follow `seed-components/LAUNCH.md` for distinct `dropAt` times):
   ```bash
   API_BASE_URL="https://oneoff.yourdomain.com" \
   ADMIN_EMAIL="admin@yourdomain.com" \
   ADMIN_PASSWORD="<your-admin-password>" \
   node seed-components/tools/upload.mjs --schedule
   ```
3. **Browser Check**: Register a test account, log in, reload the page (F5 — session stays signed in via `oneoff_refresh` cookie), hold a component, confirm from the active-hold banner, and download the personalized `.zip`.

---

## 6. Operations: Updates, Rollback, Logs, Disk & Backups

- **Update** (build one service at a time on a 4 GiB VM so Maven and Vite builds do not run concurrently and cause OOM):
  ```bash
  cd /opt/oneoff
  git pull origin main
  docker compose --env-file .env.prod -f docker-compose.prod.yml build backend
  docker compose --env-file .env.prod -f docker-compose.prod.yml build caddy
  docker compose --env-file .env.prod -f docker-compose.prod.yml up -d
  curl -fsS https://oneoff.yourdomain.com/api/health
  ```
- **Rollback to previous commit**:
  ```bash
  git log -n 5 --oneline
  git checkout <previous-good-sha>
  docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
  ```
- **Read Logs**:
  ```bash
  docker compose --env-file .env.prod -f docker-compose.prod.yml logs -f --tail=100 backend caddy
  ```
- **Watch Disk Space**:
  ```bash
  df -h / /var/lib/docker
  docker system df
  ```
- **Uptime Check**: Point a free external monitor (e.g. UptimeRobot or Healthchecks.io) at `https://oneoff.yourdomain.com/api/health` (HTTP `200`, 5-minute interval).
- **Nightly Backups & Offsite Sync** (`crontab -e`):
  ```cron
  0 2 * * * cd /opt/oneoff && COMPOSE_PROJECT=oneoff BACKUP_DIR=/var/backups/oneoff ./deploy/scripts/backup.sh >> /var/log/oneoff-backup.log 2>&1
  0 3 * * * BACKUP_DIR=/var/backups/oneoff OFFSITE_TARGET=b2:oneoff-backups /opt/oneoff/deploy/scripts/offsite-sync.sh >> /var/log/oneoff-sync.log 2>&1
  ```
- **Restore**:
  ```bash
  cd /opt/oneoff
  COMPOSE_PROJECT=oneoff ./deploy/scripts/restore.sh /var/backups/oneoff/daily/<TIMESTAMP>
  ```
- **If the disk fills**: Prune old unused Docker build cache (`docker builder prune -f`), verify backup retention (`7` daily / `4` weekly), and expand the managed disk in the cloud portal + `sudo resize2fs` if needed. **Never** run `docker compose down -v`.
- **If the VM dies**: Provision a new VM, install Docker, clone the repo, restore `.env.prod`, start `docker compose -f docker-compose.prod.yml up -d`, pull the offsite backup (`rclone` / `scp`), and run `deploy/scripts/restore.sh`.

---

## 7. Memory Sizing & Container Hardening Rationale (4 GiB VM)

- **`postgres` (`1024m`) + `backend` (`1536m`, JVM `-XX:InitialRAMPercentage=25.0 -XX:MaxRAMPercentage=65.0` -> ~1.0 GiB heap) + `caddy` (`256m`) = `2816 MiB` (`2.75 GiB`)**, leaving **`~1.25 GiB`** out of `4 GiB` RAM for Ubuntu, the Docker daemon, and OS page cache (plus the `2 GiB` swapfile with `vm.swappiness=10` as a spike buffer).
- Always build images sequentially (`build backend`, then `build caddy`, then `up -d`) on a 4 GiB VM so Maven and Vite do not run concurrently.
- Image processing (`ImagePreviewProcessor`) decodes up to 10 MB / 4096x4096 uploads into `BufferedImage` rasters; capping JVM heap at 65% of 1.5 GB leaves ~536 MB for metaspace, threads, and native/off-heap AWT buffers without OOM-killing the container.
- `backend` runs as non-root `10001:10001` with `read_only: true` and a `128m` `tmpfs` at `/tmp`. `caddy` runs with writable `/data` and `/config` volumes for ACME certificates (read-only rootfs is not enabled on Caddy/Postgres because ACME certs and PG data directories require dynamic writes).

---

## 8. Azure Addendum (Azure for Students — USD 100 Credit, No Card)

> **Important**: **Azure for Students Starter** does **not** include Virtual Machines. Verify your subscription is **Azure for Students** (with USD 100 / 12-month credit).

### Portal Steps (Do These in Azure Portal)
1. **Resource Group**: Create `oneoff-rg` in an allowed region (e.g. `centralindia`, `southeastasia`, `eastus`, or `westeurope`). If a VM size or region shows *"Not available for your subscription"*, try `Standard_B2als_v2` (2 vCPU, **4 GiB RAM** — minimum recommended for PostgreSQL + Spring Boot + Caddy + image processing) in another allowed region, or `Standard_B2s`.
2. **Virtual Machine**: Ubuntu Server 24.04 LTS, size `Standard_B2als_v2` (2 vCPU, 4 GiB RAM), SSH public key authentication, OS disk `Standard SSD 30 GB` (`E4`).
3. **Static Public IP**: Set the VM's Public IP SKU to `Standard` and Assignment to `Static`.
4. **Network Security Group (NSG)**:
   - Inbound `22/TCP`: **Source = My IP** (your home/work IP only — never `Any`).
   - Inbound `80/TCP` and `443/TCP`: Source = `Any`.
   - Keep UFW enabled inside Ubuntu as a second defense layer.

### B-Series Burstable Behavior & Metric to Watch
- `Standard_B2als_v2` is a burstable VM: it earns CPU credits while idle/low-CPU and spends them during Maven/Vite builds or traffic/image-processing spikes.
- Watch **`CPU Credits Remaining`** in **Azure Portal -> Virtual Machine -> Metrics**. If credits approach zero, CPU throttles down to baseline performance; build images sequentially (`build backend`, then `build caddy`) and avoid running heavy non-essential jobs on the VM.

### Monthly Cost Estimate (Assumptions Stated — Verify in Azure Pricing Calculator)
- **VM (`Standard_B2als_v2`, 2 vCPU, 4 GiB RAM)**: **~USD 17.96/month** (reported from Azure Portal).
- **OS Disk (`Standard SSD 30 GB` `E4`)** *(assumption)*: ~USD 2.40/month.
- **Static Standard Public IP** *(assumption)*: ~USD 3.65/month.
- **Outbound Bandwidth (< 50 GB/month portfolio traffic)** *(assumption)*: ~USD 0/month (assuming traffic stays within Azure's first 100 GB/month free outbound tier).
- **Estimated Total**: **~USD 24.01/month** (~4 months covered by the USD 100 student credit under these assumptions). Always verify exact regional prices in the [Azure Pricing Calculator](https://azure.microsoft.com/pricing/calculator/).

### Cost Control & Deallocation
- **Budget Alerts**: Azure Portal -> *Cost Management + Billing* -> *Budgets* -> *Add* -> set alerts at **USD 20** and **USD 50** on `oneoff-rg` with your email.
- **View Current Spend**: *Cost Management + Billing* -> *Cost analysis* -> filter by `oneoff-rg`.
- **Stopping vs. Deallocating**: Clicking **Stop** in the Azure Portal **deallocates** the VM (stops compute billing, keeps disks and **Static** Public IP, site goes offline; OS disk + static IP still bill ~USD 6/month under the assumptions above). Running `sudo shutdown` inside SSH without deallocating in Azure **continues** compute billing.

### When the Credit Runs Out (Zero-Data-Loss Migration Runbook)
1. **Lower DNS TTL beforehand** (at least 24 hours before migration, set the `A` record TTL to `300` seconds).
2. **Back up** the Azure VM and copy offsite: run `deploy/scripts/backup.sh` and sync via `offsite-sync.sh` / `scp`.
3. **Create the new VM** (e.g., Hetzner `CX22`, 4 GiB RAM, Ubuntu 24.04 LTS), apply Section 1 hardening + 2 GiB swapfile, install Docker, clone the repo, and copy `.env.prod`.
4. **Restore** onto the new VM: start `postgres` (`up -d postgres`) and run `deploy/scripts/restore.sh <backup-dir>`.
5. **Switch the DNS `A` record** to the new VM's static IP (Caddy will issue a new Let's Encrypt certificate once DNS propagates).
6. **Verify** with `node deploy/scripts/smoke.mjs --base-url https://oneoff.yourdomain.com --seed-upcoming`.
7. **Decommission** the Azure VM and resource group (`oneoff-rg`) once traffic and smoke checks pass on the new host.

---

## 9. Proposal: Optional Invite-Code or Approval Gate (Design Only)

Because a single 4 GB VM has limited storage and bandwidth, open public registration can be abused by bots or storage-exhaustion signups. Two lightweight options:
1. **Invite-Code Gate**: Add an `invite_codes` table (`code_hash`, `max_uses`, `uses`, `expires_at`). `POST /api/auth/register` validates a required `inviteCode` field atomically (`UPDATE ... WHERE uses < max_uses`).
   - *Tradeoff*: Zero manual admin bottleneck for each user (you hand out batch codes), simple to toggle via `REGISTRATION_MODE=invite|open`, but leaked codes can be shared.
2. **Admin Approval Queue**: New registrations land in `status = PENDING_APPROVAL` and cannot place holds until an admin approves them in `/admin`.
   - *Tradeoff*: Strongest anti-abuse control, but adds friction for legitimate portfolio reviewers who expect instant signup-to-hold testing.
