# Hearth — Self-Hosted Household Management

A calm, lightweight, self-hosted web app for managing your household on a **UGREEN NAS** (Docker / UGOS Pro).

Built with **Python (FastAPI)**, **React (Vite + Vanilla CSS)**, and **SQLite** in a single container with zero external database dependencies.

## Features

- **Individual Household Accounts**: Separate logins for each family member (Admin + Member roles) with activity tracking showing who updated, restocked, or completed each task.
- **Household Inventory & Quick Audit Mode**: Track groceries, baby items, toiletries, cleaning supplies, medicine, and more with quick `−` / `+` stock steppers, minimum restock alerts, target stock levels, estimated unit prices, and a **Quick Audit Mode** for walking room-by-room with large steppers and one-tap **Mark Verified** feedback.
- **Camera Barcode Scanner & Product Catalog**: Scan retail product barcodes (EAN-13, EAN-8, UPC-A/E, Code 128) with your phone's rear camera (plus a **Scan from Photo** fallback for plain HTTP LAN), auto-fetch product name, brand, package size, photo, and category from Open Food Facts / Open Beauty Facts / Open Products Facts, cache every scanned product in SQLite (`barcode_catalog`), and restock (`+1` / `−1`) or save to inventory in one tap.
- **Auto-Generated Shopping Plan & Budget Tracking**: Items at or below their minimum threshold (or manually pinned) appear on your **Shopping Plan** grouped by **Preferred Store**, complete with an **Estimated Trip Total**, per-store subtotal pills, optional `Est. $` pricing on one-off extras, and a one-tap **Copy List** button that copies a store-grouped plain-text checklist for WhatsApp/iMessage.
- **One-Tap Restock & 30-Day Spend Summary**: Check off items while shopping and restock your entire basket into inventory in one click (with optional updated expiration dates and unit prices), automatically recording purchase history for the **30-Day Spend** summary by store.
- **Chores & Maintenance**: Schedule one-time or recurring household routines (Daily, Weekly, Bi-weekly, Monthly, Quarterly, or custom intervals), assign family members, filter by status (Overdue, Due Today, Upcoming) with live nav badges, and tap **Mark Done** to automatically roll the next due date forward and log completion.
- **Expiration Date Tracking**: Highlights expired and soon-to-expire groceries, baby formula, and medicine alongside a full household activity log.
- **Installable Mobile PWA**: Responsive mobile-first layout with a 5-tab bottom navigation bar, web app manifest, and app icon so family members can add Hearth directly to their phone home screen from your UGREEN NAS.
- **Customizable Taxonomy, Migrations & Backups**: Add/remove custom categories, storage locations, and preferred stores; automatic backward-compatible SQLite schema migrations on upgrade; export CSV spreadsheets (including estimated prices and barcodes) or full JSON backups (including chores, prices, and barcodes) with Admin JSON import.

---

## Deploying on UGREEN NAS (UGOS Pro)

### Option A: UGOS Pro Docker App (Recommended)

1. Copy the `hearth/` folder to your NAS Docker directory — for example:
   `/volume1/docker/hearth`
2. Open the **Docker** app in **UGOS Pro**.
3. Go to **Project** → **Create** and select the `/volume1/docker/hearth` folder (it will automatically detect `docker-compose.yml`).
4. *(Optional)* Copy `.env.example` to `.env` to change `HEARTH_PORT` (default `8420`) or `TZ` (e.g. `Asia/Singapore`).
5. Click **Deploy**. UGOS Pro will build the single container and start Hearth automatically.
6. Open `http://<your-nas-ip>:8420` from any phone or computer on your home network (or over Tailscale / VPN).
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
