-- StrideBanking Account Funding Schema (PostgreSQL 16+)
-- Follows DATABASE.md conventions: NUMERIC(19, 4), TIMESTAMPTZ, no ENUMs.

CREATE TABLE IF NOT EXISTS users_table (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  openbanking_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS items_table (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users_table(id) ON DELETE CASCADE,
  consent_id TEXT NOT NULL UNIQUE,
  item_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'good',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS accounts_table (
  id TEXT PRIMARY KEY,
  item_id UUID NOT NULL REFERENCES items_table(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  available_balance NUMERIC(19, 4) NOT NULL DEFAULT 0,
  current_balance NUMERIC(19, 4) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_funds_table (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE REFERENCES users_table(id) ON DELETE CASCADE,
  balance NUMERIC(19, 4) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'EGP',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS funding_transfers_table (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users_table(id) ON DELETE CASCADE,
  consent_id TEXT NOT NULL,
  amount NUMERIC(19, 4) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  signal_score INTEGER,
  decision TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
