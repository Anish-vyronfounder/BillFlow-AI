# Live n8n Webhook: Production Hardening

Import [BillFlow_Web_Upload_Webhook.json](./BillFlow_Web_Upload_Webhook.json) for the browser-upload flow. The existing `Invoice_Expense_Extractor.json` remains a separate Drive-triggered automation and cannot receive browser uploads.

## Simplified setup flow

1. Import the webhook workflow and bind its Google Drive, Google Sheets, Gemini, and Header Auth credentials once. Set the default upload folder, spreadsheet ID, and tab name in the workflow.
2. In **Settings & Webhook**, paste either the n8n host URL (for example `https://n8n.example.com`) or the complete production webhook URL. BillFlow appends `/webhook/billflow-extract` when only the host is entered. Deployments can also set a public default in `billflow-config.js`; never put a passcode or API key in that file. For example, set its `webhookUrl` to `"https://n8n.example.com"` and redeploy.
3. Optionally paste a Google Sheet URL and Drive folder link/ID. BillFlow extracts and displays their IDs, then sends them as per-upload overrides. Leave either blank to use the workflow's configured default. A tab name can also override the default tab.
4. Save the private passcode in the app, then use **Test Connection / Preflight**. A successful check confirms the OPTIONS/CORS path is reachable and the browser is permitted to send the configured header. OPTIONS cannot prove that the private passcode matches n8n authentication; only an authorized extraction request can do that.
5. Upload a small test invoice with Demo Mode off and verify the execution, renamed Drive file, response fields, and appended row.

## Diagnose a failed connection or extraction

- **Preflight 401/403:** the proxy is applying Header Auth to `OPTIONS`. Let OPTIONS return 200/204 without authentication; keep Header Auth enforced on POST.
- **Preflight CORS failure or hidden allowlist:** allow the exact BillFlow origin, `POST, OPTIONS`, `Content-Type, X-Access-Passcode`, and expose `Access-Control-Allow-Methods` plus `Access-Control-Allow-Headers`. Do not add a trailing slash to the origin.
- **Upload 401/403:** re-enter the exact passcode used by the Webhook Header Auth credential, then save Settings. Do not share the value in logs or support messages.
- **Upload 5xx or non-JSON/HTML response:** inspect the n8n execution and reverse-proxy logs. Check Drive/Gemini/Sheets credentials, destination IDs/tab, and that both Respond to Webhook nodes return JSON only after the Sheets append.
- **Needs_Review:** inspect the result's JSON drawer/review reason; missing or ambiguous invoice data is intentionally not guessed. A failed network/auth request can be retried from its queue row after fixing settings.
- **Multiple files:** BillFlow sends queued files sequentially and reports the current count. This avoids concurrent destination writes and gives each failed file an independent retry action.

## 1. Import and configure the workflow

1. Import `BillFlow_Web_Upload_Webhook.json` into n8n. It is intentionally inactive and uses the `POST /webhook/billflow-extract` endpoint when activated.
2. On **Upload Invoice to Drive**, choose the client Drive credential and set `REPLACE_WITH_WEB_UPLOAD_DESTINATION_FOLDER_ID` to the default destination folder. The node accepts binary property `data` and keeps the original filename. A valid `driveFolderId` multipart field overrides this default for that request.
3. On both **Rename Processed Invoice** and **Upload Invoice to Drive**, select the client Google Drive credential.
4. On **Extract with Gemini**, configure an n8n Header Auth credential for header `x-goog-api-key` and select it. Never put the Gemini key in this frontend or a workflow expression.
5. On **Append Expense Row** and **Append Needs Review Row**, select the client Google Sheets credential and set `REPLACE_WITH_EXPENSE_TRACKER_SHEET_ID` and `REPLACE_WITH_EXPENSE_TRACKER_TAB_NAME`. Confirm the tab's exact headers match `Expense_Tracker_Headers.csv`: `Date`, `Vendor`, `Invoice_Number`, `Subtotal`, `GST_Tax`, `Total_Amount`, `Currency`, `Drive_File_Link`, `Status`, `Line_Items_JSON`. Request `spreadsheetId` and `sheetTab` fields override the workflow defaults.
6. **Webhook authentication is set to Header Auth in the exported workflow.** Create an n8n Header Auth credential with the exact header name `X-Access-Passcode` and a private passcode value, then select that credential on the Webhook node. Enter the same value in the app's Settings & Webhook panel; the frontend requires a passcode before live extraction. Never store the passcode in a workflow Code node or commit it to Git.

The workflow runs Drive upload and Gemini extraction from the same incoming binary, joins their outputs by position, and normalizes the extraction. The **Processed** branch renames the Drive file, appends the Sheets row, then responds. The **Needs_Review** branch leaves the Drive filename unchanged, appends the review row, then responds. Each branch has its own **Respond to Webhook** node and returns the frontend's ten required fields plus `line_items`. Gemini extracts `description`, `quantity`, `unit_price`, `amount`, and `gst_tax` per line item; the workflows save the array as JSON in the `Line_Items_JSON` sheet column.

The original Drive-triggered workflow remains available for folder-based automation. It has no browser payload, so it uses its own bound Drive inbox and workflow-level Sheets defaults; per-upload overrides apply only to the browser webhook flow. Keep the Drive-trigger inbox different from `REPLACE_WITH_WEB_UPLOAD_DESTINATION_FOLDER_ID`; otherwise each browser upload could also be picked up by the Drive trigger and processed twice. Both exports are inactive templates. Bind credentials and IDs, test each workflow independently, and activate only the intake flow you intend to use (never two flows on the same incoming folder).

The frontend limits files to 15 MB, below n8n's documented 16 MB Webhook payload limit, leaving room for multipart request overhead. Self-hosted n8n can change its limit with `N8N_PAYLOAD_SIZE_MAX`; verify the deployed instance limit before raising the frontend cap.

## 2. Optional Code node for a manually built workflow

The imported workflow already contains the cloned **Normalize Invoice** Code node. Use the script below only when building a separate workflow manually. It tolerates Gemini's `candidates[].content.parts[].text`, direct JSON, and a string response body. It treats ambiguous numeric dates as Indian `DD/MM/YYYY`, returns null for unparseable fields, and routes missing date/vendor/total to review instead of throwing.

```javascript
const input = $input.item;
const root = input.json ?? {};
const webhookItem = $("Webhook").first();
const uploadedItem = $("Upload Invoice to Drive").first();

function parseJsonText(value) {
  const cleaned = value
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  return JSON.parse(cleaned);
}

function getExtraction(value) {
  let candidate = value;
  if (candidate?.body !== undefined) candidate = candidate.body;

  if (typeof candidate === "string") {
    try {
      candidate = parseJsonText(candidate);
    } catch {
      return null;
    }
  }

  const parts = candidate?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    const text = parts.map((part) => part.text ?? "").join("").trim();
    try {
      return parseJsonText(text);
    } catch {
      return null;
    }
  }

  const textPayload = candidate?.text ?? candidate?.response ?? candidate?.output;
  if (typeof textPayload === "string") {
    try {
      return parseJsonText(textPayload);
    } catch {
      return null;
    }
  }

  return candidate && typeof candidate === "object" && !Array.isArray(candidate)
    ? candidate
    : null;
}

function firstValue(object, names) {
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(object ?? {}, name)) {
      return object[name];
    }
  }
  return null;
}

function cleanText(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return !text || /^null$/i.test(text) ? null : text;
}

function cleanNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  let text = String(value).trim();
  if (!text || /^null$/i.test(text)) return null;
  const negative = /^\(.*\)$/.test(text);
  text = text
    .replace(/\b(?:INR|USD|EUR|GBP)\b/gi, "")
    .replace(/[₹$€£,\s]/g, "")
    .replace(/[()]/g, "");
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) return null;

  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return null;
  return negative ? -Math.abs(parsed) : parsed;
}

function isoDate(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) return null;
  return date.toISOString().slice(0, 10);
}

function cleanDate(value) {
  const text = cleanText(value);
  if (!text) return null;

  let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (match) return isoDate(match[1], match[2], match[3]);

  // Indian invoice convention: DD/MM/YYYY (not locale-dependent JS parsing).
  match = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (match) {
    let year = Number(match[3]);
    if (year < 100) year += year < 70 ? 2000 : 1900;
    return isoDate(year, match[2], match[1]);
  }

  const monthNames = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10,
    october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  match = text.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[,\s-]+(\d{4})$/);
  if (match && monthNames[match[2].toLowerCase()]) {
    return isoDate(match[3], monthNames[match[2].toLowerCase()], match[1]);
  }
  return null;
}

function safeFilenamePart(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 70) || "Unknown";
}

const extraction = getExtraction(root);
const date = cleanDate(firstValue(extraction, ["date", "Date", "invoice_date"]));
const vendor = cleanText(firstValue(extraction, ["vendor", "Vendor", "vendor_name", "supplier"]));
const invoice_number = cleanText(firstValue(extraction, ["invoice_number", "Invoice_Number", "invoiceNumber", "invoice_no"]));
const subtotal = cleanNumber(firstValue(extraction, ["subtotal", "Subtotal", "sub_total"]));
const gst_tax = cleanNumber(firstValue(extraction, ["gst_tax", "GST_Tax", "gst", "tax", "tax_amount"]));
const total_amount = cleanNumber(firstValue(extraction, ["total_amount", "Total_Amount", "totalAmount", "total"]));
const currency = cleanText(firstValue(extraction, ["currency", "Currency"]))?.toUpperCase() ?? null;

const binary = webhookItem.binary?.data ?? input.binary?.data;
const originalName = binary?.fileName ?? "invoice";
const extension = originalName.match(/\.[^.]+$/)?.[0] ?? "";
const file_id = uploadedItem.json?.id ?? uploadedItem.json?.fileId ?? null;
const drive_link = uploadedItem.json?.webViewLink ??
  (file_id ? `https://drive.google.com/open?id=${encodeURIComponent(file_id)}` : null);

const status = date && vendor && total_amount !== null
  ? "Processed"
  : "Needs_Review";
const safeVendor = safeFilenamePart(vendor);
const safeAmount = total_amount === null
  ? ""
  : `_${total_amount.toFixed(2).replace(/\.?0+$/, "")}`;
const renamed_file = status === "Processed"
  ? `${date}_${safeVendor}${safeAmount}${extension}`
  : originalName;

return {
  json: {
    date,
    vendor,
    invoice_number,
    subtotal,
    gst_tax,
    total_amount,
    currency,
    renamed_file,
    drive_link,
    status,
  },
};
```

In the Code node's **Settings**, keep **On Error** set to **Stop Workflow** for programming/integration errors. This script returns `Needs_Review` for bad/missing extraction JSON rather than throwing. Configure the Gemini HTTP Request node's error handling to continue to this Code node only if you also want API errors converted into a review item; otherwise API/network failures correctly fail the execution and return non-200.

## 3. Webhook and response contract

The imported workflow already has one **Webhook** trigger and separate **Respond Success** / **Respond Needs Review** nodes. The trigger is configured as:

- HTTP Method: `POST`
- Path: `billflow-extract`
- Respond: **Using Respond to Webhook Node**
- Options → **Binary Property**: `data`
- Options → **Allowed Origins (CORS)**: `https://billflow-inky-iota.vercel.app` for this deployment. Update it if you use a Vercel preview URL or custom domain.

Both response nodes are configured to return the same JSON object after their respective Google Sheets append. The required frontend contract is the first ten fields; `line_items` is an additional array for the invoice detail drawer/CSV:

- Respond With: **JSON**
- Response Code: `200`
- Response Body:

```javascript
={{ {
  date: $('Normalize Invoice').item.json.date,
  vendor: $('Normalize Invoice').item.json.vendor,
  invoice_number: $('Normalize Invoice').item.json.invoice_number,
  subtotal: $('Normalize Invoice').item.json.subtotal,
  gst_tax: $('Normalize Invoice').item.json.gst_tax,
  total_amount: $('Normalize Invoice').item.json.total_amount,
  currency: $('Normalize Invoice').item.json.currency,
  renamed_file: $('Normalize Invoice').item.json.safeFileName ?? $('Normalize Invoice').item.json.originalName,
  drive_link: $('Normalize Invoice').item.json.fileLink,
  status: $('Normalize Invoice').item.json.status,
  line_items: $('Normalize Invoice').item.json.line_items
} }}
```

- Options → Response Headers:
  - `Content-Type`: `application/json`
  - `Access-Control-Allow-Origin`: `https://billflow-inky-iota.vercel.app`
  - `Access-Control-Allow-Methods`: `POST, OPTIONS`
  - `Access-Control-Allow-Headers`: `Content-Type, X-Access-Passcode`

`X-Access-Passcode` is included because `index.html` sends that custom header in live mode; allowing only `Content-Type` would fail the browser's preflight. If you remove the passcode header from the frontend and n8n authentication, `Content-Type` alone is sufficient.

Respond only after Google Sheets append succeeds. If the workflow fails before the response node, n8n should return a non-200 and the frontend will display an error row.

**CORS preflight:** The passcode header causes the browser to send an `OPTIONS` preflight before `POST`. The current n8n Webhook node method selector does not include `OPTIONS`; its Allowed Origins setting and Respond to Webhook headers do not answer that preflight. Configure the n8n hosting layer or reverse proxy to answer `OPTIONS` with the exact app origin, `POST, OPTIONS`, and `Content-Type, X-Access-Passcode`, and forward `POST` to n8n. The Settings connection test also reads the method/header allowlists, so expose `Access-Control-Allow-Methods` and `Access-Control-Allow-Headers` to the browser. The included `vercel.json` serves the static frontend; it is not a proxy for the separately hosted n8n origin and cannot answer that origin's preflight. Do not assume a successful curl POST proves browser CORS works.

For an Nginx reverse proxy in front of n8n, adapt this exact-path example to your TLS server and upstream address. The proxy owns the CORS headers on both preflight and POST responses, hides duplicate CORS headers from n8n, answers preflight without requiring the passcode, and forwards POST (including `X-Access-Passcode`) to n8n for Header Auth:

```nginx
location = /webhook/billflow-extract {
    proxy_hide_header Access-Control-Allow-Origin;
    proxy_hide_header Access-Control-Allow-Methods;
    proxy_hide_header Access-Control-Allow-Headers;
    proxy_hide_header Access-Control-Expose-Headers;

    add_header Access-Control-Allow-Origin "https://billflow-inky-iota.vercel.app" always;
    add_header Access-Control-Allow-Methods "POST, OPTIONS" always;
    add_header Access-Control-Allow-Headers "Content-Type, X-Access-Passcode" always;
    add_header Access-Control-Expose-Headers "Access-Control-Allow-Methods, Access-Control-Allow-Headers" always;
    add_header Access-Control-Max-Age "86400" always;

    if ($request_method = OPTIONS) {
        return 204;
    }

    proxy_pass http://127.0.0.1:5678;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

If your n8n provider does not expose a reverse proxy, use its documented CORS/preflight feature or place a controlled API gateway in front of n8n. Do not add CORS headers to the Vercel static app as a substitute.

## 4. Vercel deploy and HTTPS smoke tests

The static page has no build step or npm dependencies. From PowerShell in this project folder:

```powershell
npx vercel@latest login
npx vercel@latest
npx vercel@latest deploy --prod
```

Follow the CLI prompts to link/create the project; use the repository root as the project root and leave the build command/output directory empty. Copy the resulting HTTPS production URL, then set `$AppOrigin` below to that exact origin (no trailing slash). `.html` and the n8n workflow do not contain client secrets.

> **Commercial-plan note:** Vercel Hobby is free but its current terms restrict it to personal or non-commercial use. A product sold to business clients should not use Hobby for production; use a plan whose terms permit commercial use or a commercial-friendly static host. Also, a public, always-on HTTPS n8n instance and domain are not guaranteed to cost ₹0. A free demo is achievable; a reliable sellable service at zero operating cost is not guaranteed.

Set test values in PowerShell:

```powershell
$ErrorActionPreference = 'Stop'
$AppOrigin = 'https://YOUR-PROJECT.vercel.app'
$WebhookUrl = 'https://YOUR-N8N-HOST/webhook/billflow-extract'
$Passcode = Read-Host 'Prospect access passcode'
$Invoice = 'C:\path\to\clean-gst-invoice.pdf'
```

Check the browser preflight. Expected: a successful 2xx/204 response with `Access-Control-Allow-Origin` matching the app origin (or `*`), `Access-Control-Allow-Methods` including `POST`, and `Access-Control-Allow-Headers` including `X-Access-Passcode`.

```powershell
curl.exe -i -X OPTIONS $WebhookUrl `
  -H "Origin: $AppOrigin" `
  -H 'Access-Control-Request-Method: POST' `
  -H 'Access-Control-Request-Headers: x-access-passcode'
```

Check the actual HTTPS binary upload and response contract:

```powershell
curl.exe -i -X POST $WebhookUrl `
  -H "Origin: $AppOrigin" `
  -H "X-Access-Passcode: $Passcode" `
  -H 'Accept: application/json' `
  -F "data=@$Invoice;type=application/pdf"
```

Expect HTTP `200`, `Content-Type: application/json`, and all ten response keys from section 3. Confirm the n8n execution shows a binary property named `data`, not a JSON string or base64 text field. An incorrect passcode should return `401`/`403`; a browser CORS failure often appears as a network error even though a curl request succeeds.

## 5. Three-invoice QA

Use three test documents you are authorized to process: a clear GST PDF, a tilted mobile receipt photo, and a second copy of the first invoice. Live Mode is the default. Set the production webhook URL and passcode in Settings, then clear the browser results before the test.

1. **Clean GST PDF:** upload the PDF. Expect one `Processed` row with normalized date, vendor, invoice number, subtotal, GST, total, renamed file and Drive link. Check that subtotal + GST is within ₹1 of total; if not, expect the warning badge.
2. **Tilted phone receipt:** upload the image. Accept `Needs_Review` if vendor/total/date cannot be read; it must not be silently treated as a successful extraction. Confirm the original remains in Drive and the review reason is visible in the JSON drawer.
3. **Duplicate bill:** upload the same PDF again in the same browser tab/session. Both matching rows should display a yellow **Possible Duplicate** badge (same normalized vendor + invoice number). Duplicates are warnings only; the app does not block the upload or delete either sheet row.

Also verify: wrong or missing passcode is rejected by n8n when Header Auth is enabled; an unreachable webhook produces a network error; a response over 30 seconds aborts; `201`/`204` is rejected because the UI contract requires `200`; malformed JSON is marked for review; a new tab does not inherit the passcode; and demo mode still works without any n8n URL or passcode.

## References

- [n8n Webhook node: CORS, binary input, authentication, and response modes](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/)
- [n8n Respond to Webhook node: JSON responses, headers, and status codes](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.respondtowebhook/)
- [Vercel Hobby plan terms](https://vercel.com/legal/terms) — personal/non-commercial use restriction.
