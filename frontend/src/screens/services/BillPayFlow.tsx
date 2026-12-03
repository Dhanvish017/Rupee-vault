import { useEffect, useState } from "react";
import { BoltCircleIcon, ChevronRightIcon, PlugIcon } from "../../components/Icons";
import { markOf, type Biller } from "../../data/services";
import { inr } from "../../data/subscriptions";
import { apiFetch } from "../../lib/api/client";
import { refreshCompanyData } from "../../lib/companyData";
import { paymentsFor, useLedger, type PaymentRequest } from "../../lib/ledger";
import { billers } from "../../lib/stores";
import {
  fetchElectricityBoards,
  fetchElectricityBill,
  type ElectricityBoard,
  type ElectricityBill,
} from "../../lib/utilityApis";
import { PaymentStep } from "./PayScreen";
import { Field, PendingApprovals, RecentPayments, SelectField, ServiceHeader, monthKey, monthName, rupeesToPaise } from "./shared";

type Step = "list" | "add" | "bill" | "pay";
type Svc = "electricity" | "internet" | "water";

const TITLES: Record<Svc, { title: string; blurb: string }> = {
  electricity: { title: "Electricity", blurb: "Choose an electricity board and view a deterministic simulated reference bill, then pay securely." },
  internet: { title: "Internet / WiFi", blurb: "Broadband and leased-line providers you pay every month." },
  water: { title: "Drinking Water", blurb: "Water-board or packaged-water vendors you pay regularly." },
};

interface Props {
  serviceId: Svc;
  onExit: () => void;
}

/** Electricity, Internet / WiFi, Drinking Water - electricity bills are simulated reference data from the backend. */
export default function BillPayFlow({ serviceId, onExit }: Props) {
  const cfg = TITLES[serviceId];
  const ledger = useLedger();
  const mine = paymentsFor(ledger, serviceId);
  const saved = billers.use().filter((b) => b.serviceId === serviceId);

  const [step, setStep] = useState<Step>("list");
  const [biller, setBiller] = useState<Biller | null>(null);
  const [nb, setNb] = useState({ name: "", consumerNo: "" });
  const [selectedBoardId, setSelectedBoardId] = useState("");
  const [boards, setBoards] = useState<ElectricityBoard[]>([]);
  const [boardsError, setBoardsError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [billNo, setBillNo] = useState("");
  const [period, setPeriod] = useState(monthKey());
  const [amount, setAmount] = useState("");

  // Simulated reference bill state (not a live board fetch)
  const [liveBill, setLiveBill] = useState<ElectricityBill | null>(null);
  const [fetchingBill, setFetchingBill] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const loadBoards = () => {
    setBoardsError(null);
    void fetchElectricityBoards()
      .then((res) => {
        setBoards(res);
        if (res.length > 0 && !selectedBoardId) setSelectedBoardId(res[0].id);
      })
      .catch((e: Error) => setBoardsError(e.message || "Electricity board list could not be loaded."));
  };

  // Presentation demo: Razorpay Test Payment Link for Drinking Water
  const DEFAULT_WATER_PLINK_ID = "plink_U6lTbMUWvpPlOj";
  const [waterLinkInfo, setWaterLinkInfo] = useState<{
    id: string;
    amount: number;
    status: string;
    description: string;
    short_url?: string;
    test_url: string;
  } | null>(null);
  const [newLinkRupees, setNewLinkRupees] = useState("1000");
  const [creatingWaterLink, setCreatingWaterLink] = useState(false);
  const [waterLinkMsg, setWaterLinkMsg] = useState<string | null>(null);
  const [checkingWaterLink, setCheckingWaterLink] = useState(false);

  const activeWaterPlinkId = waterLinkInfo?.id || DEFAULT_WATER_PLINK_ID;
  const activeWaterPlinkUrl = waterLinkInfo?.test_url || `https://razorpay.com/payment-link/${activeWaterPlinkId}/test`;

  const loadWaterTestLink = () => {
    void apiFetch<{
      id: string;
      amount: number;
      status: string;
      description: string;
      short_url?: string;
      test_url: string;
    }>("/api/payments/water-demo-link")
      .then(setWaterLinkInfo)
      .catch(() => {});
  };

  useEffect(() => {
    if (serviceId === "electricity") loadBoards();
    if (serviceId === "water") loadWaterTestLink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId]);

  const createFreshWaterTestLink = async () => {
    const paiseVal = rupeesToPaise(newLinkRupees);
    if (!Number.isFinite(paiseVal) || paiseVal < 100) {
      setWaterLinkMsg("Enter a valid amount (minimum ₹1) to generate a new test payment link.");
      return;
    }
    setCreatingWaterLink(true);
    setWaterLinkMsg(null);
    try {
      const created = await apiFetch<{
        id: string;
        amount: number;
        status: string;
        description: string;
        short_url?: string;
        test_url: string;
      }>("/api/payments/payment-links/create", {
        method: "POST",
        body: JSON.stringify({
          amountPaise: paiseVal,
          description: "Drinking Water Bill · Test Payment Demo",
        }),
      });
      setWaterLinkInfo(created);
      setWaterLinkMsg(`✓ Created new Razorpay Test Payment Link (${created.id}) for ${inr(created.amount)}. Click "Pay via Razorpay Test Link" to pay.`);
    } catch (e) {
      setWaterLinkMsg((e as Error).message || "Could not create a new test payment link.");
    } finally {
      setCreatingWaterLink(false);
    }
  };

  const verifyWaterTestLink = async () => {
    setCheckingWaterLink(true);
    setWaterLinkMsg(null);
    try {
      const res = await apiFetch<{
        verified: boolean;
        status: string;
        paymentId?: string;
        message?: string;
      }>(`/api/payments/payment-links/${encodeURIComponent(activeWaterPlinkId)}/verify`, {
        method: "POST",
        body: JSON.stringify({
          serviceId: "water",
          serviceLabel: "Drinking Water",
          payeeName: "Drinking Water (Razorpay Test Link)",
        }),
      });
      loadWaterTestLink();
      if (res.verified) {
        await refreshCompanyData();
        setWaterLinkMsg(`✓ Payment verified on Razorpay (${res.paymentId}) and recorded in Payment History. Generate a new link below if you want to pay again.`);
      } else {
        setWaterLinkMsg(res.message || `Status is "${res.status}". Complete checkout in the Razorpay tab first, then click Verify.`);
      }
    } catch (e) {
      setWaterLinkMsg((e as Error).message || "Could not verify payment link status.");
    } finally {
      setCheckingWaterLink(false);
    }
  };

  const now = new Date();
  const periods = [-2, -1, 0].map((o) => monthKey(new Date(now.getFullYear(), now.getMonth() + o, 1)));
  const paise = rupeesToPaise(amount);
  const amtOk = Number.isFinite(paise) && paise >= 100;

  const currentBoard = boards.find((b) => b.id === selectedBoardId);

  // Automatic or on-demand load of a simulated reference bill
  const handleFetchBill = async (billerTarget: Biller) => {
    setFetchingBill(true);
    setFetchError(null);
    try {
      if (boards.length === 0) {
        throw new Error(boardsError || "No electricity boards are available. Retry the board list or enter the amount manually.");
      }
      // Match the saved provider to a board from the API list (no hard-coded fallback board).
      const matchedBoard = boards.find(
        (b) => b.name.toLowerCase().includes(billerTarget.name.toLowerCase()) || billerTarget.name.toLowerCase().includes(b.code.toLowerCase())
      ) || boards[0];

      const bill = await fetchElectricityBill(matchedBoard.id, billerTarget.consumerNo);
      setLiveBill(bill);
      setAmount(String(bill.amountRupees));
      setBillNo(bill.billNumber);
    } catch (e) {
      setFetchError((e as Error).message || "Could not load the simulated reference bill. You can enter the amount manually.");
    } finally {
      setFetchingBill(false);
    }
  };

  if (step === "pay" && biller && amtOk) {
    const request: PaymentRequest = {
      serviceId,
      serviceLabel: cfg.title,
      payeeName: biller.name,
      payeeMark: biller.mark,
      title: `${cfg.title} bill · ${monthName(period)}`,
      lines: [{ label: "Bill amount", paise }],
      totalPaise: paise,
      rail: "Utility bill",
      ref: `${biller.id}|${billNo.trim() || period}`,
      meta: [
        { label: "Consumer / account no.", value: biller.consumerNo },
        { label: "Bill number", value: billNo.trim() || "-" },
        { label: "Billing period", value: monthName(period) },
        ...(liveBill ? [
          { label: "Bill source", value: "Simulated reference data (sample)" },
          { label: "Consumer Name", value: liveBill.consumerName },
          { label: "Due Date", value: liveBill.dueDate },
          { label: "Units Consumed", value: `${liveBill.unitsConsumed} kWh` },
        ] : []),
      ],
    };
    return (
      <PaymentStep
        request={request}
        onBack={() => setStep("bill")}
        onFinish={() => { setAmount(""); setBillNo(""); setLiveBill(null); setTouched(false); setStep("list"); }}
        doneLabel={`Back to ${cfg.title}`}
      />
    );
  }

  if (step === "add") {
    const isElec = serviceId === "electricity";
    const nameToSave = isElec && currentBoard ? currentBoard.name : nb.name.trim();
    const nameErr = touched && nameToSave.length < 2 ? "Enter the provider name" : null;
    const noErr = touched && nb.consumerNo.trim().length < 4 ? "Enter the number printed on your bill" : null;

    return (
      <div className="screen screen--subs">
        <ServiceHeader title="Add provider" sub={cfg.title} onBack={() => setStep("list")} />
        <main className="cat-body subs-body">
          <div className="prof-form">
            {isElec && boardsError && (
              <div className="callout callout--warn" role="alert">
                <span>Electricity board list unavailable: {boardsError}. </span>
                <button type="button" className="link-btn" onClick={loadBoards}>Retry board list</button>
              </div>
            )}
            {isElec && boards.length > 0 ? (
              <div>
                <SelectField
                  label="Select Electricity Board (Discom)"
                  value={selectedBoardId}
                  onChange={(val) => {
                    setSelectedBoardId(val);
                    const b = boards.find((x) => x.id === val);
                    if (b) setNb((prev) => ({ ...prev, name: b.name }));
                  }}
                  options={boards.map((b) => ({
                    value: b.id,
                    label: `${b.name} (${b.state})`,
                  }))}
                />
                {currentBoard && (
                  <p className="subs-note" style={{ marginTop: 4, marginBottom: 12 }}>
                    Format: {currentBoard.paramLabel} (e.g. {currentBoard.sample})
                  </p>
                )}
              </div>
            ) : (
              <Field
                label="Provider name"
                value={nb.name}
                onChange={(v) => setNb({ ...nb, name: v })}
                error={nameErr}
                placeholder="e.g. your electricity board"
                maxLength={60}
              />
            )}

            <Field
              label={isElec && currentBoard ? currentBoard.paramLabel : "Consumer / account number"}
              value={nb.consumerNo}
              onChange={(v) => setNb({ ...nb, consumerNo: v })}
              error={noErr}
              maxLength={24}
              hint={isElec && currentBoard ? `Sample: ${currentBoard.sample}` : "As printed on the bill."}
            />

            <button
              type="button"
              className="btn btn--primary"
              disabled={saving}
              onClick={() => {
                setTouched(true);
                if (nameToSave.length < 2 || nb.consumerNo.trim().length < 4) return;
                setSaving(true);
                setSaveError(null);
                const mark = isElec && currentBoard ? currentBoard.code.slice(0, 4) : markOf(nameToSave);
                void billers.add({ serviceId, name: nameToSave, mark, consumerNo: nb.consumerNo.trim() })
                  .then((created) => {
                    setNb({ name: "", consumerNo: "" });
                    setTouched(false);
                    // Automatically open bill step for newly added provider
                    setBiller(created);
                    setStep("bill");
                    if (isElec) void handleFetchBill(created);
                  })
                  .catch((error: Error) => setSaveError(error.message))
                  .finally(() => setSaving(false));
              }}
            >
              {saving ? "Saving…" : isElec ? "Save & Load Sample Bill" : "Save provider"}
            </button>
            {saveError && <p className="callout callout--warn" role="alert">{saveError}</p>}
          </div>
        </main>
      </div>
    );
  }

  if (step === "bill" && biller) {
    const isElec = serviceId === "electricity";

    return (
      <div className="screen screen--subs screen--has-bar">
        <ServiceHeader title={biller.name} sub={`Account ${biller.consumerNo}`} onBack={() => { setLiveBill(null); setStep("list"); }} />
        <main className="cat-body subs-body">
          {isElec && (
            <div className="live-bill-card">
              <div className="live-bill-card__header">
                <span className="live-bill-card__badge">
                  <BoltCircleIcon size={16} /> Simulated reference bill (sample data)
                </span>
                <button
                  type="button"
                  className="chip chip--btn"
                  disabled={fetchingBill}
                  onClick={() => void handleFetchBill(biller)}
                >
                  {fetchingBill ? "Loading…" : "Re-load sample bill"}
                </button>
              </div>
              <p className="subs-note" style={{ marginTop: 4, marginBottom: 8 }}>
                No live DISCOM/BBPS connection: amounts, dates and bill numbers are deterministic sample values produced by the backend.
              </p>

              {liveBill ? (
                <div className="live-bill-card__details">
                  <div className="live-bill-row">
                    <span className="live-bill-label">Consumer Name:</span>
                    <strong className="live-bill-value">{liveBill.consumerName}</strong>
                  </div>
                  <div className="live-bill-row">
                    <span className="live-bill-label">Bill Number:</span>
                    <span className="live-bill-value">{liveBill.billNumber}</span>
                  </div>
                  <div className="live-bill-row">
                    <span className="live-bill-label">Due Date:</span>
                    <strong className="live-bill-value" style={{ color: "#d97706" }}>{liveBill.dueDate}</strong>
                  </div>
                  <div className="live-bill-row">
                    <span className="live-bill-label">Units Consumed:</span>
                    <span className="live-bill-value">{liveBill.unitsConsumed} kWh</span>
                  </div>
                  <div className="live-bill-row">
                    <span className="live-bill-label">Bill Status:</span>
                    <span className="chip" style={{ background: "#dcfce7", color: "#166534" }}>{liveBill.status}</span>
                  </div>
                  {liveBill._note && (
                    <p className="subs-note" style={{ marginTop: 4 }}>{liveBill._note}</p>
                  )}
                </div>
              ) : (
                <div style={{ textAlign: "center", padding: "12px 0" }}>
                  <button
                    type="button"
                    className="btn btn--outline"
                    disabled={fetchingBill}
                    onClick={() => void handleFetchBill(biller)}
                  >
                    {fetchingBill ? "Loading sample bill…" : "Load sample bill"}
                  </button>
                  {fetchError && <p className="form-error" style={{ marginTop: 8 }}>{fetchError}</p>}
                </div>
              )}
            </div>
          )}

          <div className="prof-form" style={{ marginTop: 14 }}>
            <SelectField label="Bill for" value={period} onChange={setPeriod} options={periods.map((m) => ({ value: m, label: monthName(m) }))} />
            <Field label="Bill number" value={billNo} onChange={setBillNo} placeholder="Printed on the bill" maxLength={32} hint="Used so the same bill can never be paid twice." />
            <Field label="Amount due" prefix="₹" inputMode="decimal" value={amount} onChange={setAmount} placeholder="0" error={touched && !amtOk ? "Enter the amount on the bill (min ₹1)" : null} />
          </div>
        </main>
        <div className="pay-bar">
          <div className="pay-bar__total"><span>Amount due</span><strong>{amtOk ? inr(paise) : "₹0"}</strong></div>
          <button type="button" className="btn btn--primary pay-bar__btn" onClick={() => { setTouched(true); if (amtOk) setStep("pay"); }}>
            Continue to Payment
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen screen--subs">
      <ServiceHeader title={cfg.title} onBack={onExit} />
      <main className="cat-body subs-body">
        <p className="subs-note" style={{ marginTop: 14 }}>{cfg.blurb}</p>
        {serviceId === "water" && (
          <section
            className="live-bill-card"
            aria-label="Razorpay Test Payment Link"
            style={{ marginBottom: 14, border: "1px solid #c7d2fe", background: "#f8fafc" }}
          >
            <div className="live-bill-card__head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 14, color: "#1e1b4b" }}>
                Razorpay Test Payment Link (Demo)
              </span>
              <span
                className="chip"
                style={{
                  background: waterLinkInfo?.status === "paid" ? "#dcfce7" : "#fef3c7",
                  color: waterLinkInfo?.status === "paid" ? "#166534" : "#92400e",
                  fontWeight: 700,
                }}
              >
                TEST MODE · {waterLinkInfo ? waterLinkInfo.status.toUpperCase() : "READY"}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: "#475569", marginTop: 6 }}>
              Link ID: <code>{activeWaterPlinkId}</code>
              {waterLinkInfo ? ` · Amount: ${inr(waterLinkInfo.amount)}` : ""}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
              {waterLinkInfo?.status === "paid" ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={creatingWaterLink}
                  onClick={() => void createFreshWaterTestLink()}
                >
                  {creatingWaterLink ? "Creating fresh test link…" : "Create New Test Payment Link (Pay Again)"}
                </button>
              ) : (
                <a
                  href={activeWaterPlinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--primary"
                  style={{ textDecoration: "none" }}
                >
                  Pay via Razorpay Test Link ↗
                </a>
              )}
              <button
                type="button"
                className="btn btn--outline"
                disabled={checkingWaterLink}
                onClick={() => void verifyWaterTestLink()}
              >
                {checkingWaterLink ? "Checking Razorpay…" : "Verify & Record Test Payment"}
              </button>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <label style={{ fontSize: 12, color: "#475569", display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span>New link amount (₹):</span>
                <input
                  type="number"
                  min={1}
                  value={newLinkRupees}
                  onChange={(e) => setNewLinkRupees(e.target.value)}
                  style={{
                    width: 110,
                    padding: "6px 10px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    background: "#fff",
                    color: "#0f172a",
                    fontSize: 13,
                  }}
                />
              </label>
              <button
                type="button"
                className="link-btn"
                disabled={creatingWaterLink}
                onClick={() => void createFreshWaterTestLink()}
              >
                {creatingWaterLink ? "Generating…" : "+ Generate new test link"}
              </button>
            </div>
            {waterLinkMsg && (
              <p className="callout" role="status" style={{ marginTop: 10, marginBottom: 0 }}>
                {waterLinkMsg}
              </p>
            )}
          </section>
        )}
        <PendingApprovals payments={mine} />
        <h2 className="subs-h">Your providers</h2>
        <ul className="subs-list">
          {saved.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                className="subs-row"
                onClick={() => {
                  setBiller(b);
                  setAmount("");
                  setBillNo("");
                  setLiveBill(null);
                  setTouched(false);
                  setStep("bill");
                  if (serviceId === "electricity") {
                    void handleFetchBill(b);
                  }
                }}
              >
                <span className="mark">{b.mark}</span>
                <span className="subs-row__text">
                  <span className="subs-row__name">{b.name}</span>
                  <span className="subs-row__sub">Account {b.consumerNo}</span>
                </span>
                <ChevronRightIcon size={18} className="subs-row__chev" />
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="subs-row subs-row--add" onClick={() => setStep("add")}>
              <span className="mark mark--soft"><PlugIcon size={20} /></span>
              <span className="subs-row__text">
                <span className="subs-row__name">Add a provider</span>
                <span className="subs-row__sub">{saved.length === 0 ? "No providers yet - add your first one" : "Save another account"}</span>
              </span>
              <ChevronRightIcon size={18} className="subs-row__chev" />
            </button>
          </li>
        </ul>
        <RecentPayments payments={mine} />
      </main>
    </div>
  );
}
