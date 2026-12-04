# StrideBanking — Pattern Account Funding

Full-stack **Account Funding** reference application inspired by `plaid/pattern-account-funding` and powered by StrideBanking (`/v1/`).

## Architecture
- **`client/`**: React + TypeScript + Vite + Tailwind CSS v4 + `@stridebanking/react` (port `3003`)
- **`server/`**: Zero-dependency Node.js HTTP + **SSE** server (port `5002`) with local JSON store fallback (`server/.data/funding-store.json`)
- **`database/init/create.sql`**: PostgreSQL 16+ schema (`users_table`, `items_table`, `accounts_table`, `app_funds_table`, `funding_transfers_table`)

## Key Capabilities
1. **Bank Linking & Update Mode**: Connect Egyptian banks via `@stridebanking/react` or Instant Sandbox Bank.
2. **Signal Return-Risk & Wallet Funding**: Evaluates `POST /v1/signal/evaluate` (`SIGNAL_RULESET_KEY`) before crediting `app_funds`.
3. **Egyptian Verification Suite**:
   - Confirmation of Payee (`POST /v1/beneficiaries/verify`)
   - Two-field IBAN + National ID Ownership (`POST /v1/accounts/verify-ownership`)
   - InstaPay Micro-Transfer Initiate & Confirm (`POST /v1/accounts/micro-verify/initiate` & `confirm`)
4. **Processor Tokens**: Partner PSP token creation (`POST /api/processor_token`).

## Run
```bash
cd StrideBanking/pattern-account-funding
cp .env.example .env
npm run server          # Terminal 1 (http://localhost:5002)
npm --prefix client install
npm run client          # Terminal 2 (http://localhost:3003)
```

### CLI Smoke Test (Optional)
```bash
npm start
```
