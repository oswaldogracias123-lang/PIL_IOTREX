# IOTREX — 24/7 Cloud Deployment Guide (Works on Any Phone, Tablet, PC, or Mac)

Your Supabase PostgreSQL + PostGIS database (`https://dnxgzexjvobyimljugwt.supabase.co`) is **already live 24/7 in the cloud** with all 6 migrations applied.

To keep the website and SAM 2 AI model running 24/7 even when your Mac is turned off, deploy the 3 services below:

## 1. Deploy SAM 2 AI Worker on Serverless GPU (Modal — Free Tier Included)
```bash
pip install modal
modal setup
cd IOTREX/ai-workers
modal deploy modal_app.py
```
Copy the permanent HTTPS URL Modal prints (e.g. `https://<user>--iotrex-ai-workers-api.modal.run`).

## 2. Deploy Express `/api/v1` Backend (Render / Railway)
- Connect the `IOTREX` repository to **Render** (uses `IOTREX/render.yaml` automatically) or **Railway**.
- Set environment variables:
  - `SUPABASE_URL=https://dnxgzexjvobyimljugwt.supabase.co`
  - `SUPABASE_ANON_KEY=<your anon key>`
  - `AI_WORKERS_URL=<your Modal HTTPS URL>`
  - `ALLOWED_ORIGINS=https://<your-vercel-domain>.vercel.app`

## 3. Deploy React Frontend on Vercel (Global CDN)
```bash
cd IOTREX
npx vercel --prod
```
In Vercel Project Settings → Environment Variables, set:
- `VITE_SUPABASE_URL=https://dnxgzexjvobyimljugwt.supabase.co`
- `VITE_SUPABASE_ANON_KEY=<your anon key>`
- `VITE_API_BASE_URL=https://<your-render-api>/api/v1`
- `VITE_AI_WORKER_URL=https://<your-modal-worker-url>`

Once deployed, open your `https://<your-project>.vercel.app` link on **any Android phone, iPhone, iPad, Windows PC, or Mac** — it works 24/7 even when your Mac is completely powered off.
