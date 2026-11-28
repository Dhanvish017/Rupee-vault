import { useEffect, useSyncExternalStore } from "react";
import { fetchGatewayConfig, type GatewayConfig } from "./razorpay";

/** Saved Razorpay config status shared by settings, home and the sidebar (not a live connection test). */
type S = { cfg: GatewayConfig | null; loading: boolean; error: string | null };
let state: S = { cfg: null, loading: true, error: null };
const subs = new Set<() => void>();
const set = (n: Partial<S>) => {
  state = { ...state, ...n };
  subs.forEach((f) => f());
};

export async function refreshGateway() {
  set({ loading: true });
  try {
    set({ cfg: await fetchGatewayConfig(), error: null, loading: false });
  } catch (e) {
    set({ cfg: null, error: (e as Error).message, loading: false });
  }
}

/**
 * Saved Razorpay config status, shared by Settings, Home and the sidebar.
 * Consumers must branch on `error`: a failed status fetch means "unavailable — Retry",
 * never "Not connected" or "Connect Razorpay".
 */
export function useGateway() {
  const s = useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => state);
  useEffect(() => { if (s.loading && !s.cfg && !s.error) void refreshGateway(); }, [s.loading, s.cfg, s.error]);
  return s;
}
