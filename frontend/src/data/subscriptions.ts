/**
 * Software-subscription catalogue (DUMMY / SAMPLE data).
 * These providers, plans and prices are hard-coded in the browser. They are NOT fetched from a
 * backend, are not live vendor prices, and must be visibly labelled as samples in the UI.
 * There is no vendor-billing API in this build; do not treat any quote below as a real price.
 */

export type BillingCycle = "monthly" | "yearly";

export interface Plan {
  id: string;
  name: string;
  blurb: string;
  /** USD per month (per seat when `perSeat`) */
  monthlyUsd: number;
  /** USD per month when billed yearly (omit if no yearly option) */
  yearlyMonthlyUsd?: number;
  perSeat?: boolean;
  minSeats?: number;
  features: string[];
  popular?: boolean;
}

export interface Provider {
  id: string;
  name: string;
  tagline: string;
  /** 1-2 letter mark - we deliberately don't ship third-party logos */
  mark: string;
  plans: Plan[];
}

/**
 * Adds a visible sample-data marker to fields the catalogue screens actually render.
 * Object shapes are unchanged (same keys/types) so all existing consumers keep working.
 */
const withSampleLabels = (providers: Provider[]): Provider[] => providers.map((provider) => ({
  ...provider,
  tagline: `Demo sample catalogue · ${provider.tagline}`,
  plans: provider.plans.map((plan) => ({
    ...plan,
    name: `${plan.name} (sample)`,
    blurb: `Sample price (not live) · ${plan.blurb}`,
  })),
}));

/** Demo/sample catalogue — static, not fetched from any backend. */
export const PROVIDERS: Provider[] = withSampleLabels([
  {
    id: "cursor",
    name: "Cursor",
    tagline: "AI code editor",
    mark: "Cu",
    plans: [
      { id: "cursor-pro", name: "Pro", blurb: "For individual developers", monthlyUsd: 20, popular: true,
        features: ["Extended agent limits", "Unlimited tab completions", "Access to frontier models"] },
      { id: "cursor-pro-plus", name: "Pro+", blurb: "3x the usage of Pro", monthlyUsd: 60,
        features: ["Everything in Pro", "3x usage on frontier models"] },
      { id: "cursor-ultra", name: "Ultra", blurb: "20x the usage of Pro", monthlyUsd: 200,
        features: ["Everything in Pro", "20x usage on frontier models", "Priority access to new features"] },
      { id: "cursor-teams", name: "Teams", blurb: "For companies - per seat", monthlyUsd: 40, perSeat: true, minSeats: 2,
        features: ["Everything in Pro", "Central billing", "Org-wide privacy controls", "SSO"] },
    ],
  },
  {
    id: "claude",
    name: "Claude",
    tagline: "AI assistant by Anthropic",
    mark: "Cl",
    plans: [
      { id: "claude-pro", name: "Pro", blurb: "For everyday work", monthlyUsd: 20, yearlyMonthlyUsd: 17, popular: true,
        features: ["More usage than Free", "Projects & research", "Claude Code access"] },
      { id: "claude-max5", name: "Max 5x", blurb: "5x the usage of Pro", monthlyUsd: 100,
        features: ["Everything in Pro", "5x usage", "Priority access"] },
      { id: "claude-max20", name: "Max 20x", blurb: "20x the usage of Pro", monthlyUsd: 200,
        features: ["Everything in Pro", "20x usage", "Priority access"] },
      { id: "claude-team", name: "Team Standard", blurb: "For companies - per seat", monthlyUsd: 25, yearlyMonthlyUsd: 20, perSeat: true, minSeats: 5,
        features: ["Everything in Pro", "Central billing & admin", "Shared projects"] },
      { id: "claude-team-premium", name: "Team Premium", blurb: "Heavier usage - per seat", monthlyUsd: 125, yearlyMonthlyUsd: 100, perSeat: true, minSeats: 5,
        features: ["Everything in Team Standard", "Higher usage limits", "Claude Code for the team"] },
    ],
  },
]);

/* ------------------------------ pricing ------------------------------ */

/** Sample FX rate used only for demo quotes; not a live forex rate. */
export const USD_INR = 88;
/** GST on imported software services (shown as a line item) */
export const GST_RATE = 0.18;
/** UPI AutoPay per-debit limit without extra approval (RBI) */
export const AUTOPAY_NO_AFA_LIMIT_PAISE = 15000 * 100;

export interface Quote {
  basePaise: number;
  gstPaise: number;
  totalPaise: number;
  /** price per period incl. GST, used as the mandate's max debit */
  cycle: BillingCycle;
  seats: number;
}

/** All money is integer paise - never floats - to avoid rounding drift. */
export function quote(plan: Plan, cycle: BillingCycle, seats: number): Quote {
  const usdPerMonth = cycle === "yearly" && plan.yearlyMonthlyUsd ? plan.yearlyMonthlyUsd : plan.monthlyUsd;
  const months = cycle === "yearly" && plan.yearlyMonthlyUsd ? 12 : 1;
  const effectiveCycle: BillingCycle = months === 12 ? "yearly" : "monthly";
  const s = plan.perSeat ? Math.max(seats, plan.minSeats ?? 1) : 1;
  const basePaise = Math.round(usdPerMonth * months * USD_INR * 100) * s;
  const gstPaise = Math.round(basePaise * GST_RATE);
  return { basePaise, gstPaise, totalPaise: basePaise + gstPaise, cycle: effectiveCycle, seats: s };
}

export const inr = (paise: number) =>
  "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });

export function addPeriod(from: Date, cycle: BillingCycle): Date {
  const d = new Date(from);
  if (cycle === "yearly") d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d;
}

export const fmtDate = (iso: string | Date) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/* --------------------- Cloud / Azure (same engine, recurring payments) --------------------- */
/**
 * Cloud commitment plans (DUMMY / SAMPLE data). Real cloud bills are usage-based; here a company
 * pre-pays a monthly commitment / support plan via AutoPay. Prices are static samples, not fetched
 * from a provider billing API, and are labelled as such in the UI.
 */
export const CLOUD_PROVIDERS: Provider[] = withSampleLabels([
  {
    id: "azure",
    name: "Microsoft Azure",
    tagline: "Cloud compute, storage & AI",
    mark: "Az",
    plans: [
      { id: "azure-dev", name: "Developer Support", blurb: "Technical support for non-production", monthlyUsd: 29, features: ["Business-hours support", "Email & portal cases"] },
      { id: "azure-standard", name: "Standard Support", blurb: "For production workloads", monthlyUsd: 100, popular: true, features: ["24x7 support", "1-hour critical response"] },
      { id: "azure-credit-1k", name: "Prepaid Credit - $1,000", blurb: "Monthly prepaid consumption credit", monthlyUsd: 1000, features: ["Applied to usage across services", "Predictable monthly spend"] },
      { id: "azure-credit-5k", name: "Prepaid Credit - $5,000", blurb: "Monthly prepaid consumption credit", monthlyUsd: 5000, features: ["Applied to usage across services", "Best for larger workloads"] },
    ],
  },
  {
    id: "aws",
    name: "Amazon Web Services",
    tagline: "Cloud infrastructure",
    mark: "Aw",
    plans: [
      { id: "aws-dev", name: "Developer Support", blurb: "Guidance during business hours", monthlyUsd: 29, features: ["Business-hours email support"] },
      { id: "aws-business", name: "Business Support", blurb: "For production workloads", monthlyUsd: 100, popular: true, features: ["24x7 phone, chat & email", "1-hour urgent response"] },
      { id: "aws-credit-2k", name: "Prepaid Credit - $2,000", blurb: "Monthly prepaid consumption credit", monthlyUsd: 2000, features: ["Applied to usage across services"] },
    ],
  },
  {
    id: "gcp",
    name: "Google Cloud",
    tagline: "Cloud platform & Workspace infra",
    mark: "Gc",
    plans: [
      { id: "gcp-standard", name: "Standard Support", blurb: "For production workloads", monthlyUsd: 29, popular: true, features: ["Business-hours support", "4-hour P1 response"] },
      { id: "gcp-enhanced", name: "Enhanced Support", blurb: "24x7 for critical workloads", monthlyUsd: 500, features: ["24x7 support", "1-hour P1 response"] },
      { id: "gcp-credit-2k", name: "Prepaid Credit - $2,000", blurb: "Monthly prepaid consumption credit", monthlyUsd: 2000, features: ["Applied to usage across services"] },
    ],
  },
]);
