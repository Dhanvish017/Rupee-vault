import { apiRequest } from "./auth";

export interface ElectricityBoard {
  id: string;
  name: string;
  state: string;
  code: string;
  paramLabel: string;
  minLen: number;
  maxLen: number;
  sample: string;
}

export interface ElectricityBill {
  ok: boolean;
  boardId: string;
  boardName: string;
  boardCode: string;
  state: string;
  consumerNumber: string;
  consumerName: string;
  billNumber: string;
  billPeriod: string;
  billDate: string;
  dueDate: string;
  unitsConsumed: number;
  amountRupees: number;
  totalPaise: number;
  status: "UNPAID" | "PAID";
  tariffCategory: string;
  sanctionedLoadKw: number;
  arrearsRupees: number;
  fetchedAt: string;
  /** Server-supplied note: deterministic simulated reference bill, not a live board fetch. */
  _note?: string;
}

export interface BankInfo {
  code: string;
  name: string;
  type: string;
  mark: string;
  upi: boolean;
}

export interface IfscDetails {
  ok: boolean;
  ifsc: string;
  bank: string;
  branch: string;
  address?: string;
  city: string;
  state: string;
  upi: boolean;
  neft: boolean;
  imps: boolean;
  rtgs: boolean;
  verified: boolean;
}

// In-memory cache for client-side instant retrieval
const ifscClientCache = new Map<string, IfscDetails>();
const billClientCache = new Map<string, ElectricityBill>();
let cachedBoards: ElectricityBoard[] | null = null;

/**
 * Fetch the electricity board catalogue from the backend.
 * Failures are propagated so the UI can show an error and a retry — never silent hard-coded boards.
 */
export async function fetchElectricityBoards(): Promise<ElectricityBoard[]> {
  if (cachedBoards && cachedBoards.length > 0) return cachedBoards;
  const res = await apiRequest<{ ok: boolean; boards: ElectricityBoard[] }>("/api/utility/electricity/boards");
  cachedBoards = res.boards;
  return res.boards;
}

/**
 * Fetch a DETERMINISTIC SIMULATED reference bill from the backend.
 * The backend returns `_note: "Simulated reference bill; no payment is initiated."`
 * There is no real-time BBPS/DISCOM integration in this build.
 */
export async function fetchElectricityBill(boardId: string, consumerNumber: string): Promise<ElectricityBill> {
  const cacheKey = `${boardId}|${consumerNumber.trim()}`;
  if (billClientCache.has(cacheKey)) {
    return billClientCache.get(cacheKey)!;
  }
  const bill = await apiRequest<ElectricityBill>("/api/utility/electricity/fetch-bill", {
    method: "POST",
    body: JSON.stringify({ boardId, consumerNumber: consumerNumber.trim() }),
  });
  billClientCache.set(cacheKey, bill);
  return bill;
}

/**
 * IFSC lookup against the backend's reference catalogue. The backend reports
 * `verified: false`; this is not a live RBI/bank verification.
 */
export async function lookupIfsc(ifscCode: string): Promise<IfscDetails> {
  const code = ifscCode.trim().toUpperCase();
  if (ifscClientCache.has(code)) {
    return ifscClientCache.get(code)!;
  }
  const details = await apiRequest<IfscDetails>(`/api/bank/ifsc/${encodeURIComponent(code)}`);
  ifscClientCache.set(code, details);
  return details;
}

/**
 * Validates bank account number and IFSC
 */
export async function validateBankAccount(accountNumber: string, ifsc: string) {
  return apiRequest<{
    ok: boolean;
    valid: boolean;
    accountMasked: string;
    bank: string;
    branch: string;
    city: string;
    ifsc: string;
  }>("/api/bank/validate-account", {
    method: "POST",
    body: JSON.stringify({ accountNumber: accountNumber.trim(), ifsc: ifsc.trim().toUpperCase() }),
  });
}
