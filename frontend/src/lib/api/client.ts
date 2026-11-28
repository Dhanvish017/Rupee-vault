/** Bearer JWT client and the single money/id adapter for the new UI.
 *
 * The FastAPI backend stores rupees as decimals and ids as integers. The new
 * screens work in integer paise and string ids; every conversion goes through
 * the helpers in this file so no screen talks to the backend directly.
 */

const TOKEN_KEY = "erupeer-access-token";
const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "/api";

let accessToken = sessionStorage.getItem(TOKEN_KEY) ?? "";

export function getAccessToken(): string {
  return accessToken;
}

export function setAccessToken(token: string): void {
  accessToken = token;
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

export function clearAccessToken(silent = false): void {
  accessToken = "";
  sessionStorage.removeItem(TOKEN_KEY);
  // Explicit sign-out is not a session expiry; only real 401s should warn the user.
  if (!silent) window.dispatchEvent(new CustomEvent("erupeer:unauthorized"));
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(message: string, status: number, detail: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

function messageFromDetail(detail: unknown, status: number): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => (typeof item === "object" && item && "msg" in item ? String((item as { msg: unknown }).msg) : String(item)))
      .filter(Boolean);
    if (messages.length) return messages.join("; ");
  }
  if (detail && typeof detail === "object") {
    const record = detail as Record<string, unknown>;
    const candidate = record.detail ?? record.message ?? record.msg;
    if (typeof candidate === "string") return candidate;
  }
  return `Request failed (${status}).`;
}

function fullUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  if (path === API_BASE || path.startsWith(`${API_BASE}/`)) return path;
  const tail = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE.replace(/\/$/, "")}${tail}`;
}

export interface ApiOptions {
  /** Set false for public auth calls so a 401 does not clear an existing session. */
  auth?: boolean;
  /** Return the raw Response (used for downloads). */
  raw?: boolean;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}, options: ApiOptions = {}): Promise<T> {
  const auth = options.auth !== false;
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && !(init.body instanceof URLSearchParams)) {
    headers.set("Content-Type", "application/json");
  }
  if (auth && getAccessToken()) headers.set("Authorization", `Bearer ${getAccessToken()}`);

  let response: Response;
  try {
    response = await fetch(fullUrl(path), { ...init, headers });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0, null);
  }

  if (auth && response.status === 401) clearAccessToken();
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = body?.detail ?? body?.error ?? body?.message ?? null;
    throw new ApiError(messageFromDetail(detail, response.status), response.status, detail);
  }
  if (options.raw) return response as unknown as T;
  if (response.status === 204) return undefined as T;
  return (await response.json().catch(() => null)) as T;
}

/* ----------------------------- adapter layer ----------------------------- */

export function toPaise(rupees: number | string): number {
  const value = typeof rupees === "string" ? Number(rupees.trim()) : rupees;
  if (!Number.isFinite(value)) throw new Error("Invalid rupee amount.");
  return Math.round((value + Number.EPSILON) * 100);
}

export function fromPaise(paise: number | string): number {
  const value = typeof paise === "string" ? Number(paise.trim()) : paise;
  if (!Number.isFinite(value)) throw new Error("Invalid paise amount.");
  return Math.round(value) / 100;
}

export function formatRupees(paise: number | string): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(
    fromPaise(paise),
  );
}

export function idToString(id: number | string | null | undefined): string {
  return id === null || id === undefined ? "" : String(id);
}

export function idToNumber(id: string | number | null | undefined): number | null {
  if (id === null || id === undefined || id === "") return null;
  const value = Number(id);
  return Number.isFinite(value) ? value : null;
}
