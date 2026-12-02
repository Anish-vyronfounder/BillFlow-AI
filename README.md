# BillFlow AI

BillFlow AI is a standalone invoice and GST extraction demo for freelancers and small businesses. The portfolio app pairs a polished browser interface with an optional n8n webhook integration for Gemini extraction, Google Drive file handling, and Google Sheets sync.

## Architecture

- **Frontend:** `index.html` is a responsive, dependency-free single-page app. There is no build step or API key in the browser.
- **Branding:** `billflow-logo.png` is the production app logo and browser-tab icon; Vercel serves it as a static asset from the project root.
- **Demo mode:** Generates a valid sample PDF locally, downloads and queues it, then extracts the known BillFlow Demo Supplies invoice entirely in the browser. No webhook, Drive, or Sheets request is made. Results and settings persist in browser storage.
- **Live mode:** Sends one invoice at a time as `multipart/form-data` under the `data` field to an n8n production webhook. n8n should store the uploaded file in Drive, call Gemini, normalize its response, rename the file, append a row to Sheets, and return the documented JSON contract.
- **Automation:** `BillFlow_Web_Upload_Webhook.json` is the importable HTTP upload workflow for this browser app. `Invoice_Expense_Extractor.json` remains a separate Drive-triggered workflow for folder-based automation.

## Features

- Drag-and-drop and batch upload for PDF, JPG/JPEG, PNG, and WEBP files.
- Demo/live mode toggle and a generated sample GST invoice PDF available in Demo Mode.
- Per-file live webhook requests with a 30-second timeout, clear error states, and retry action.
- Invoice count, subtotal, GST, and grand-total KPIs; duplicate and subtotal-plus-tax math warnings.
- Accessible JSON details drawer that only shows a Google Drive link when a valid Drive file URL or ID is returned.
- Spreadsheet-ready CSV export with formula-injection protection and line items; empty actions announce accessible status messages.
- Optional webhook/passcode configuration stored in browser storage. The passcode is sent as `X-Access-Passcode`; enforce it server-side with n8n Header Auth.
- App-shell navigation separates the invoice Workspace, Settings & Webhook connection details, and a concise How It Works overview.

## Try it locally

1. Open `index.html` directly in a modern browser, or serve this folder over HTTP:

   ```powershell
   npx serve .
   ```

2. Leave **Demo Mode** enabled.
3. Click **Sample Receipt** to generate and download `BillFlow-Sample-GST-Invoice.pdf`. It is also queued and processed automatically with the known sample values (BillFlow Demo Supplies, BF-DEMO-001, 30 Nov 2026, ₹1,000 subtotal, ₹180 GST, ₹1,180 total).
4. Alternatively, drop any supported local file and click **Extract & Sync Invoices**. Demo extraction is simulated locally and remains in this browser.

The generated PDF is clearly marked as a sample and is not a valid tax invoice. Demo mode does not inspect the uploaded document's actual contents.

## Configure live n8n processing

1. Import `BillFlow_Web_Upload_Webhook.json` into n8n. Set up client-owned Google Drive and Google Sheets credentials, and a Gemini API key in n8n. Never put the Gemini key in this frontend or a public workflow export.
2. Replace the incoming Drive folder and expense spreadsheet IDs and configure client-owned credentials. The exported Webhook node uses Header Auth: create and select a credential with header `X-Access-Passcode` and a private value, then enter that same value in the app. It accepts binary field `data` at `/webhook/billflow-extract` and responds with HTTP 200 JSON after the Sheets append succeeds.
3. Configure CORS for the exact HTTPS origin hosting this page. `X-Access-Passcode` triggers a browser `OPTIONS` preflight; verify it at the n8n host or reverse proxy.
4. In the app, switch Demo Mode off, open **Settings & Webhook** from the sidebar, and save the production webhook URL, Google Sheet URL, and passcode. If you disable server authentication intentionally, leave the passcode blank.
5. Upload a test invoice and verify the n8n execution, Drive file, and appended sheet row.

The configured passcode is only a lightweight access gate; storing it in a visitor's browser is not a secret or substitute for server-side authentication and rate limiting. Treat the webhook URL as public, enforce Header Auth in n8n, and avoid using this demo with sensitive customer documents until privacy, retention, access, and operational controls have been reviewed.

### Webhook response contract

Return these ten frontend contract fields, plus the optional `line_items` array:

```json
{
  "date": "2026-11-28",
  "vendor": "Airtel Business",
  "invoice_number": "AIRTEL/26-27/08341",
  "subtotal": 1499,
  "gst_tax": 269.82,
  "total_amount": 1768.82,
  "currency": "INR",
  "renamed_file": "2026-11-28_Airtel_Business_1768.82.pdf",
  "drive_link": "https://drive.google.com/file/d/FILE_ID/view",
  "status": "Processed",
  "line_items": [
    { "description": "Professional services", "quantity": 1, "unit_price": 1000, "amount": 1000, "gst_tax": 180 }
  ]
}
```

For incomplete or unreadable required values, return `status: "Needs_Review"` and nulls for unavailable fields. The app maps a valid `Processed` record to **Synced to Sheets**. The `Line_Items_JSON` sheet column stores line items. The Drive-triggered workflow cannot send an HTTP response because it has no Webhook trigger. The browser requires HTTP 200 and valid JSON. See `N8N_WEBHOOK_SETUP.md` for the Code node and response/CORS settings.

## Deploy to Vercel

This is a static site: use the project root, no framework preset, no build command, and no output directory. Either import the GitHub repository in the Vercel dashboard or use the Vercel CLI:

```powershell
npx vercel
npx vercel --prod
```

The included `vercel.json` adds security headers and a CSP compatible with the inline standalone app and configurable HTTPS webhooks. Review/update the CSP if the app gains external scripts, fonts, or API hosts.

### Post-deploy verification

After pushing and waiting for Vercel to finish the production deployment:

1. Open `https://billflow-inky-iota.vercel.app/` and confirm the page loads in Demo Mode with an empty queue and no invoices.
2. Open `https://billflow-inky-iota.vercel.app/billflow-logo.png` directly; confirm the logo loads. The same root asset is used by the browser tab and the in-app brand. If it is missing, verify the file is included in the deployed project root.
3. With no queued files or results, click **Extract & Sync Invoices**, **Download CSV**, and **Clear results**. Extract should be disabled; the other actions should show their empty-state feedback without creating a download.
4. Click **Sample Receipt** and verify **BillFlow Demo Supplies**, **BF-DEMO-001**, **30 Nov 2026**, subtotal **₹1,000**, GST **₹180**, and total **₹1,180**. Reload and verify the processed result remains; Demo Mode must not contact n8n or show a Drive link.
5. Check the workspace at 1440 × 900 and 390 × 844. Confirm no horizontal scrolling and that upload controls, results, and settings remain usable.
6. Only after n8n is active and credentials/destination IDs are configured, use **Settings & Webhook** to save the production URL ending in `/webhook/billflow-extract`, the Google Sheet URL, and the matching passcode. Follow [N8N_WEBHOOK_SETUP.md](./N8N_WEBHOOK_SETUP.md) to verify CORS preflight, then upload one test invoice and confirm the n8n execution, Drive file, and Sheets row. Do not use a real customer invoice for this smoke test.

**Hosting cost note:** Do not promise commercial use at ₹0. Vercel's Hobby plan terms restrict it to personal, non-commercial use; confirm current provider terms and pricing for your intended use. The n8n host, Gemini usage, Google services, domain, and client support may also have costs or quotas.

## Push to GitHub

Create an empty GitHub repository first (without a README/license if you want to avoid an initial merge), then run these PowerShell commands from this project directory. Replace the remote URL if you chose a different repository name:

```powershell
git init -b main
git add -A
git commit -m "Build BillFlow AI invoice extraction demo"
git remote add origin https://github.com/Anish-vyronfounder/billflow-ai.git
git push -u origin main
```

If this folder is already a Git repository, do not rerun `git init` or `git remote add`; inspect `git status` and `git remote -v`, then commit and push to the intended remote.

## Project files

- `index.html` — standalone web application.
- `billflow-logo.png` — BillFlow AI brand logo and site icon.
- `vercel.json` — static deployment security headers.
- `BillFlow_Web_Upload_Webhook.json` — browser upload webhook workflow export.
- `Invoice_Expense_Extractor.json` — separate Drive-triggered workflow export.
- `N8N_WEBHOOK_SETUP.md` — separate live webhook workflow setup and QA.
- `Expense_Tracker_Headers.csv` — optional Google Sheets header row.
