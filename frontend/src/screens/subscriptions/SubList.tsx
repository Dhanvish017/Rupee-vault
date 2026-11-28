import { useMemo, useState } from "react";
import StatusBar from "../../components/StatusBar";
import Switch from "../../components/Switch";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, RepeatIcon, SearchIcon } from "../../components/Icons";
import { PROVIDERS, fmtDate, inr, type Provider } from "../../data/subscriptions";
import type { ActiveSubscription } from "../../lib/subStore";

interface Props {
  subs: ActiveSubscription[];
  onBack: () => void;
  onPick: (p: Provider) => void;
  onToggleAutopay: (id: string, v: boolean) => void;
  /** defaults describe Software Subscriptions; Cloud / Azure overrides them */
  title?: string;
  providers?: Provider[];
  searchPlaceholder?: string;
  allLabel?: string;
}

export default function SubList({
  subs,
  onBack,
  onPick,
  onToggleAutopay,
  title = "Software Subscriptions",
  providers = PROVIDERS,
  searchPlaceholder = "Search software or provider",
  allLabel = "All software",
}: Props) {
  const [query, setQuery] = useState("");

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? providers.filter((p) => p.name.toLowerCase().includes(q) || p.tagline.toLowerCase().includes(q))
      : providers;
  }, [query, providers]);

  return (
    <div className="screen screen--subs">
      <header className="cat-header">
        <StatusBar light />
        <div className="cat-header__inner">
          <button type="button" className="cat-back" onClick={onBack} aria-label="Go back">
            <ChevronLeftIcon size={22} />
          </button>
          <h1 className="cat-title">{title}</h1>
        </div>
        <div className="cat-search-wrap">
          <div className="cat-search" role="search">
            <SearchIcon size={18} className="input__icon" />
            <input
              type="search"
              inputMode="search"
              placeholder={searchPlaceholder}
              aria-label="Search software"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" className="input__action" aria-label="Clear search" onClick={() => setQuery("")}>
                <CloseIcon size={16} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="cat-body subs-body">
        {!query && subs.length > 0 && (
          <section aria-label="Your subscriptions">
            <h2 className="subs-h">Your subscriptions</h2>
            <ul className="subs-list">
              {subs.map((s) => (
                <li key={s.id} className="subs-active">
                  <span className="mark">{s.providerMark}</span>
                  <div className="subs-active__text">
                    <p className="subs-row__name">
                      {s.providerName} · {s.planName}
                      {s.seats > 1 && ` × ${s.seats}`}
                    </p>
                    <p className="subs-row__sub">
                      {s.autopay ? "Auto-debit" : "Renews"} {fmtDate(s.nextRenewalAt)} · {inr(s.amountPaise)}/
                      {s.cycle === "yearly" ? "yr" : "mo"}
                    </p>
                  </div>
                  <div className="subs-active__ap">
                    <span className="subs-active__aplabel">
                      <RepeatIcon size={12} /> AutoPay
                    </span>
                    <Switch
                      checked={s.autopay}
                      onChange={(v) => onToggleAutopay(s.id, v)}
                      label={`AutoPay for ${s.providerName} ${s.planName}`}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <h2 className="subs-h">{query ? "Search results" : allLabel}</h2>
        {results.length > 0 ? (
          <ul className="subs-list">
            {results.map((p) => (
              <li key={p.id}>
                <button type="button" className="subs-row" onClick={() => onPick(p)}>
                  <span className="mark">{p.mark}</span>
                  <span className="subs-row__text">
                    <span className="subs-row__name">{p.name}</span>
                    <span className="subs-row__sub">{p.tagline}</span>
                  </span>
                  <ChevronRightIcon size={18} className="subs-row__chev" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="cat-empty">No provider matches “{query}”.</p>
        )}
      </main>
    </div>
  );
}
