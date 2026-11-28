import { useSyncExternalStore } from "react";
import { deleteCompanyRecord, saveCompanyRecord, type CompanyCollection } from "./auth";

/**
 * In-memory company list mirrored to the authenticated API. Legacy browser data is read
 * only during the one-time migration performed after sign-in.
 */
export function createCollection<T extends { id: string }>(collection: CompanyCollection, legacyKey: string) {
  let items: T[] = [];
  const subs = new Set<() => void>();
  const commit = (n: T[]) => {
    items = n;
    subs.forEach((f) => f());
  };
  return {
    use: () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => items),
    add: async (x: Omit<T, "id">): Promise<T> => {
      const rec = { ...x, id: "i" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36) } as T;
      const saved = await saveCompanyRecord(collection, rec.id, rec);
      const serverRecord = saved.record as T;
      commit([...items, serverRecord]);
      return serverRecord;
    },
    remove: async (id: string): Promise<void> => {
      await deleteCompanyRecord(collection, id);
      commit(items.filter((i) => i.id !== id));
    },
    hydrate: (records: T[]) => commit(records),
    legacy: (): T[] => {
      try {
        const value: unknown = JSON.parse(localStorage.getItem(legacyKey) || "[]");
        return Array.isArray(value) ? value.filter((item): item is T => !!item && typeof item === "object" && typeof item.id === "string") : [];
      } catch {
        return [];
      }
    },
    clearLegacy: () => localStorage.removeItem(legacyKey),
  };
}
