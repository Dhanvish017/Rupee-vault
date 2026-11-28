import { saveCompanyRecord } from "../lib/auth";

export interface CompanyProfile {
  companyName: string;
  gstin: string;
  pan: string;
  email: string;
  phone: string;
  address: string;
  /** Company collection UPI ID (VPA) - what the QR points to */
  upiId: string;
  /** 4-digit merchant category code (optional) */
  mcc: string;
}

export const DEFAULT_PROFILE: CompanyProfile = {
  companyName: "",
  gstin: "",
  pan: "",
  email: "",
  phone: "",
  address: "",
  upiId: "",
  mcc: "",
};

const KEY = "eruppee.companyProfile.v1";
let profile = DEFAULT_PROFILE;

export function loadProfile(): CompanyProfile {
  return profile;
}

export function legacyProfile(): CompanyProfile | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_PROFILE, ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
}

export function hydrateProfile(value: CompanyProfile) {
  profile = { ...DEFAULT_PROFILE, ...value };
}

export async function saveProfile(p: CompanyProfile): Promise<void> {
  const saved = await saveCompanyRecord("profile", "profile", p);
  profile = { ...DEFAULT_PROFILE, ...(saved.record as CompanyProfile) };
}

export function clearLegacyProfile() {
  localStorage.removeItem(KEY);
}
