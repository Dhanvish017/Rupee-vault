import { useSyncExternalStore } from "react";
import type { BillingCycle } from "../data/subscriptions";
import { deleteCompanyRecord, saveCompanyRecord } from "./auth";

export interface ActiveSubscription {
  id: string;
  serviceId: "software" | "cloud";
  providerId: string;
  providerName: string;
  providerMark: string;
  planName: string;
  seats: number;
  cycle: BillingCycle;
  /** per-period amount incl. GST, in paise */
  amountPaise: number;
  startedAt: string;
  nextRenewalAt: string;
  autopay: boolean;
  /** days before renewal to remind; 0 = off */
  reminderDays: number;
  lastTxnId: string;
  method: string;
}

const DEFAULT_KEY = "eruppee.subscriptions.v1";
const CLOUD_KEY = "eruppee.subscriptions.cloud.v1";
let allSubscriptions: ActiveSubscription[] = [];
const listeners = new Set<() => void>();

const serviceForKey = (key?: string): ActiveSubscription["serviceId"] =>
  key === CLOUD_KEY || key?.includes(".cloud.") ? "cloud" : "software";

export function loadSubs(key: string = DEFAULT_KEY): ActiveSubscription[] {
  return allSubscriptions.filter((subscription) => subscription.serviceId === serviceForKey(key));
}

export function useSubs(key?: string): ActiveSubscription[] {
  const all = useSyncExternalStore(
    (notify) => { listeners.add(notify); return () => listeners.delete(notify); },
    () => allSubscriptions,
  );
  return all.filter((subscription) => subscription.serviceId === serviceForKey(key));
}

function readLegacy(key: string, serviceId: ActiveSubscription["serviceId"]): ActiveSubscription[] {
  try {
    const records: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(records)
      ? records.filter((record): record is Omit<ActiveSubscription, "serviceId"> & { serviceId?: string } =>
          !!record && typeof record === "object" && typeof record.id === "string")
        .map((record) => ({ ...record, serviceId }))
      : [];
  } catch {
    return [];
  }
}

export function legacySubscriptions(): ActiveSubscription[] {
  return [...readLegacy(DEFAULT_KEY, "software"), ...readLegacy(CLOUD_KEY, "cloud")];
}

export async function saveSubs(list: ActiveSubscription[], key: string = DEFAULT_KEY): Promise<void> {
  const serviceId = serviceForKey(key);
  const previous = loadSubs(key);
  const next = list.map((item) => ({ ...item, serviceId }));
  const nextIds = new Set(next.map((item) => item.id));
  for (const item of previous) {
    if (!nextIds.has(item.id)) await deleteCompanyRecord("subscriptions", item.id);
  }
  for (const item of next) await saveCompanyRecord("subscriptions", item.id, item);
  allSubscriptions = [...allSubscriptions.filter((item) => item.serviceId !== serviceId), ...next];
  listeners.forEach((notify) => notify());
}

export function hydrateSubs(records: ActiveSubscription[]) {
  allSubscriptions = records;
  listeners.forEach((notify) => notify());
}

export function clearLegacySubscriptions() {
  localStorage.removeItem(DEFAULT_KEY);
  localStorage.removeItem(CLOUD_KEY);
}
