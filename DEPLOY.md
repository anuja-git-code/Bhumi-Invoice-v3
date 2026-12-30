# Production Deployment Guide — Supabase (PostgreSQL) + Vercel

This repository deploys as a **single Vercel project** serving both:
- **React Frontend** at `https://<your-app>.vercel.app/`
- **Express Serverless Backend API** at `https://<your-app>.vercel.app/api/...`
- **Permanent Cloud Database** on **Supabase (PostgreSQL)**

Local offline usage (`RUN-LOCAL.bat`) continues to use SQLite automatically whenever `DATABASE_URL` is not set.

---

## Step 1: Create the Supabase PostgreSQL Database (2 minutes)

1. Sign in at https://supabase.com and click **New Project**.
2. Choose a project name (e.g. `bhumi-polymers-billing`), set a strong database password, select region **Mumbai (`ap-south-1`)** (fastest for India), and click **Create new project**.
3. Once created, open **SQL Editor → New query**, paste the contents of `backend/schema.postgres.sql`, and click **Run**.
4. Open **Connect** (top bar) → **Transaction pooler** (port `6543`) and copy the **URI** connection string:
   ```
   postgresql://postgres.<project-ref>:<YOUR-PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres
   ```
   Replace `[YOUR-PASSWORD]` with the database password you set.

---

## Step 2: Deploy Frontend + Backend on Vercel (2 minutes)

1. Sign in at https://vercel.com (sign in with GitHub).
2. Click **Add New → Project** and import **`anuja-git-code/Bhumi-Invoice-v3`**.
3. Leave **Root Directory** as `./` (Vercel reads `vercel.json` automatically).
4. Under **Environment Variables**, add:
   - **Key:** `DATABASE_URL`
   - **Value:** *(paste the Supabase Transaction pooler URI from Step 1)*
5. Click **Deploy**.

After ~60 seconds, Vercel gives you your live production URL (e.g. `https://bhumi-invoice-v3.vercel.app`).

---

## Step 3: Verify Deployment

1. Open `https://<your-app>.vercel.app/api/health` — it should return:
   ```json
   {
     "status": "ok",
     "database": "PostgreSQL (Supabase) connected",
     "storageMode": "postgres"
   }
   ```
2. Open `https://<your-app>.vercel.app/` — the **Invoice Ledger** badge and footer should show **`PostgreSQL · Cloud`** / **`Supabase PostgreSQL database`**.
3. Save a test customer and invoice, refresh in a different browser or Incognito window — the record will still be there and also visible in **Supabase → Table Editor**.

---

## Optional: Also connect the GitHub Pages URL to the live backend

If you also want `https://anuja-git-code.github.io/Bhumi-Invoice-v3/` to use the same live Supabase database instead of browser `localStorage`:

1. Go to GitHub repo → **Settings → Secrets and variables → Actions → Variables → New repository variable**.
2. Add variable **`REACT_APP_API_URL`** with value `https://<your-app>.vercel.app/api`.
3. Re-run the **Deploy Frontend to GitHub Pages** workflow under the **Actions** tab.
