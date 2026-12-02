# BillFlow AI

BillFlow AI is a live-first invoice and GST processing workspace for freelancers and small businesses. It defaults to Live Mode and connects to an n8n webhook for Gemini extraction, Google Drive file handling, and Google Sheets sync. Demo Mode remains available as an explicit, local-only preview.

## Architecture

- **Frontend:** `index.html` is a responsive, dependency-free single-page app. There is no build step or API key in the browser.
- **Runtime defaults:** `billflow-config.js` may contain a public default webhook URL for a managed deployment (set `webhookUrl` to an n8n host URL); the app's Settings value overrides it. Leave it blank for user-supplied settings. Never put passcodes or API keys in this file.
- **Branding:** `billflow-logo.png` is the production app logo and browser-tab icon; Vercel serves it as a static asset from the project root.
- **Live mode (default):** Sends one invoice at a time as `multipart/form-data` under the `data` field to the configured n8n production webhook, with the required `X-Access-Passcode` header. Paste an n8n host URL and the app adds `/webhook/billflow-extract`, or set a public default in `billflow-config.js` (never put secrets there). Optional Google Sheet and Drive folder links are parsed into per-request destination overrides; blank overrides use the workflow defaults.
- **Demo mode (explicit toggle):** Generates a valid sample PDF locally, downloads and queues it, then extracts the known BillFlow Demo Supplies invoice entirely in the browser. No webhook, Drive, or Sheets request is made. Results and the selected mode persist in browser storage.
- **Automation:** `BillFlow_Web_Upload_Webhook.json` is the importable HTTP upload workflow for this browser app. `Invoice_Expense_Extractor.json` remains a separate Drive-triggered workflow for folder-based automation.

## Features

- Drag-and-drop and batch upload for PDF, JPG/JPEG, PNG, and WEBP files.
- Demo/live mode toggle and a generated sample GST invoice PDF available in Demo Mode.
- Sequential per-file live webhook requests with a 30-second timeout, visible batch progress, actionable auth/CORS/response errors, and a per-file retry action.
- Invoice count, subtotal, GST, and grand-total KPIs; duplicate and subtotal-plus-tax math warnings.
- Accessible JSON details drawer that only shows a Google Drive link when a valid Drive file URL or ID is returned.
- Spreadsheet-ready CSV export with formula-injection protection and line items; empty actions announce accessible status messages.
- Webhook, Google Sheet, Drive folder, and tab settings stored in localStorage; the required `X-Access-Passcode` is held in sessionStorage for the current tab and survives reloads. Enforce it server-side with n8n Header Auth. Settings include a browser OPTIONS/CORS connection check.
- App-shell navigation separates the invoice Workspace, Settings & Webhook connection details, and a concise How It Works overview.

## Try it locally

1. Open `index.html` directly in a modern browser, or serve this folder over HTTP:

   ```powershell
   npx serve .
   ```

2. To preview locally without configuring n8n, use the mode switch to explicitly select **Demo Mode**.
3. Click **Sample Receipt** to generate and download `BillFlow-Sample-GST-Invoice.pdf`. It is also queued and processed automatically with the known sample values (BillFlow Demo Supplies, BF-DEMO-001, 30 Nov 2026, ₹1,000 subtotal, ₹180 GST, ₹1,180 total).
4. Alternatively, drop any supported local file and click **Extract & Sync Invoices**. Demo extraction is simulated locally and remains in this browser. Live Mode is the default; it requires a configured endpoint and passcode.

The generated PDF is clearly marked as a sample and is not a valid tax invoice. Demo mode does not inspect the uploaded document's actual contents.

## Configure live n8n processing

1. Import `BillFlow_Web_Upload_Webhook.json` into n8n. Bind client-owned Drive, Sheets, and Gemini credentials; set the default Drive folder, spreadsheet ID, and tab name. Never put the Gemini key in this frontend or a public workflow export.
2. Bind a Webhook Header Auth credential with header `X-Access-Passcode` and a private value. The workflow accepts `data` at `/webhook/billflow-extract`; its response is returned after Drive/Sheets work succeeds.
3. Keep the webhook upload folder separate from the `Invoice_Expense_Extractor.json` Drive-trigger inbox. The trigger workflow has no browser payload and uses its own defaults; use only one intake workflow per source folder.
4. Configure the n8n host/proxy to answer preflight with origin `https://billflow-inky-iota.vercel.app`, methods `POST, OPTIONS`, and headers `Content-Type, X-Access-Passcode`; expose `Access-Control-Allow-Methods` and `Access-Control-Allow-Headers` so the in-app diagnostic can verify them. The static Vercel site does not proxy the separate n8n origin.
5. In **Settings & Webhook**, paste the n8n host or full production URL, enter the matching passcode, and optionally paste a Sheet URL, Drive folder link/ID, and tab name to override n8n defaults. Input hints validate URLs and show parsed IDs immediately. Click **Test Connection / Preflight**; it checks the exact origin, OPTIONS response, POST/OPTIONS methods, and allowed request headers. A 401/403 on OPTIONS means the proxy must exempt preflight; a 401/403 on upload means the saved passcode does not match Header Auth. Only a real extraction validates the passcode against Header Auth.
6. With Demo Mode off, upload a small test invoice. Verify n8n execution, renamed Drive file, extracted response, and an appended row with the exact columns in `Expense_Tracker_Headers.csv`. Passcode stays in this tab's session storage; other settings are stored in localStorage.

The configured passcode is only a lightweight access gate; storing it in a visitor's browser is not a secret or substitute for server-side authentication and rate limiting. Treat the webhook URL as public, enforce Header Auth in n8n, and avoid processing sensitive customer documents until privacy, retention, access, and operational controls have been reviewed.

### Automated UI test expectations

Live Mode is the default, so tests for Demo Mode or the sample receipt must explicitly switch the mode control (`#demo-toggle`) to Demo Mode before checking sample-only controls or behavior. Tests for the default workspace should instead assert Live Mode and the setup-required status when no endpoint is configured. No TestSprite test definitions are stored in this repository; apply these expectations to the external TestSprite cases if they hard-code Demo Mode as the initial state.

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

1. Open `https://billflow-inky-iota.vercel.app/` and confirm the page loads in Live Mode with an empty queue and a clear setup-required status until the webhook URL and passcode are configured.
2. Open `https://billflow-inky-iota.vercel.app/billflow-logo.png` directly; confirm the logo loads. The same root asset is used by the browser tab and the in-app brand. If it is missing, verify the file is included in the deployed project root.
3. With no queued files or results, click **Extract & Sync Invoices**, **Download CSV**, and **Clear results**. Extract should be disabled; the other actions should show their empty-state feedback without creating a download.
4. Explicitly switch to Demo Mode to test **Sample Receipt**: verify **BillFlow Demo Supplies**, **BF-DEMO-001**, **30 Nov 2026**, subtotal **₹1,000**, GST **₹180**, and total **₹1,180**. Reload and verify the processed result remains; Demo Mode must not contact n8n or show a Drive link.
5. Check the workspace at 1440 × 900 and 390 × 844. Confirm no horizontal scrolling and that upload controls, results, and settings remain usable.
6. Only after n8n is active and credentials/destination IDs are configured, use **Settings & Webhook** to paste the n8n host or full production URL, enter the matching passcode, and optionally paste a Sheet URL, Drive folder link/ID, and tab name. Verify the parsed IDs, use **Test Connection / Preflight**, then upload one test invoice and confirm the n8n execution, Drive file, and Sheets row. The preflight check confirms CORS/header permission but cannot validate the passcode against Header Auth; the upload does that. Do not use a real customer invoice for this smoke test.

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
- `billflow-config.js` — optional public runtime defaults; do not store secrets here.
- `billflow-logo.png` — BillFlow AI brand logo and site icon.
- `vercel.json` — static deployment security headers.
- `BillFlow_Web_Upload_Webhook.json` — browser upload webhook workflow export.
- `Invoice_Expense_Extractor.json` — separate Drive-triggered workflow export.
- `N8N_WEBHOOK_SETUP.md` — separate live webhook workflow setup and QA.
- `Expense_Tracker_Headers.csv` — optional Google Sheets header row.
