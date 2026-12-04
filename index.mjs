import { randomUUID } from "node:crypto";

const baseUrl = (process.env.STRIDEBANKING_BASE_URL ?? "http://localhost:5080").replace(/\/+$/, "");
const signalRulesetKey = process.env.SIGNAL_RULESET_KEY ?? "default";

async function post(path, body, token) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-fapi-interaction-id": randomUUID(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} -> ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const { accessToken } = await post("/v1/oauth/token", {
  clientId: process.env.STRIDEBANKING_CLIENT_ID ?? "ob_sbx_demo",
  clientSecret: process.env.STRIDEBANKING_CLIENT_SECRET ?? "sbx_secret_01",
  grantType: "client_credentials",
});

const iban = "EG380019000500000000263180002";
const cop = await post("/v1/beneficiaries/verify", { iban, beneficiaryName: "Ahmed Mohamed" }, accessToken);
const ownership = await post("/v1/accounts/verify-ownership", { iban, identifier: "29501011234567", useCase: "DISBURSEMENT" }, accessToken);
const microInit = await post("/v1/accounts/micro-verify/initiate", { iban, accountHolderName: "Ahmed Mohamed" }, accessToken);
const microConfirm = await post("/v1/accounts/micro-verify/confirm", { verificationId: microInit.verificationId, verificationCode: microInit.sandboxHintCode }, accessToken);

const qs = await post("/v1/sandbox/quickstart/run", {
  username: "user_good",
  password: "pass_good",
  bankCode: "NBE",
  profileKey: "starter_salaried_egp",
}, accessToken);

const signal = await post("/v1/signal/evaluate", {
  consentId: qs.consentId,
  clientTransactionId: `fund_${randomUUID().slice(0, 8)}`,
  amount: 2500.0,
  currency: "EGP",
  rulesetKey: signalRulesetKey,
}, accessToken);

console.log(JSON.stringify({ cop, ownership, microConfirm, signal }, null, 2));
