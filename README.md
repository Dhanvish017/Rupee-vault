# Project E-Rupee — Programmable Digital Rupee Middleware (PoC)

A local, fully simulated demonstration of **purpose-bound money**: corporate funds that can only be spent by the right person (*who*), at approved merchant types (*where*), within a validity window (*when*), and — for vendors — only after a verified milestone (*trigger*). Unspent balances flow back to the treasury on expiry.

> This is a local proof of concept. It is **not** an RBI system, a real CBDC, a bank integration, or a production blockchain. No real money is involved.

## Quick start (Windows)

Requirements: [Python 3.11+](https://www.python.org/downloads/) and [Node.js 20+](https://nodejs.org/). Nothing else — the default database is a local SQLite file.

Double-click **`start.cmd`**, or from PowerShell in this folder:

```powershell
.\start.ps1
```

The script creates `.env`, installs dependencies, migrates and seeds the database, starts the API and UI in two windows, and opens `http://localhost:5173`. Re-running it is safe.

Sign in with an email and the `DEMO_PASSWORD` from `.env`, plus the check code in the image. The first time an account signs in, create a 6-digit sign-in code. Later sign-ins ask for that code after the password. The app then opens that person's own page: employees land on Overview, vendors on Invoices, Finance on Approvals, organization admins and the super admin on Organization. The sample password in `.env.example` is `LocalDemoPass123!`. After you change `.env`, run `python -m app.seed --reset-passwords` (this also clears the 6-digit sign-in code on the five demo accounts).

| Role | Login | What they do |
| --- | --- | --- |
| Employee | `employee@erupeer.local` | Spends a ₹30,000 travel allowance at approved merchants |
| Finance | `finance@erupeer.local` | Approves policies, exceptions, invoices; processes expiry |
| Organization Admin | `orgadmin@erupeer.local` | Creates employees, vendors, merchants, policies, allocations |
| Vendor | `vendor@erupeer.local` | Submits milestone invoices against a ₹20,000 escrow |
| Super Admin | `superadmin@erupeer.local` | Manages organizations and the simulated treasury |

## Five-minute demo walkthrough

1. **Employee** → Overview → pay ₹5,000 to *Northstar Air*. It settles instantly and appears in *Recent transactions* with a signed record hash.
2. **Employee** → pay ₹500 to *Unapproved Retail Demo*. It is **rejected** with the reason *"Merchant is not on the approved list."* Go to Transactions → *Request review* and give a justification.
3. **Finance** → Overview → *Payment exception requests* → *Approve & settle*. All controls (identity, budget, limit, validity, merchant verification) are re-checked before the money moves.
4. **Vendor** → Invoices & escrow → submit an invoice for ₹8,000 with a milestone description.
5. **Finance** → Invoices & escrow → *Approve milestone* → *Release escrow*. The vendor is paid from the locked escrow.
6. **Organization Admin** → Organization → the People and Policies lists show who has access and which rules are active. Create a policy (pick allowed merchants), then **Finance** → Approvals approves it, then **Org Admin** allocates funds against it.
7. **Finance** → Approvals can also retire a policy (new payments stop; history stays) and **Audit log** shows who did each step. *Export CSV/PDF* is on Invoices & escrow; Overview shows *Ledger integrity: Verified*.
8. **Password** in the top bar changes only your own sign-in (12+ characters). Demo accounts can be restored with `python -m app.seed --reset-passwords`.

Each role sees a short "how to use this" guide on its Overview page; hide it once you know the flow.

## What's inside

- **Backend**: FastAPI + Pydantic, SQLAlchemy 2, Alembic. SQLite by default, PostgreSQL supported.
- **Controls**: password hashing (Argon2), signed JWTs, role checks, organization scoping, request throttling.
- **Ledger**: Ed25519-signed transaction payloads, hash-linked append-only records, double-entry journal, verification that reports tampering.
- **Policy engine**: JSON-configured checks for beneficiary, verified merchant / MCC, budget and per-transaction limits, token owner / status / expiry, and milestone approval (`app/policy.py`).
- **Workflows**: travel allowance payments with rejection reasons, one-time exception review, vendor invoices with milestone approval and escrow release / refund, token transfer between employees, expiry returns to treasury, CSV / PDF reconciliation, audit events.
- **Frontend**: React + TypeScript (Vite), role-aware navigation, responsive layout, transaction search / filters, demo-account picker.

Out of scope for this PoC: real bank / RBI connectivity, subscription billing, external merchant identity verification, production key custody, WORM audit storage.

## Manual setup (if you prefer not to use the script)

```powershell
Copy-Item .env.example .env          # then set JWT_SECRET (and optionally DEMO_PASSWORD)
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload        # API on http://localhost:8000  (docs at /docs)
```

Second window:

```powershell
Set-Location .\frontend
npm install
npm run dev                          # UI on http://localhost:5173
```

### Using PostgreSQL instead of SQLite

Create a database (e.g. `project_eru`), set `DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/project_eru` in `.env`, then run `alembic upgrade head` and `python -m app.seed` again.

## Tests

```powershell
python -m pytest                     # backend (uses an isolated in-memory SQLite DB)
Set-Location .\frontend; npm run build   # type-check + production build of the UI
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| **"Email or password is incorrect"** for a demo account | The DB was seeded with a different `DEMO_PASSWORD` than the one now in `.env`. Run `python -m app.seed --reset-passwords` (or `.\start.ps1 -ResetPasswords`). |
| **"Cannot reach the API"** banner in the UI | The backend isn't running. Start it with `uvicorn app.main:app --reload` (or re-run `start.ps1`). |
| API fails on start with a PostgreSQL connection error | Either start PostgreSQL, or switch `.env` to the SQLite default `DATABASE_URL=sqlite:///./local_demo.db`. |
| `Set DEMO_PASSWORD to a local password of at least 12 characters` | Edit `DEMO_PASSWORD` in `.env`. |
| `Port 5173 is already in use` / `8000 in use` | Close the other process, or run `npm run dev -- --port 5174` and set `VITE_API_URL` accordingly. |
| `start.ps1 cannot be loaded because running scripts is disabled` | Use `start.cmd`, or run `powershell -ExecutionPolicy Bypass -File .\start.ps1`. |
| Want to start from a clean slate | Stop the API, delete `local_demo.db`, run `alembic upgrade head` and `python -m app.seed`. |

## Simulation and operational notes

- Transactions, including rejected attempts, refunds and expiry returns, are never deleted; corrections are compensating entries.
- Expiry processing is triggered explicitly by Finance ("Process expired balances") and is safe to repeat.
- The Ed25519 signing key is generated at `SIGNING_KEY_PATH` on first use. Deleting it will make existing ledger records fail verification (by design).
- Do not put real personal, financial or credential data into this demo. Configure TLS, managed secrets, durable audit storage, monitoring and a formal security review before any production use.
