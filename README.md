# Hearth — Self-Hosted Household Management

A calm, lightweight, self-hosted web app for managing your household on a **UGREEN NAS** (Docker / UGOS Pro).

Built with **Python (FastAPI)**, **React (Vite + Vanilla CSS)**, and **SQLite** in a single container with zero external database dependencies.

## Features (v1 — Household Inventory & Shopping Plan)

- **Individual Household Accounts**: Separate logins for each family member (Admin + Member roles) with activity tracking showing who updated or restocked each item.
- **Household Inventory**: Track groceries, baby items, toiletries, cleaning supplies, medicine, and more with quick `−` / `+` stock steppers, minimum restock alerts, and target stock levels.
- **Auto-Generated Shopping Plan**: Any item at or below its minimum threshold (or manually pinned) appears on your **Shopping Plan**, grouped by **Preferred Store** (Costco, Supermarket, Target, Pharmacy, etc.).
- **One-Tap & Batch Restock**: Check off items while shopping (plus one-off extra items) and restock your entire basket into inventory in one click — with optional updated expiration dates.
- **Expiration Date Tracking**: Highlights expired and soon-to-expire groceries, baby formula, and medicine.
- **Customizable Taxonomy & Backups**: Add/remove custom categories, storage locations, and preferred stores; export CSV spreadsheets or full JSON backups (with Admin JSON import).

---

## Deploying on UGREEN NAS (UGOS Pro)

### Option A: UGOS Pro Docker App (Recommended)

1. Copy the `hearth/` folder to your NAS Docker directory — for example:
   `/volume1/docker/hearth`
2. Open the **Docker** app in **UGOS Pro**.
3. Go to **Project** → **Create** and select the `/volume1/docker/hearth` folder (it will automatically detect `docker-compose.yml`).
4. *(Optional)* Copy `.env.example` to `.env` to change `HEARTH_PORT` (default `8080`) or `TZ` (e.g. `America/Los_Angeles`).
5. Click **Deploy**. UGOS Pro will build the single container and start Hearth automatically.
6. Open `http://<your-nas-ip>:8080` from any phone or computer on your home network (or over Tailscale / VPN).
7. On first visit, create the first household **Admin** account (optionally with starter household items so you can explore right away), then add partner/family accounts under **Settings → Household Members**.

### Option B: SSH into your UGREEN NAS

```bash
cd /volume1/docker/hearth
cp .env.example .env
docker compose up -d --build
```

### Data & Backups

- All household data lives in a single SQLite database inside `./data/hearth.db` (mounted to `/data` inside the container).
- Back up the `./data` folder using UGOS Pro Snapshot / Sync & Backup, or download CSV/JSON snapshots directly from **Settings → Backups & Export**.

---

## Local Development

```bash
# 1. Start the FastAPI backend (port 8000)
cd backend
.venv/bin/uvicorn app.main:app --reload --port 8000

# 2. Start the Vite dev server (port 5173, proxies /api -> 8000)
cd frontend
npm run dev

# 3. Run backend automated tests
cd backend
.venv/bin/pytest -v
```
