import { useState } from "react";
import {
  BoltCircleIcon,
  BuildingIcon,
  ChevronRightIcon,
  CloudIcon,
  SoftwareIcon,
  WaterIcon,
  WifiFilledIcon,
} from "../../components/Icons";
import { useLedger } from "../../lib/ledger";
import { PendingApprovals, ServiceHeader } from "./shared";

interface Props {
  mode?: "all" | "utilities";
  enabledServiceKeys?: Set<string> | null;
  onSelect: (serviceId: string) => void;
  onExit: () => void;
}

interface BillOption {
  id: string;
  serviceKey: string;
  title: string;
  sub: string;
  icon: React.ReactNode;
  category: "utility" | "corporate";
}

const BILL_OPTIONS: BillOption[] = [
  {
    id: "electricity",
    serviceKey: "electricity",
    title: "Electricity",
    sub: "Pay state power boards & electricity utility bills",
    icon: <BoltCircleIcon size={24} />,
    category: "utility",
  },
  {
    id: "internet",
    serviceKey: "internet_wifi",
    title: "Internet / WiFi",
    sub: "Broadband, fiber & corporate leased-line providers",
    icon: <WifiFilledIcon size={24} />,
    category: "utility",
  },
  {
    id: "water",
    serviceKey: "drinking_water",
    title: "Drinking Water",
    sub: "Packaged 20L jars, tank supply & municipal water",
    icon: <WaterIcon size={24} />,
    category: "utility",
  },
  {
    id: "rent",
    serviceKey: "office_rent",
    title: "Office Rent",
    sub: "Monthly office lease & landlord rent with TDS tracking",
    icon: <BuildingIcon size={24} />,
    category: "corporate",
  },
  {
    id: "software",
    serviceKey: "software_subs",
    title: "Software Subscriptions",
    sub: "SaaS subscriptions (Slack, Google Workspace, GitHub)",
    icon: <SoftwareIcon size={24} />,
    category: "corporate",
  },
  {
    id: "cloud",
    serviceKey: "cloud_azure",
    title: "Cloud / Azure",
    sub: "Cloud computing & server infrastructure support plans",
    icon: <CloudIcon size={24} />,
    category: "corporate",
  },
];

export default function BillsHub({ mode = "all", enabledServiceKeys, onSelect, onExit }: Props) {
  const ledger = useLedger();
  const [filter, setFilter] = useState<"all" | "utility" | "corporate">(mode === "utilities" ? "utility" : "all");

  const visibleOptions = BILL_OPTIONS.filter((opt) => {
    if (enabledServiceKeys && !enabledServiceKeys.has(opt.serviceKey)) return false;
    if (filter === "all") return true;
    return opt.category === filter;
  });

  const utilityPayments = ledger.payments.filter((p) =>
    ["electricity", "internet", "water", "rent", "software", "cloud"].includes(p.serviceId)
  );

  return (
    <div className="screen screen--subs">
      <ServiceHeader
        title={mode === "utilities" ? "Utilities" : "Pay Bills"}
        sub={mode === "utilities" ? "Select electricity, water, or broadband bills" : "Select a utility or corporate bill to pay"}
        onBack={onExit}
      >
        {mode === "all" && (
          <div className="cat-search-wrap">
            <div className="seg seg--header" role="tablist" aria-label="Bill categories">
              <button
                type="button"
                role="tab"
                aria-selected={filter === "all"}
                className={`seg__btn ${filter === "all" ? "seg__btn--on" : ""}`}
                onClick={() => setFilter("all")}
              >
                All Bills
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === "utility"}
                className={`seg__btn ${filter === "utility" ? "seg__btn--on" : ""}`}
                onClick={() => setFilter("utility")}
              >
                Utilities
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === "corporate"}
                className={`seg__btn ${filter === "corporate" ? "seg__btn--on" : ""}`}
                onClick={() => setFilter("corporate")}
              >
                Corporate
              </button>
            </div>
          </div>
        )}
      </ServiceHeader>

      <main className="cat-body subs-body">
        <PendingApprovals payments={utilityPayments} />

        <h2 className="subs-h">Choose a bill type to pay</h2>
        <ul className="subs-list">
          {visibleOptions.map((opt) => (
            <li key={opt.id}>
              <button
                type="button"
                className="subs-row"
                onClick={() => onSelect(opt.id)}
              >
                <span className="mark">{opt.icon}</span>
                <span className="subs-row__text">
                  <span className="subs-row__name">{opt.title}</span>
                  <span className="subs-row__sub">{opt.sub}</span>
                </span>
                <ChevronRightIcon size={18} className="subs-row__chev" />
              </button>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
