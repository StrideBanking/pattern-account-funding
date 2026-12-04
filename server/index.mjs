import http from "node:http";
import { randomUUID } from "node:crypto";
import { getOrCreateAppFunds, loadStore, saveStore } from "./store.mjs";
import { BASE_URL, ensureOAuthToken, obRequest, refreshItemSnapshot } from "./openbanking.mjs";

const PORT = Number(process.env.SERVER_PORT || 5002);
const REDIRECT_URI = (process.env.STRIDEBANKING_REDIRECT_URI || "").trim();
const WEBHOOK_URL = (process.env.STRIDEBANKING_WEBHOOK_URL || "").trim();
const SIGNAL_RULESET_KEY = process.env.SIGNAL_RULESET_KEY || "default";

const sseClients = new Set();

function broadcast(event, payload) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  });
  res.end(JSON.stringify(payload));
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});

  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const route = url.pathname;
  const store = loadStore();

  try {
    if (req.method === "GET" && route === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });
      res.write(`event: CONNECTED\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }

    // Users
    if (req.method === "GET" && route === "/api/users") {
      return sendJson(res, 200, { users: store.users, baseUrl: BASE_URL });
    }
    if (req.method === "POST" && route === "/api/users") {
      const { username } = await readJson(req);
      if (!username) return sendJson(res, 400, { error: "username is required" });
      if (store.users.some((u) => u.username === username)) {
        return sendJson(res, 409, { error: "username already exists" });
      }
      const user = {
        id: randomUUID(),
        username,
        openbankingUserId: null,
        createdAt: new Date().toISOString(),
      };
      store.users.push(user);
      getOrCreateAppFunds(store, user.id);
      saveStore(store);
      return sendJson(res, 201, user);
    }
    if (req.method === "DELETE" && route.startsWith("/api/users/")) {
      const userId = route.split("/")[3];
      const itemIds = new Set(store.items.filter((i) => i.userId === userId).map((i) => i.id));
      store.users = store.users.filter((u) => u.id !== userId);
      store.items = store.items.filter((i) => i.userId !== userId);
      store.accounts = store.accounts.filter((a) => !itemIds.has(a.itemRecordId));
      store.appFunds = store.appFunds.filter((f) => f.userId !== userId);
      store.transfers = store.transfers.filter((t) => t.userId !== userId);
      saveStore(store);
      return sendJson(res, 200, { deleted: true });
    }

    // Link Tokens
    if (req.method === "POST" && route === "/api/link_tokens") {
      const { userId, existingConsentId } = await readJson(req);
      const token = await ensureOAuthToken();
      const link = await obRequest("/v1/link/tokens", {
        method: "POST",
        token,
        body: {
          clientName: "StrideBanking Account Funding",
          products: ["auth", "identity", "balance", "signal"],
          language: "en",
          countryCode: "EG",
          ...(existingConsentId ? { existingConsentId } : {}),
          ...(REDIRECT_URI ? { redirectUri: REDIRECT_URI } : {}),
          ...(WEBHOOK_URL ? { webhookUrl: WEBHOOK_URL } : {}),
          clientUserId: userId,
        },
      });
      return sendJson(res, 200, { link_token: link.linkToken, base_url: BASE_URL });
    }

    // Items & Accounts
    if (req.method === "GET" && route === "/api/items") {
      const userId = url.searchParams.get("userId");
      return sendJson(res, 200, { items: store.items.filter((i) => !userId || i.userId === userId) });
    }
    if (req.method === "POST" && route === "/api/items/exchange") {
      const { userId, publicToken, consentId, providerId = "NBE" } = await readJson(req);
      const token = await ensureOAuthToken();
      let resolvedConsent = consentId;
      let resolvedItemId = `item_${randomUUID().slice(0, 8)}`;
      let resolvedProvider = providerId;

      if (publicToken) {
        const ex = await obRequest("/v1/link/public-token/exchange", {
          method: "POST",
          token,
          body: { publicToken },
        });
        resolvedConsent = ex.consentId;
        resolvedItemId = ex.itemId;
        resolvedProvider = ex.providerId || resolvedProvider;
      }

      let item = store.items.find((i) => i.consentId === resolvedConsent);
      if (!item) {
        item = {
          id: randomUUID(),
          userId,
          consentId: resolvedConsent,
          itemId: resolvedItemId,
          providerId: resolvedProvider,
          status: "good",
          createdAt: new Date().toISOString(),
        };
        store.items.push(item);
      } else {
        item.status = "good";
      }

      const details = await refreshItemSnapshot(store, item);
      saveStore(store);
      broadcast("ITEM_LINKED", { userId, itemId: item.id });
      return sendJson(res, 200, { item, ...details });
    }
    if (req.method === "DELETE" && route.startsWith("/api/items/")) {
      const itemId = route.split("/")[3];
      store.items = store.items.filter((i) => i.id !== itemId);
      store.accounts = store.accounts.filter((a) => a.itemRecordId !== itemId);
      saveStore(store);
      return sendJson(res, 200, { deleted: true });
    }
    if (req.method === "GET" && route === "/api/accounts") {
      const userId = url.searchParams.get("userId");
      const itemIds = new Set(store.items.filter((i) => !userId || i.userId === userId).map((i) => i.id));
      return sendJson(res, 200, { accounts: store.accounts.filter((a) => itemIds.has(a.itemRecordId)) });
    }

    // App Funds & Signal Risk Evaluation
    if (req.method === "GET" && route === "/api/app_funds") {
      const userId = url.searchParams.get("userId");
      const funds = getOrCreateAppFunds(store, userId);
      const transfers = store.transfers.filter((t) => t.userId === userId);
      saveStore(store);
      return sendJson(res, 200, { appFunds: funds, transfers });
    }
    if (req.method === "POST" && route === "/api/app_funds/deposit") {
      const { userId, consentId, amount } = await readJson(req);
      const numericAmount = Number(amount);
      if (!numericAmount || numericAmount <= 0) {
        return sendJson(res, 400, { error: "Deposit amount must be positive" });
      }
      const token = await ensureOAuthToken();
      const signal = await obRequest("/v1/signal/evaluate", {
        method: "POST",
        token,
        body: {
          consentId,
          clientTransactionId: `fund_${randomUUID().slice(0, 8)}`,
          amount: numericAmount,
          currency: "EGP",
          rulesetKey: SIGNAL_RULESET_KEY,
        },
      });

      const score = Number(signal?.scores?.customerInitiatedReturnRisk?.score ?? signal?.score ?? 10);
      const decision = score > 80 ? "REVIEW_OR_DECLINE" : "APPROVED";

      const funds = getOrCreateAppFunds(store, userId);
      if (decision === "APPROVED") {
        funds.balance = Number(funds.balance) + numericAmount;
        funds.updatedAt = new Date().toISOString();
      }
      const transfer = {
        id: randomUUID(),
        userId,
        consentId,
        amount: numericAmount,
        currency: "EGP",
        signalScore: score,
        decision,
        createdAt: new Date().toISOString(),
      };
      store.transfers.unshift(transfer);
      saveStore(store);
      return sendJson(res, 200, { appFunds: funds, transfer, signal });
    }

    // Egyptian Verification Suite (CoP + Two-Field Ownership + InstaPay Micro-Verify)
    if (req.method === "POST" && route === "/api/verify/cop") {
      const { iban, beneficiaryName } = await readJson(req);
      const token = await ensureOAuthToken();
      return sendJson(
        res,
        200,
        await obRequest("/v1/beneficiaries/verify", { method: "POST", token, body: { iban, beneficiaryName } })
      );
    }
    if (req.method === "POST" && route === "/api/verify/ownership") {
      const { iban, identifier, useCase = "DISBURSEMENT" } = await readJson(req);
      const token = await ensureOAuthToken();
      return sendJson(
        res,
        200,
        await obRequest("/v1/accounts/verify-ownership", {
          method: "POST",
          token,
          body: { iban, identifier, useCase },
        })
      );
    }
    if (req.method === "POST" && route === "/api/verify/micro-init") {
      const { iban, accountHolderName } = await readJson(req);
      const token = await ensureOAuthToken();
      return sendJson(
        res,
        200,
        await obRequest("/v1/accounts/micro-verify/initiate", {
          method: "POST",
          token,
          body: { iban, accountHolderName },
        })
      );
    }
    if (req.method === "POST" && route === "/api/verify/micro-confirm") {
      const { verificationId, verificationCode } = await readJson(req);
      const token = await ensureOAuthToken();
      return sendJson(
        res,
        200,
        await obRequest("/v1/accounts/micro-verify/confirm", {
          method: "POST",
          token,
          body: { verificationId, verificationCode },
        })
      );
    }

    // Processor Token (for partner PSPs)
    if (req.method === "POST" && route === "/api/processor_token") {
      const { consentId, accountId, processor = "paymob" } = await readJson(req);
      const token = await ensureOAuthToken();
      return sendJson(
        res,
        200,
        await obRequest("/v1/sandbox/processor-token/create", {
          method: "POST",
          token,
          body: { consentId, accountId, processor },
        })
      );
    }

    // Webhooks & Sandbox
    if (req.method === "POST" && route === "/api/webhooks") {
      const body = await readJson(req);
      const code = body.webhookCode || body.webhook_code || "";
      const consentId = body.consentId || body.consent_id;
      const item = store.items.find((i) => i.consentId === consentId);
      if (code === "ITEM_LOGIN_REQUIRED" && item) {
        item.status = "bad";
        saveStore(store);
        broadcast("ITEM_LOGIN_REQUIRED", { userId: item.userId, itemId: item.id });
      }
      return sendJson(res, 200, { received: true });
    }
    if (req.method === "POST" && route === "/api/sandbox/quickstart") {
      const { userId, bankCode = "NBE" } = await readJson(req);
      const token = await ensureOAuthToken();
      const qs = await obRequest("/v1/sandbox/quickstart/run", {
        method: "POST",
        token,
        body: { username: "user_good", password: "pass_good", bankCode, profileKey: "starter_salaried_egp" },
      });
      const ex = await obRequest("/v1/link/public-token/exchange", {
        method: "POST",
        token,
        body: { publicToken: qs.publicToken },
      });
      const item = {
        id: randomUUID(),
        userId,
        consentId: ex.consentId || qs.consentId,
        itemId: ex.itemId,
        providerId: ex.providerId || bankCode,
        status: "good",
        createdAt: new Date().toISOString(),
      };
      store.items.push(item);
      const details = await refreshItemSnapshot(store, item);
      saveStore(store);
      broadcast("ITEM_LINKED", { userId, itemId: item.id });
      return sendJson(res, 200, { item, ...details });
    }
    if (req.method === "POST" && route === "/api/sandbox/reset_login") {
      const { itemId } = await readJson(req);
      const item = store.items.find((i) => i.id === itemId);
      if (!item) return sendJson(res, 404, { error: "Item not found" });
      item.status = "bad";
      saveStore(store);
      broadcast("ITEM_LOGIN_REQUIRED", { userId: item.userId, itemId: item.id });
      return sendJson(res, 200, { item });
    }

    sendJson(res, 404, { error: `Unknown route: ${route}` });
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message || "Server error" });
  }
});

server.listen(PORT, () => {
  console.log(`StrideBanking Account Funding server listening on http://localhost:${PORT}`);
  console.log(`Target StrideBanking API: ${BASE_URL}`);
});
