import { randomUUID } from "node:crypto";
import { upsertAccounts } from "./store.mjs";

export const BASE_URL = (process.env.STRIDEBANKING_BASE_URL || "http://localhost:5080").replace(/\/+$/, "");
const CLIENT_ID = process.env.STRIDEBANKING_CLIENT_ID || "ob_sbx_demo";
const CLIENT_SECRET = process.env.STRIDEBANKING_CLIENT_SECRET || "sbx_secret_01";

let cachedOAuthToken = null;

export async function obRequest(apiPath, { method = "GET", body, token } = {}) {
  const res = await fetch(`${BASE_URL}${apiPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-fapi-interaction-id": randomUUID(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(json?.detail || json?.title || json?.message || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

export async function ensureOAuthToken() {
  if (cachedOAuthToken) return cachedOAuthToken;
  const oauth = await obRequest("/v1/oauth/token", {
    method: "POST",
    body: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, grantType: "client_credentials" },
  });
  cachedOAuthToken = oauth.accessToken;
  return cachedOAuthToken;
}

export async function refreshItemSnapshot(store, item) {
  const token = await ensureOAuthToken();
  const [snapshot, authData, identityData] = await Promise.all([
    obRequest(`/v1/snapshot/${item.consentId}`, { token }),
    obRequest(`/v1/auth?consentId=${item.consentId}`, { token }).catch(() => null),
    obRequest(`/v1/identity?consentId=${item.consentId}`, { token }).catch(() => null),
  ]);
  if (Array.isArray(snapshot?.accounts)) {
    upsertAccounts(store, item.id, snapshot.accounts);
  }
  return {
    accountsCount: snapshot?.accounts?.length ?? 0,
    auth: authData,
    identity: identityData,
  };
}
