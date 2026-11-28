import { useState } from "react";
import { inr } from "../../data/subscriptions";
import { BUDGET_SERVICES, type PaymentRecord } from "../../lib/ledger";

type Period = 1 | 3 | 6 | 12;

const PERIODS: { value: Period; label: string }[] = [
  { value: 1, label: "1 month" },
  { value: 3, label: "3 months" },
  { value: 6, label: "6 months" },
  { value: 12, label: "1 year" },
];

const PIE_COLORS = [
  "#5B2A86", "#7468E0", "#5BC0F0", "#3D83C6", "#37A87C", "#F1A63A",
  "#EA6B7A", "#D95D96", "#5E9BCE", "#8A6CC1", "#95A844",
];

interface MonthSpend {
  key: string;
  label: string;
  fullLabel: string;
  totalPaise: number;
  paymentCount: number;
}

interface CategorySpend {
  id: string;
  label: string;
  totalPaise: number;
  color: string;
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function buildMonths(now: Date, count: Period): MonthSpend[] {
  const first = new Date(now.getFullYear(), now.getMonth() - count + 1, 1);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(first.getFullYear(), first.getMonth() + index, 1);
    return {
      key: monthKey(date),
      label: new Intl.DateTimeFormat("en-IN", { month: "short" }).format(date),
      fullLabel: new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(date),
      totalPaise: 0,
      paymentCount: 0,
    };
  });
}

function categoryLabel(serviceId: string): string {
  return BUDGET_SERVICES.find((service) => service.id === serviceId)?.label ?? serviceId;
}

function categoryColor(serviceId: string): string {
  const knownIndex = BUDGET_SERVICES.findIndex((service) => service.id === serviceId);
  if (knownIndex >= 0) return PIE_COLORS[knownIndex % PIE_COLORS.length];
  const hash = [...serviceId].reduce((value, character) => (value * 31 + character.charCodeAt(0)) >>> 0, 0);
  return PIE_COLORS[hash % PIE_COLORS.length];
}

export default function ExpenseCharts({ payments }: { payments: PaymentRecord[] }) {
  const [period, setPeriod] = useState<Period>(3);
  const [selectedMonthKey, setSelectedMonthKey] = useState(() => monthKey(new Date()));
  const now = new Date();
  const months = buildMonths(now, period);
  const monthByKey = new Map(months.map((month) => [month.key, month]));
  const includedPayments = payments.filter((payment) => {
    if (payment.status !== "success") return false;
    const date = new Date(payment.updatedAt);
    if (Number.isNaN(date.getTime()) || date > now) return false;
    const month = monthByKey.get(monthKey(date));
    if (!month) return false;
    month.totalPaise += payment.totalPaise;
    month.paymentCount += 1;
    return true;
  });

  const selectedMonth = monthByKey.get(selectedMonthKey) ?? months[months.length - 1];
  const maxSpend = Math.max(...months.map((month) => month.totalPaise));
  const totalsByCategory = new Map<string, number>();
  for (const payment of includedPayments) {
    totalsByCategory.set(payment.serviceId, (totalsByCategory.get(payment.serviceId) ?? 0) + payment.totalPaise);
  }
  const categories: CategorySpend[] = [...totalsByCategory.entries()]
    .map(([id, totalPaise]) => ({
      id,
      label: categoryLabel(id),
      totalPaise,
      color: categoryColor(id),
    }))
    .sort((a, b) => b.totalPaise - a.totalPaise);
  const totalPaise = categories.reduce((total, category) => total + category.totalPaise, 0);

  let segmentOffset = 0;
  const pieSegments = categories.map((category) => {
    const share = totalPaise > 0 ? (category.totalPaise / totalPaise) * 100 : 0;
    const segment = { ...category, share, offset: segmentOffset };
    segmentOffset += share;
    return segment;
  });

  return (
    <section className="expense-charts" aria-label="Expense tracking charts">
      <div className="expense-chart-card">
        <div className="expense-chart-card__head">
          <div>
            <h2 className="subs-h">Spending trend</h2>
            <p className="expense-chart-card__sub">Confirmed payments by month</p>
          </div>
          <div className="expense-periods" role="group" aria-label="Spending trend period">
            {PERIODS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`expense-periods__button ${period === option.value ? "expense-periods__button--on" : ""}`}
                aria-pressed={period === option.value}
                onClick={() => setPeriod(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <p className="expense-trend__selected" role="status">
          {selectedMonth.fullLabel}: <strong>{inr(selectedMonth.totalPaise)}</strong>
          <span>{selectedMonth.paymentCount} {selectedMonth.paymentCount === 1 ? "payment" : "payments"}</span>
        </p>

        <div className="expense-trend__plot" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
          {months.map((month) => {
            const height = maxSpend > 0 && month.totalPaise > 0
              ? Math.max(4, (month.totalPaise / maxSpend) * 100)
              : 0;
            const selected = month.key === selectedMonth.key;
            return (
              <button
                key={month.key}
                type="button"
                className={`expense-trend__bar ${selected ? "expense-trend__bar--selected" : ""}`}
                aria-pressed={selected}
                aria-label={`${month.fullLabel}: ${inr(month.totalPaise)} across ${month.paymentCount} payments`}
                title={`${month.fullLabel}: ${inr(month.totalPaise)}`}
                onClick={() => setSelectedMonthKey(month.key)}
              >
                <span className="expense-trend__bar-area">
                  <span className="expense-trend__bar-fill" style={{ height: `${height}%` }} />
                </span>
                <span className="expense-trend__month">{month.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="expense-chart-card">
        <div className="expense-chart-card__head">
          <div>
            <h2 className="subs-h">Expenses by category</h2>
            <p className="expense-chart-card__sub">Category totals for the selected period</p>
          </div>
          <strong className="expense-chart-card__total">{inr(totalPaise)}</strong>
        </div>

        {categories.length === 0 ? (
          <p className="cat-empty">No confirmed expenses in this period yet.</p>
        ) : (
          <div className="expense-pie">
            <svg className="expense-pie__chart" viewBox="0 0 42 42" role="img" aria-label={`Expense category pie chart. Total ${inr(totalPaise)}.`}>
              <circle cx="21" cy="21" r="15.915" fill="none" stroke="#edf0fc" strokeWidth="7" />
              {pieSegments.map((segment) => (
                <circle
                  key={segment.id}
                  cx="21"
                  cy="21"
                  r="15.915"
                  fill="none"
                  stroke={segment.color}
                  strokeWidth="7"
                  strokeDasharray={`${segment.share} ${100 - segment.share}`}
                  strokeDashoffset={-segment.offset}
                  transform="rotate(-90 21 21)"
                />
              ))}
              <text x="21" y="20" textAnchor="middle" className="expense-pie__center-label">CATEGORIES</text>
              <text x="21" y="24.5" textAnchor="middle" className="expense-pie__center-value">{categories.length}</text>
            </svg>
            <ul className="expense-pie__legend">
              {categories.map((category) => (
                <li key={category.id} className="expense-pie__item">
                  <span className="expense-pie__swatch" style={{ backgroundColor: category.color }} aria-hidden="true" />
                  <span className="expense-pie__label">{category.label}</span>
                  <span className="expense-pie__amount">{inr(category.totalPaise)}</span>
                  <span className="expense-pie__share">{Math.round((category.totalPaise / totalPaise) * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="expense-chart-card__note">Only successful, non-refunded payments are included.</p>
      </div>
    </section>
  );
}
