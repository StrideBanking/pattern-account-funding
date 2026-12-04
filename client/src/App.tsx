import React, { useCallback, useEffect, useState } from "react";
import {
  OpenBankingConnectModal,
  useOpenBankingConnect,
  type OpenBankingSuccessEvent,
} from "@stridebanking/react";

interface User {
  id: string;
  username: string;
}

interface BankItem {
  id: string;
  userId: string;
  consentId: string;
  itemId: string;
  providerId: string;
  status: "good" | "bad";
}

interface Account {
  id: string;
  itemRecordId: string;
  name: string;
  accountType: string;
  currency: string;
  availableBalance: number;
  currentBalance: number;
}

interface FundingTransfer {
  id: string;
  amount: number;
  currency: string;
  signalScore: number;
  decision: string;
  createdAt: string;
}

const fmtEgp = (val: number, currency = "EGP") =>
  `${val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

export default function App() {
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [baseUrl, setBaseUrl] = useState("http://localhost:5080");
  const [items, setItems] = useState<BankItem[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [appBalance, setAppBalance] = useState(0);
  const [transfers, setTransfers] = useState<FundingTransfer[]>([]);
  const [depositAmount, setDepositAmount] = useState("1500");
  const [selectedConsentId, setSelectedConsentId] = useState("");
  const [linkToken, setLinkToken] = useState("");
  const [sseConnected, setSseConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Verification Suite state
  const [iban, setIban] = useState("EG380019000500000000263180002");
  const [beneficiaryName, setBeneficiaryName] = useState("Ahmed Mohamed");
  const [nationalId, setNationalId] = useState("29501011234567");
  const [verifyOutput, setVerifyOutput] = useState<unknown>(null);

  const loadUsers = useCallback(async () => {
    const res = await fetch("/api/users");
    const data = await res.json();
    const list: User[] = data.users || [];
    setUsers(list);
    if (data.baseUrl) setBaseUrl(data.baseUrl);
    setSelectedUserId((prev) => (prev && list.some((u) => u.id === prev) ? prev : list[0]?.id || ""));
  }, []);

  const loadUserData = useCallback(async (userId: string) => {
    if (!userId) return;
    const [itemsRes, accRes, fundsRes] = await Promise.all([
      fetch(`/api/items?userId=${encodeURIComponent(userId)}`),
      fetch(`/api/accounts?userId=${encodeURIComponent(userId)}`),
      fetch(`/api/app_funds?userId=${encodeURIComponent(userId)}`),
    ]);
    const [itemsData, accData, fundsData] = await Promise.all([
      itemsRes.json(),
      accRes.json(),
      fundsRes.json(),
    ]);
    const loadedItems: BankItem[] = itemsData.items || [];
    setItems(loadedItems);
    setAccounts(accData.accounts || []);
    setAppBalance(Number(fundsData.appFunds?.balance || 0));
    setTransfers(fundsData.transfers || []);
    if (loadedItems.length > 0) {
      setSelectedConsentId((prev) =>
        prev && loadedItems.some((i) => i.consentId === prev) ? prev : loadedItems[0].consentId
      );
    } else {
      setSelectedConsentId("");
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (selectedUserId) loadUserData(selectedUserId);
  }, [selectedUserId, loadUserData]);

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.addEventListener("CONNECTED", () => setSseConnected(true));
    es.addEventListener("ITEM_LINKED", () => selectedUserId && loadUserData(selectedUserId));
    es.addEventListener("ITEM_LOGIN_REQUIRED", () => selectedUserId && loadUserData(selectedUserId));
    es.onerror = () => setSseConnected(false);
    return () => es.close();
  }, [selectedUserId, loadUserData]);

  const onSuccess = useCallback(
    async (evt: OpenBankingSuccessEvent) => {
      setErrorMsg(null);
      const res = await fetch("/api/items/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: selectedUserId, consentId: evt.consentId }),
      });
      const data = await res.json();
      if (!res.ok) setErrorMsg(data.error || "Failed to link bank");
      else await loadUserData(selectedUserId);
    },
    [selectedUserId, loadUserData]
  );

  const { isOpen, widgetUrl, open, close } = useOpenBankingConnect({
    consentId: linkToken,
    origin: baseUrl,
    locale: "en",
    onSuccess,
  });

  const launchLink = async (existingConsentId?: string) => {
    setErrorMsg(null);
    const res = await fetch("/api/link_tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: selectedUserId, existingConsentId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Failed to create link token");
      return;
    }
    setLinkToken(data.link_token);
    setTimeout(() => open(), 50);
  };

  const runSandboxConnect = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/sandbox/quickstart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: selectedUserId, bankCode: "NBE" }),
      });
      const data = await res.json();
      if (!res.ok) setErrorMsg(data.error || "Sandbox connect failed");
      else await loadUserData(selectedUserId);
    } finally {
      setLoading(false);
    }
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConsentId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/app_funds/deposit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: selectedUserId,
          consentId: selectedConsentId,
          amount: Number(depositAmount),
        }),
      });
      const data = await res.json();
      if (!res.ok) setErrorMsg(data.error || "Deposit failed");
      else await loadUserData(selectedUserId);
    } finally {
      setLoading(false);
    }
  };

  const runVerify = async (endpoint: string, body: Record<string, unknown>) => {
    setErrorMsg(null);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) setErrorMsg(data.error || "Verification request failed");
    else setVerifyOutput(data);
  };

  const runMicroVerify = async () => {
    setErrorMsg(null);
    const initRes = await fetch("/api/verify/micro-init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ iban, accountHolderName: beneficiaryName }),
    });
    const initData = await initRes.json();
    if (!initRes.ok) {
      setErrorMsg(initData.error || "Micro-verify initiate failed");
      return;
    }
    const confRes = await fetch("/api/verify/micro-confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        verificationId: initData.verificationId,
        verificationCode: initData.sandboxHintCode,
      }),
    });
    setVerifyOutput(await confRes.json());
  };

  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="mx-auto max-w-6xl space-y-6 px-4">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">StrideBanking Account Funding</h1>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  sseConnected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                }`}
              >
                {sseConnected ? "Live SSE" : "Offline"}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              CoP Verify · IBAN/National ID Ownership · InstaPay Micro-Verify · Signal Risk Scoring
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  User: {u.username}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => launchLink()}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              + Link Bank
            </button>
            <button
              type="button"
              onClick={runSandboxConnect}
              disabled={loading}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Instant Sandbox Bank
            </button>
          </div>
        </header>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* Wallet / App Funds + Deposit Form */}
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-xs font-medium text-slate-500">Wallet / Brokerage App Funds</p>
            <p className="mt-1 text-3xl font-bold text-slate-900">{fmtEgp(appBalance)}</p>

            <form onSubmit={handleDeposit} className="mt-4 flex flex-wrap gap-2">
              <select
                value={selectedConsentId}
                onChange={(e) => setSelectedConsentId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {items.length === 0 && <option value="">Link a bank first</option>}
                {items.map((i) => (
                  <option key={i.id} value={i.consentId}>
                    {i.providerId} ({i.consentId.slice(0, 8)}...)
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="1"
                step="0.01"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                className="w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={!selectedConsentId || loading}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Evaluate Signal & Deposit
              </button>
            </form>

            {transfers.length > 0 && (
              <div className="mt-4 space-y-2">
                <h3 className="text-xs font-bold text-slate-600">Recent Funding Transfers</h3>
                {transfers.slice(0, 5).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span>
                      {fmtEgp(t.amount, t.currency)} · Signal Score: <strong>{t.signalScore}</strong>
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-semibold ${
                        t.decision === "APPROVED"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {t.decision}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Linked Accounts */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-bold text-slate-900">Linked Funding Sources</h2>
            {items.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No funding sources linked yet.</p>
            ) : (
              <div className="mt-3 space-y-3">
                {items.map((item) => (
                  <div key={item.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900">
                        {item.providerId} ·{" "}
                        <span className={item.status === "good" ? "text-emerald-600" : "text-amber-600"}>
                          {item.status === "good" ? "Verified" : "Login Required"}
                        </span>
                      </span>
                      {item.status !== "good" && (
                        <button
                          type="button"
                          onClick={() => launchLink(item.consentId)}
                          className="rounded bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          Update Mode
                        </button>
                      )}
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {accounts
                        .filter((a) => a.itemRecordId === item.id)
                        .map((acc) => (
                          <div key={acc.id} className="rounded bg-slate-50 px-2.5 py-1.5 text-xs">
                            <div className="font-medium">{acc.name}</div>
                            <div className="text-slate-500">
                              Avail: {fmtEgp(acc.availableBalance, acc.currency)}
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Egyptian Verification Lab */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-bold text-slate-900">Egyptian Account Verification Suite</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              placeholder="IBAN"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={beneficiaryName}
              onChange={(e) => setBeneficiaryName(e.target.value)}
              placeholder="Beneficiary Name"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value)}
              placeholder="Egyptian National ID"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => runVerify("/api/verify/cop", { iban, beneficiaryName })}
              className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
            >
              1. CoP Verify
            </button>
            <button
              type="button"
              onClick={() =>
                runVerify("/api/verify/ownership", { iban, identifier: nationalId, useCase: "DISBURSEMENT" })
              }
              className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
            >
              2. IBAN + National ID Ownership
            </button>
            <button
              type="button"
              onClick={runMicroVerify}
              className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
            >
              3. InstaPay Micro-Verify (Init + Confirm)
            </button>
          </div>

          {verifyOutput !== null && (
            <pre className="mt-4 max-h-60 overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-emerald-300">
              {JSON.stringify(verifyOutput, null, 2)}
            </pre>
          )}
        </section>

        <OpenBankingConnectModal isOpen={isOpen} widgetUrl={widgetUrl} onClose={close} />
      </div>
    </div>
  );
}
