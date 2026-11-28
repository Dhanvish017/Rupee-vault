import { useState } from "react";
import SubList from "./SubList";
import SubPlans from "./SubPlans";
import SubPay, { type PayOutcome } from "./SubPay";
import SubResult from "./SubResult";
import { PROVIDERS, addPeriod, quote, type BillingCycle, type Plan, type Provider } from "../../data/subscriptions";
import { saveSubs, useSubs, type ActiveSubscription } from "../../lib/subStore";

type Step = "list" | "plans" | "pay" | "result";

interface Props {
  onExit: () => void;
  /** which service this flow belongs to: "software" (default) or "cloud" */
  serviceId?: "software" | "cloud";
  title?: string;
  providers?: Provider[];
  searchPlaceholder?: string;
  allLabel?: string;
}

/** Owns the whole Software Subscriptions journey: list -> plans -> pay -> result. */
export default function SubscriptionsFlow({
  onExit,
  serviceId = "software",
  title,
  providers = PROVIDERS,
  searchPlaceholder,
  allLabel,
}: Props) {
  const storeKey = serviceId === "software" ? undefined : `eruppee.subscriptions.${serviceId}.v1`;
  const [step, setStep] = useState<Step>("list");
  const subs = useSubs(storeKey);
  const [provider, setProvider] = useState<Provider | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [cycle, setCycle] = useState<BillingCycle>("monthly");
  const [seats, setSeats] = useState(1);
  const [outcome, setOutcome] = useState<PayOutcome | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const persist = async (next: ActiveSubscription[]) => {
    setSaveError(null);
    try {
      await saveSubs(next, storeKey);
    } catch (error) {
      setSaveError((error as Error).message);
    }
  };

  const q = plan ? quote(plan, cycle, seats) : null;

  const handleOutcome = async (o: PayOutcome) => {
    setOutcome(o);
    if (o.status === "success" && provider && plan && q) {
      const now = new Date();
      const entry: ActiveSubscription = {
        id: `${provider.id}:${plan.id}`,
        serviceId,
        providerId: provider.id,
        providerName: provider.name,
        providerMark: provider.mark,
        planName: plan.name,
        seats: q.seats,
        cycle: q.cycle,
        amountPaise: q.totalPaise,
        startedAt: now.toISOString(),
        nextRenewalAt: addPeriod(now, q.cycle).toISOString(),
        autopay: o.autopay,
        reminderDays: o.reminderDays,
        lastTxnId: o.txnId,
        method: o.methodLabel,
      };
      await persist([entry, ...subs.filter((s) => s.id !== entry.id)]);
    }
    setStep("result");
  };

  if (step === "plans" && provider) {
    return (
      <SubPlans
        provider={provider}
        plan={plan}
        cycle={cycle}
        seats={seats}
        onPlan={setPlan}
        onCycle={setCycle}
        onSeats={setSeats}
        onBack={() => setStep("list")}
        onContinue={() => setStep("pay")}
      />
    );
  }

  if (step === "pay" && provider && plan && q) {
    return (
      <SubPay
        serviceId={serviceId}
        provider={provider}
        plan={plan}
        quote={q}
        onBack={() => setStep("plans")}
        onOutcome={handleOutcome}
      />
    );
  }

  if (step === "result" && provider && plan && q && outcome) {
    return (
      <>
        <SubResult
          provider={provider}
          plan={plan}
          quote={q}
          outcome={outcome}
          onRetry={() => setStep("pay")}
          onDone={() => setStep("list")}
          onResolve={handleOutcome}
        />
        {saveError && <p className="callout callout--warn" role="alert">{saveError}</p>}
      </>
    );
  }

  return (
    <>
      <SubList
        subs={subs}
        title={title}
        providers={providers}
        searchPlaceholder={searchPlaceholder}
        allLabel={allLabel}
        onBack={onExit}
        onToggleAutopay={(id, v) => { void persist(subs.map((s) => (s.id === id ? { ...s, autopay: v } : s))); }}
        onPick={(p) => {
          setProvider(p);
          const def = p.plans.find((x) => x.popular) ?? p.plans[0];
          setPlan(def);
          setCycle("monthly");
          setSeats(def.minSeats ?? 1);
          setStep("plans");
        }}
      />
      {saveError && <p className="callout callout--warn" role="alert">{saveError}</p>}
    </>
  );
}
