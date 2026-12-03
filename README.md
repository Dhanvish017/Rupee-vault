# Project E-Rupee — Programmable Digital Rupee & Corporate Treasury Platform (PoC)

A corporate treasury, programmable allowance, and automated vendor/payroll payout application built with **Node.js + Express + SQLite** and **React + TypeScript + Vite**, integrated with **Razorpay** & **RazorpayX (Test Mode ONLY)**.

> **Test Mode Notice:** This application operates strictly in local PoC / **Razorpay TEST MODE**. Live bank payouts are explicitly blocked in code.

---

## Tech Stack

- **Backend (`backend-node/`)**: Node.js 20+, Express 5, SQLite (`better-sqlite3` stored at `database/erupee_sqlite.db`), Axios, `bcryptjs`, `jsonwebtoken`, `nodemailer`, AES-256-GCM encryption (`backend-node/utils/crypto.js`).
- **Frontend (`frontend/`)**: React 18, TypeScript, Vite 8.
- **Payments & Payouts**: Razorpay Payment Links & Checkout (`UPI`, `Cards`, `Net banking`, `Wallets` active; `eRupee` marked *Coming soon*) and RazorpayX Test Mode APIs (`Contacts`, `Fund Accounts`, `Payouts`, and HMAC-SHA256 verified Webhooks).

---

## Quick Start (Windows)

Requirements: [Node.js 20+](https://nodejs.org/). No external database service is required — SQLite initializes and seeds automatically on backend startup.

Double-click **`start.cmd`**, or run from PowerShell:

```powershell
.\start.ps1
```

Or start backend and frontend manually in two terminals:

```powershell
# Terminal 1: Start Node.js + SQLite API (http://localhost:8000)
npm run start:backend

# Terminal 2: Start React + Vite UI (http://localhost:5173)
npm run start:frontend
```

---

## Project Layout

```text
ERP_DUMMY 2/
├── backend-node/
│   ├── db.js                    # SQLite connection, schema & initial seeding
│   ├── server.js                # Express app entry point (port 8000) + webhook rawBody capture
│   ├── middleware/
│   │   └── auth.js              # JWT authentication & role guards
│   ├── routes/
│   │   ├── auth.js              # Captcha, login, email MFA verification
│   │   ├── superadmin.js        # Platform-level org & plan management
│   │   ├── organization.js      # Org Admin: employees, departments, vendors, policies, services
│   │   ├── admin.js             # Finance approvals, policies, budgets, transactions
│   │   ├── company.js           # Company UI collections & synced employee records
│   │   ├── employee.js          # Employee wallet & merchant transactions
│   │   ├── payments.js          # Gateway config, checkout orders & Razorpay test payment links
│   │   └── payroll.js           # RazorpayX beneficiary registration, payroll runs, payouts & webhooks
│   ├── services/
│   │   ├── razorpayx.js         # RazorpayX Test Mode client + HMAC webhook verifier
│   │   └── employeeSync.js      # Designation salary mapping & encrypted beneficiary sync
│   ├── scripts/
│   │   └── test-razorpayx.js    # Connectivity & webhook signature self-test
│   └── utils/
│       ├── captchaPng.js        # Server captcha generator
│       ├── crypto.js            # AES-256-GCM encryption & account masking utilities
│       └── mailer.js            # SMTP email MFA sender
├── database/
│   └── erupee_sqlite.db         # Self-contained SQLite WAL database
├── frontend/
│   └── src/
│       ├── screens/
│       │   ├── admin/org/       # Organization Admin portal (OrgEmployees, OrgPolicies, OrgServices, etc.)
│       │   ├── admin/           # Finance & Super Admin views
│       │   ├── employee/        # Employee dashboard
│       │   └── services/        # Finance Quick Actions & service flows (BillPayFlow, SecurityFlow, PayScreen, etc.)
│       └── lib/                 # Typed API clients (auth, orgadmin, payroll, gateway, ledger)
├── .env                         # Local configuration & RazorpayX test credentials
├── package.json                 # Backend scripts & dependencies
├── start.cmd / start.ps1        # One-command local launcher
```

---

## Seeded Demo Accounts

Sign in at `http://localhost:5173` using the account email, password, image captcha, and 6-digit email verification code (`backend-node/db.js`):

| Role | Email | Default Password / Env Override | Purpose |
| --- | --- | --- | --- |
| Super Admin | `sannikumar1732003@gmail.com` | `SUPERADMIN_PASSWORD` | Manage organizations, plans & platform overview |
| Organization Admin | `admin@erupee.local` | `DEMO_PASSWORD` | Manage employees, departments, vendors, services & create budget policies |
| Finance | `spandanaindira02@gmail.com` | `FINANCE_PASSWORD` | Review/approve/reject budget policies, pay bills & execute test salary payroll |
| Employee | `employee@erupee.local` | `DEMO_PASSWORD` | View allowances & spend at permitted merchants |

Additional organizations and users can be created through the UI (such as Org 2 **Sreekar** stored in SQLite).

---

## Current Implemented Features

### 1. Authentication & Organization Isolation
- Captcha + Password + 6-digit email MFA verification (`POST /api/auth/captcha`, `/api/auth/login`, `/api/auth/verify-mfa`).
- JWT Bearer authentication with role checks (`super_admin`, `org_admin`, `finance`, `employee`, `vendor`).
- Strict `organization_id` isolation across employee records, policies, transactions, payroll runs, and payout history.

### 2. Organization Admin & Dynamic Service Controls
- **Enterprise Services & Modules**: Toggling services in Org Admin automatically shows or hides corresponding service tiles in Finance **Quick Actions** and **Home** (the standalone **Utilities** tile has been removed from Quick Actions).
- **Employee Management** (`OrgEmployees.tsx`): Create/edit/enable/disable employees, reset credentials, store encrypted bank account details, and register employees as **RazorpayX Beneficiaries (Test Mode)**.
- **Dual-Control Maker-Checker Budget Policies**: Org Admin creates corporate allowance policies selecting specific employees and verified vendors/merchants, tracking live stage status without self-approval.

### 3. Finance Dashboard, Policy Approvals & Bill Payments
- **Policy Approvals**: Pending policies created by Org Admin appear for manual Finance review with a **View Policy** workflow where Finance can **Approve & Allocate** directly or **Reject** with a mandatory rejection reason, alongside a history of earlier approved/rejected policies.
- **Pay Using Options** (`PayScreen.tsx`): Button selector for **UPI**, **Cards**, **Net banking**, and **Wallets** powered by Razorpay, plus **eRupee** (`Coming soon`).
- **Drinking Water Test Payment Link Demo** (`BillPayFlow.tsx`): Includes a **Razorpay Test Payment Link (Demo)** card (`plink_U6lTbMUWvpPlOj` -> `https://razorpay.com/payment-link/plink_U6lTbMUWvpPlOj/test`) that opens Razorpay Test Checkout and verifies/records completed payments via `GET /api/payments/payment-links/:plinkId` and `POST /api/payments/payment-links/:plinkId/verify`.

### 4. RazorpayX Salary Payroll (`TEST MODE ONLY`)
Implemented in `backend-node/routes/payroll.js`, `backend-node/services/razorpayx.js`, `frontend/src/screens/services/SecurityFlow.tsx`, and `frontend/src/screens/services/Employees.tsx`:
1. **Employee Beneficiary Registration**:
   - Encrypts bank account numbers at rest (`v1:...` AES-256-GCM) and returns masked numbers (`••••XXXX`).
   - Registers employees as RazorpayX Contacts (`POST /v1/contacts`) and Bank Fund Accounts (`POST /v1/fund_accounts`), preventing duplicate registrations (`409 Conflict`).
2. **Salary Payroll Generation**:
   - Calculates monthly gross salaries server-side from designation grades (`T1`–`E3`: ₹18,000–₹50,000).
   - Supports multi-employee selection, payroll preview, `payroll_runs`, and `payroll_items` creation in SQLite.
3. **Test Payout Execution**:
   - Executes individual INR payouts via RazorpayX `POST /v1/payouts` with unique per-item `X-Payout-Idempotency` headers and atomic SQLite duplicate guards.
   - Blocks live keys (`rzp_live_*`) or non-test mode, handles missing `RAZORPAYX_ACCOUNT_NUMBER` or API failures without fabricating payout IDs, and marks timeouts/5xx responses safely as `uncertain`.
4. **Payout Status Tracking & Webhooks**:
   - Tracks `pending`, `queued`, `processing`, `processed`, `failed`, `reversed`, and `uncertain`.
   - `POST /api/webhooks/razorpayx` verifies `x-razorpay-signature` via HMAC-SHA256 over `req.rawBody` and updates SQLite `payroll_items`, `payroll_runs`, and `payout_events`.
   - Includes manual run/item sync (`POST /api/payroll/runs/:id/sync`) and filterable payment history (`GET /api/payroll/history`).

---

## Environment Configuration (`.env`)

Key variables used by the Node.js backend:

- **Core**: `JWT_SECRET`, `ACCESS_TOKEN_MINUTES`, `DEMO_PASSWORD`, `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, `FINANCE_EMAIL`, `FINANCE_PASSWORD`, `BANK_ENCRYPTION_KEY` (optional override; falls back cleanly to SHA-256 of `JWT_SECRET`), `FRONTEND_ORIGIN`.
- **SMTP Email MFA**: `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_USE_TLS`, `SMTP_USE_SSL`.
- **RazorpayX (Test Mode)**:
  - `RAZORPAYX_KEY_ID` (`rzp_test_...`)
  - `RAZORPAYX_KEY_SECRET`
  - `RAZORPAYX_MODE=test`
  - `RAZORPAYX_ACCOUNT_NUMBER` *(required to execute `/v1/payouts`; must be an activated RazorpayX Test Mode virtual/current account number from `x.razorpay.com`)*
  - `RAZORPAYX_WEBHOOK_SECRET` *(required for `/api/webhooks/razorpayx` HMAC-SHA256 verification)*

---

## Testing & Verification Commands

```powershell
# 1. Verify RazorpayX Test API connection & webhook signature guard
node backend-node/scripts/test-razorpayx.js

# 2. Type-check and build the React + TypeScript frontend
npm --prefix frontend run build

# 3. Check backend API health
curl.exe http://localhost:8000/api/health
```

---

## Troubleshooting

| Symptom | Resolution |
| --- | --- |
| `RAZORPAYX_ACCOUNT_NUMBER is missing from .env` on salary payout | Open **x.razorpay.com** in **Test Mode** -> activate RazorpayX if not yet enabled -> copy your Test Mode account number under *My Account & Settings -> Banking*, add `RAZORPAYX_ACCOUNT_NUMBER=...` to `.env`, and restart `node backend-node/server.js`. |
| `/v1/payouts` returns `Access to requested resource not available` or `400` | Your `rzp_test_*` keys come from standard Razorpay PG and need **RazorpayX Payouts** enabled on `x.razorpay.com`. Standard Payment Links (`plink_*`) and `/contacts` / `/fund_accounts` work independently. |
| Frontend cannot reach API (`localhost:8000`) | Start the backend with `npm run start:backend` and verify `http://localhost:8000/api/health` returns `{"status":"ok"}`. |
| Drinking Water Payment Link says `created` on Verify | Click **Pay via Razorpay Test Link ↗**, complete checkout in Razorpay Test Mode first, then click **Verify & Record Test Payment**. |
| `start.ps1` blocked by PowerShell execution policy | Run `start.cmd` or `powershell -ExecutionPolicy Bypass -File .\start.ps1`. |
