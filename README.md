# Project E-Rupee

Programmable Digital Rupee Middleware is an **entirely local simulation** of corporate expense controls, conditional payments, vendor escrow, and reconciliation. It is not an RBI system, a real CBDC, a bank integration, or a production blockchain.

## Included in this PoC

- FastAPI + Pydantic API, PostgreSQL persistence through SQLAlchemy 2, and Alembic migrations.
- Password hashing, signed JWTs, role checks, organization scoping, request throttling, and environment-based secrets.
- Ed25519-signed transaction payloads and a hash-linked, double-entry simulated ledger. Verification reports tampering; this application does not claim database-level immutability.
- JSON-configured policy checks for beneficiary, verified merchant/MCC, budget and transaction limits, token owner/status/expiry, and required milestone approval.
- Travel allowance, payment requests and rejected-attempt reasons, invoice/milestone review, escrow release/refund, expiry returns, audit history, CSV/PDF reconciliation.
- React + TypeScript responsive dashboard with role-aware navigation, transaction search/date filtering, and ledger verification.
- Organization Admins can register merchants by MCC merchant type, then assign verified merchant types to an employee's expense policy before allocating funds. MCC examples are a practical selection aid; the merchant's assigned network MCC remains authoritative.

Some controls are represented as a focused PoC rather than a complete enterprise ERP. In particular, subscription billing, advanced policy editing, externally verified merchant identity, production key custody, and a production-grade audit/WORM store are out of scope.

## Requirements

- Python 3.11+
- Node.js 20.19+ (or 22.12+)
- PostgreSQL 14+ (or another PostgreSQL-compatible local instance)

## Windows PowerShell setup

Open PowerShell at this directory. Create a database (for example `project_eru`), then:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set `DATABASE_URL`, `JWT_SECRET`, and a local-only `DEMO_PASSWORD` in `.env`. Generate a suitable JWT secret with:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Start the API:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload
```

In a second PowerShell window:

```powershell
Set-Location .\frontend
npm install
npm run dev
```

Open `http://localhost:5173`. API documentation is at `http://localhost:8000/docs`.

Demo users (all use the `DEMO_PASSWORD` you set before running the seed command):

| Role | Login |
| --- | --- |
| Super Admin | `superadmin@erupeer.local` |
| Organization Admin | `orgadmin@erupeer.local` |
| Employee | `employee@erupeer.local` |
| Vendor | `vendor@erupeer.local` |
| Finance | `finance@erupeer.local` |

The seed command is repeatable and does not overwrite existing accounts. It creates an organization, demo merchants, a ₹30,000 employee travel allocation, a ₹20,000 vendor escrow example, and a local simulated treasury. `SIMULATED_TREASURY_BALANCE` is the opening amount; after the ₹50,000 demo issuance, the remaining unissued balance is available to fund future allocations.

## Tests

```powershell
python -m pytest
```

The backend tests use SQLite for an isolated local test database; normal application configuration defaults to PostgreSQL. The frontend production build can be checked with:

```powershell
Set-Location .\frontend
npm run build
```

## Simulation and operational notes

- Transactions, including failed payment attempts, refunds, and expiry returns, are retained as records. Corrections are compensating transactions; no endpoint deletes ledger history.
- Expiry processing is explicitly triggered with the finance-protected endpoint and is safe to repeat.
- The signing key is generated locally at the path in `SIGNING_KEY_PATH` when absent. Back up/protect it for repeatable local verification; do not use this development key handling in production.
- Do not put real personal, financial, or credentials data into this demo. Configure TLS, managed secrets, durable audit storage, security monitoring, and formal review before any production use.
