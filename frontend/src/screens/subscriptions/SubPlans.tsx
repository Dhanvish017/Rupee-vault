import StatusBar from "../../components/StatusBar";
import { ChevronLeftIcon, CheckIcon } from "../../components/Icons";
import { USD_INR, inr, quote, type BillingCycle, type Plan, type Provider } from "../../data/subscriptions";

interface Props {
  provider: Provider;
  plan: Plan | null;
  cycle: BillingCycle;
  seats: number;
  onPlan: (p: Plan) => void;
  onCycle: (c: BillingCycle) => void;
  onSeats: (n: number) => void;
  onBack: () => void;
  onContinue: () => void;
}

export default function SubPlans({ provider, plan, cycle, seats, onPlan, onCycle, onSeats, onBack, onContinue }: Props) {
  const hasYearly = provider.plans.some((p) => p.yearlyMonthlyUsd);
  const q = plan ? quote(plan, cycle, seats) : null;

  const pick = (p: Plan) => {
    onPlan(p);
    onSeats(p.perSeat ? Math.max(seats, p.minSeats ?? 1) : 1);
  };

  return (
    <div className="screen screen--subs screen--has-bar">
      <header className="cat-header">
        <StatusBar light />
        <div className="cat-header__inner">
          <button type="button" className="cat-back" onClick={onBack} aria-label="Go back">
            <ChevronLeftIcon size={22} />
          </button>
          <span className="mark mark--light">{provider.mark}</span>
          <div>
            <h1 className="cat-title">{provider.name}</h1>
            <p className="subs-head-sub">{provider.tagline}</p>
          </div>
        </div>
      </header>

      <main className="cat-body subs-body">
        {hasYearly && (
          <div className="seg" role="tablist" aria-label="Billing cycle">
            {(["monthly", "yearly"] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={cycle === c}
                className={`seg__btn ${cycle === c ? "seg__btn--on" : ""}`}
                onClick={() => onCycle(c)}
              >
                {c === "monthly" ? "Monthly" : "Yearly · save more"}
              </button>
            ))}
          </div>
        )}

        <h2 className="subs-h">Choose a plan</h2>
        <ul className="plan-list">
          {provider.plans.map((p) => {
            const selected = plan?.id === p.id;
            const yearly = cycle === "yearly" && !!p.yearlyMonthlyUsd;
            const perMonthPaise = Math.round((yearly ? p.yearlyMonthlyUsd! : p.monthlyUsd) * USD_INR * 100);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={`plan ${selected ? "plan--on" : ""}`}
                  onClick={() => pick(p)}
                  aria-pressed={selected}
                >
                  <span className="plan__radio" aria-hidden="true">
                    {selected && <CheckIcon size={12} strokeWidth={3} />}
                  </span>
                  <span className="plan__main">
                    <span className="plan__name">
                      {p.name}
                      {p.popular && <span className="plan__badge">Popular</span>}
                    </span>
                    <span className="plan__blurb">{p.blurb}</span>
                    {selected && (
                      <ul className="plan__features">
                        {p.features.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    )}
                  </span>
                  <span className="plan__price">
                    <strong>{inr(perMonthPaise)}</strong>
                    <small>
                      /{p.perSeat ? "seat/" : ""}mo
                      {cycle === "yearly" && hasYearly && !yearly ? " (monthly only)" : ""}
                    </small>
                  </span>
                </button>

                {selected && p.perSeat && (
                  <div className="seats" aria-label="Number of seats">
                    <span>Seats{p.minSeats && p.minSeats > 1 ? ` (min ${p.minSeats})` : ""}</span>
                    <div className="stepper">
                      <button type="button" aria-label="Fewer seats" disabled={seats <= (p.minSeats ?? 1)} onClick={() => onSeats(seats - 1)}>
                        −
                      </button>
                      <output>{seats}</output>
                      <button type="button" aria-label="More seats" disabled={seats >= 500} onClick={() => onSeats(seats + 1)}>
                        +
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="subs-note">
          Prices are INR at a demo rate of ₹{USD_INR}/USD, GST 18% added at checkout. Reference list prices - verify with the vendor.
        </p>
      </main>

      <div className="pay-bar">
        <div className="pay-bar__total">
          <span>Total incl. GST</span>
          <strong>{q ? inr(q.totalPaise) : "-"}</strong>
        </div>
        <button type="button" className="btn btn--primary pay-bar__btn" disabled={!q} onClick={onContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}
