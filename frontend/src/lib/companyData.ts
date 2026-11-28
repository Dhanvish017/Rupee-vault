import { clearLegacyProfile, DEFAULT_PROFILE, hydrateProfile, legacyProfile, type CompanyProfile } from "../data/companyProfile";
import { clearLegacyLedger, hydrateLedger, legacyBudgets, legacyPayments } from "./ledger";
import {
  clearLegacyCollections,
  hydrateCompanyCollections,
  legacyCompanyCollections,
} from "./stores";
import { clearLegacySubscriptions, hydrateSubs, legacySubscriptions } from "./subStore";
import { fetchCompanyData, importLegacyCompanyData } from "./auth";

function applyCompanyData(data: Awaited<ReturnType<typeof fetchCompanyData>>) {
  const currentProfile: CompanyProfile = data.profile ?? { ...DEFAULT_PROFILE, companyName: data.companyName };
  hydrateProfile(currentProfile);
  hydrateCompanyCollections({
    billers: data.billers,
    vendors: data.vendors,
    properties: data.properties,
    employees: data.employees,
  });
  hydrateSubs(data.subscriptions);
  hydrateLedger(data);
  return currentProfile;
}

export async function refreshCompanyData() {
  return applyCompanyData(await fetchCompanyData());
}

export function clearCompanyData() {
  hydrateProfile(DEFAULT_PROFILE);
  hydrateCompanyCollections({ billers: [], vendors: [], properties: [], employees: [] });
  hydrateSubs([]);
  hydrateLedger({ budgets: {}, payments: [] });
}

export async function syncCompanyData(canImportLegacy = true) {
  const legacyCollections = legacyCompanyCollections();
  const employees = legacyCollections.employees.map((employee) => {
    const oldSalary = (employee as typeof employee & { salary?: number }).salary;
    return employee.salaryPaise === undefined && Number.isSafeInteger(oldSalary) && oldSalary! > 0
      ? { ...employee, salaryPaise: oldSalary! * 100 }
      : employee;
  });
  if (canImportLegacy) {
    const profile = legacyProfile();
    await importLegacyCompanyData({
      profile: profile && profile.companyName.trim().length >= 2 ? profile : null,
      budgets: legacyBudgets(),
      ...legacyCollections,
      employees,
      subscriptions: legacySubscriptions(),
      legacyPayments: legacyPayments(),
    });
  }

  const currentProfile = applyCompanyData(await fetchCompanyData());

  if (canImportLegacy) {
    clearLegacyCollections();
    clearLegacyLedger();
    clearLegacySubscriptions();
    clearLegacyProfile();
  }
  return currentProfile;
}
