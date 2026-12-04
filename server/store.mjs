import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, ".data");
const STORE_PATH = path.join(DATA_DIR, "funding-store.json");

function defaultData() {
  const demoUserId = randomUUID();
  return {
    users: [{ id: demoUserId, username: "demo_investor", openbankingUserId: null, createdAt: new Date().toISOString() }],
    items: [],
    accounts: [],
    appFunds: [{ userId: demoUserId, balance: 0, currency: "EGP", updatedAt: new Date().toISOString() }],
    transfers: [],
  };
}

export function loadStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    const initial = defaultData();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
}

export function saveStore(data) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2));
}

export function getOrCreateAppFunds(store, userId) {
  let row = store.appFunds.find((f) => f.userId === userId);
  if (!row) {
    row = { userId, balance: 0, currency: "EGP", updatedAt: new Date().toISOString() };
    store.appFunds.push(row);
  }
  return row;
}

export function upsertAccounts(store, itemRecordId, accounts) {
  const next = store.accounts.filter((a) => a.itemRecordId !== itemRecordId);
  for (const acc of accounts) {
    next.push({
      id: acc.accountId || acc.id || randomUUID(),
      itemRecordId,
      name: acc.name || acc.nickname || "Account",
      accountType: acc.type || acc.accountType || "depository",
      currency: acc.currency || "EGP",
      availableBalance: Number(acc.availableBalance ?? acc.balances?.available ?? 0),
      currentBalance: Number(acc.currentBalance ?? acc.balances?.current ?? acc.balance ?? 0),
      updatedAt: new Date().toISOString(),
    });
  }
  store.accounts = next;
}
