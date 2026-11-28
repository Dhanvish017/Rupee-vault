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
  /** One of the six headline actions: shown on Home and (with its icon) at the top of "All services". */
  quick?: boolean;
}

/** Number of quick actions shown on the Home screen before "See All". */
export const HOME_VISIBLE_COUNT = 6;

/** Order matters: the first HOME_VISIBLE_COUNT appear on Home, the full list on the "All services" screen. */
export const CATEGORIES: Category[] = [
  { id: "pay-bills", label: "Pay Bills", icon: <BoltCircleIcon />, quick: true },
  { id: "track-expenses", label: "Track Expenses", icon: <BarsIcon />, quick: true },
  { id: "view-history", label: "View History", icon: <BookIcon />, quick: true },
  { id: "salary-details", label: "Salary Details", icon: <WalletIcon />, quick: true },
  { id: "utilities", label: "Utilities", icon: <PlugIcon />, quick: true },
  { id: "reports", label: "Reports", icon: <PieIcon />, quick: true },
  { id: "software", label: "Software Subscriptions", icon: <SoftwareIcon /> },
  { id: "rent", label: "Office Rent", icon: <BuildingIcon /> },
  { id: "electricity", label: "Electricity", icon: <BoltCircleIcon /> },
  { id: "internet", label: "Internet/ WiFi", icon: <WifiFilledIcon /> },
  { id: "water", label: "Drinking Water", icon: <WaterIcon /> },
  { id: "housekeeping", label: "Housekeeping", icon: <BroomIcon /> },
  { id: "catering", label: "Catering", icon: <CateringIcon /> },
  { id: "maintenance", label: "Office maintenance", icon: <WrenchIcon /> },
  { id: "security", label: "Security/ Salary", icon: <ShieldSmallIcon /> },
  { id: "budget", label: "Corporate Budget", icon: <WalletIcon /> },
  { id: "cloud", label: "Cloud/ Azure", icon: <CloudIcon /> },
];
