import type { ReactNode } from "react";
import {
  BarsIcon,
  BoltCircleIcon,
  BookIcon,
  BroomIcon,
  BuildingIcon,
  CateringIcon,
  CloudIcon,
  PieIcon,
  PlugIcon,
  ShieldSmallIcon,
  SoftwareIcon,
  WalletIcon,
  WaterIcon,
  WifiFilledIcon,
  WrenchIcon,
} from "../components/Icons";

export interface Category {
  id: string;
  label: string;
  icon: ReactNode;
  /** Matching service_key(s) in Organization Admin -> Enterprise Services & Modules */
  serviceKeys: string[];
  /** One of the six headline actions: shown on Home and (with its icon) at the top of "All services". */
  quick?: boolean;
}

/** Number of quick actions shown on the Home screen before "See All". */
export const HOME_VISIBLE_COUNT = 6;

/** Order matters: the first HOME_VISIBLE_COUNT appear on Home, the full list on the "All services" screen. */
export const CATEGORIES: Category[] = [
  { id: "pay-bills", label: "Pay Bills", icon: <BoltCircleIcon />, serviceKeys: ["pay_bills"], quick: true },
  { id: "track-expenses", label: "Track Expenses", icon: <BarsIcon />, serviceKeys: ["track_expenses"], quick: true },
  { id: "view-history", label: "View History", icon: <BookIcon />, serviceKeys: ["view_history"], quick: true },
  { id: "salary-details", label: "Salary Details", icon: <WalletIcon />, serviceKeys: ["salary_details"], quick: true },
  { id: "utilities", label: "Utilities", icon: <PlugIcon />, serviceKeys: ["utilities"], quick: true },
  { id: "reports", label: "Reports", icon: <PieIcon />, serviceKeys: ["reports"], quick: true },
  { id: "software", label: "Software Subscriptions", icon: <SoftwareIcon />, serviceKeys: ["software_subs"] },
  { id: "rent", label: "Office Rent", icon: <BuildingIcon />, serviceKeys: ["office_rent"] },
  { id: "electricity", label: "Electricity", icon: <BoltCircleIcon />, serviceKeys: ["electricity"] },
  { id: "internet", label: "Internet/ WiFi", icon: <WifiFilledIcon />, serviceKeys: ["internet_wifi"] },
  { id: "water", label: "Drinking Water", icon: <WaterIcon />, serviceKeys: ["drinking_water"] },
  { id: "housekeeping", label: "Housekeeping", icon: <BroomIcon />, serviceKeys: ["housekeeping"] },
  { id: "catering", label: "Catering", icon: <CateringIcon />, serviceKeys: ["catering"] },
  { id: "maintenance", label: "Office maintenance", icon: <WrenchIcon />, serviceKeys: ["office_maint"] },
  { id: "security", label: "Security/ Salary", icon: <ShieldSmallIcon />, serviceKeys: ["security_svcs", "salary"] },
  { id: "budget", label: "Corporate Budget", icon: <WalletIcon />, serviceKeys: ["corporate_budget"] },
  { id: "cloud", label: "Cloud/ Azure", icon: <CloudIcon />, serviceKeys: ["cloud_azure"] },
];

export function isCategoryEnabled(cat: Category, enabledKeys: Set<string> | null): boolean {
  if (!enabledKeys) return true;
  return cat.serviceKeys.some((key) => enabledKeys.has(key));
}
