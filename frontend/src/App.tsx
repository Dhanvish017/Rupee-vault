import { useCallback, useEffect, useMemo, useState } from "react";
import Login from "./screens/Login";
import Home from "./screens/Home";
import Categories from "./screens/Categories";
import { CATEGORIES, isCategoryEnabled } from "./data/categories";
import { fetchOrgServices, type OrgServiceItem } from "./lib/orgadmin";
import Profile from "./screens/Profile";
import SubscriptionsFlow from "./screens/subscriptions/SubscriptionsFlow";
import BillPayFlow from "./screens/services/BillPayFlow";
import RentFlow from "./screens/services/RentFlow";
import SecurityFlow from "./screens/services/SecurityFlow";
import BudgetScreen from "./screens/services/BudgetScreen";
import BillsHub from "./screens/services/BillsHub";
import QrScanModal from "./components/QrScanModal";
import PayScreen from "./screens/services/PayScreen";
import { CLOUD_PROVIDERS } from "./data/subscriptions";
import type { NavId } from "./components/BottomNav";
import type { PaymentRequest } from "./lib/ledger";
import { DEFAULT_PROFILE, loadProfile, saveProfile, type CompanyProfile } from "./data/companyProfile";
import Sidebar, { type SideId } from "./components/Sidebar";
import Settings from "./screens/pages/Settings";
import Support from "./screens/pages/Support";
import Contact from "./screens/pages/Contact";
import History from "./screens/pages/History";
import Approvals from "./screens/pages/Approvals";
import Audit from "./screens/pages/Audit";
import VerifyEmail from "./screens/VerifyEmail";
import PasswordReset from "./screens/PasswordReset";
import AdminDashboard from "./screens/admin/AdminDashboard";
import OrgAdminDashboard from "./screens/admin/OrgAdminDashboard";
import EmployeeDashboard from "./screens/employee/EmployeeDashboard";
import { RoleShell } from "./vendor/legacyRoles";
import type { TopPage } from "./lib/nav";
import {
  confirmMfa,
  confirmPasswordReset,
  currentUser,
  getAccessToken,
  login as signInWithPassword,
  logout,
  requestPasswordReset,
  resendMfa,
  type AuthUser,
} from "./lib/auth";
import { clearCompanyData, refreshCompanyData, syncCompanyData } from "./lib/companyData";

type Screen =
  | "login" | "verify-email" | "password-reset" | "home" | "categories" | "profile"
  | "category" | TopPage | "contact" | "vendor-portal"
  | "admin-dashboard" | "org-admin-dashboard" | "employee-dashboard";
type BudgetTab = "overview" | "allowances" | "reports";
type SalaryMode = "menu" | "payroll" | "agency";
type CategoryReturnScreen = "home" | "categories";

/** Headline quick actions reuse the existing flows. */
const QUICK_ACTIONS: Record<string, { id: string; tab?: BudgetTab; mode?: SalaryMode }> = {
  "pay-bills": { id: "bills-hub" },
  utilities: { id: "utilities-hub" },
  "salary-details": { id: "security", mode: "payroll" },
  "track-expenses": { id: "budget", tab: "overview" },
  reports: { id: "budget", tab: "reports" },
};

/** Every category that has a working flow. Vendor payments stay in the existing portal. */
const CATEGORY_IDS = [
  "software", "rent", "electricity", "internet", "water", "housekeeping",
  "catering", "maintenance", "security", "cloud", "budget", "bills-hub", "utilities-hub",
];

/** The new UI uses short role ids; the unchanged vendor portal speaks the backend role names. */
function backendRole(role: AuthUser["role"]): string {
  if (role === "superadmin") return "super_admin";
  if (role === "admin") return "org_admin";
  return role;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("login");
  const [email, setEmail] = useState("");
  const [verificationEmail, setVerificationEmail] = useState("");
  const [mfaToken, setMfaToken] = useState("");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [companyDataError, setCompanyDataError] = useState<string | null>(null);
  const [dataRefreshError, setDataRefreshError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [company, setCompany] = useState<CompanyProfile>(loadProfile);
  const [categoryId, setCategoryId] = useState("");
  const [budgetTab, setBudgetTab] = useState<BudgetTab>("overview");
  const [salaryMode, setSalaryMode] = useState<SalaryMode>("menu");
  const [showScanModal, setShowScanModal] = useState(false);
  const [scanPaymentRequest, setScanPaymentRequest] = useState<PaymentRequest | null>(null);
  const [categoryReturnScreen, setCategoryReturnScreen] = useState<CategoryReturnScreen>("home");
  const [historyReturnScreen, setHistoryReturnScreen] = useState<CategoryReturnScreen>("home");
  const [vendorPortalReturn, setVendorPortalReturn] = useState<Screen>("home");
  const [enabledServiceKeys, setEnabledServiceKeys] = useState<Set<string> | null>(null);

  const loadEnabledServices = useCallback(() => {
    void fetchOrgServices()
      .then((res) => {
        if (Array.isArray(res.services)) {
          setEnabledServiceKeys(
            new Set(res.services.filter((s) => Boolean(s.enabled)).map((s) => s.service_key))
          );
        }
      })
      .catch(() => {
        // Keep current state if services cannot be fetched
      });
  }, []);

  const enabledCategories = useMemo(
    () => CATEGORIES.filter((cat) => isCategoryEnabled(cat, enabledServiceKeys)),
    [enabledServiceKeys]
  );

  const hydrateCompany = useCallback((importLegacy: boolean) => {
    void syncCompanyData(importLegacy)
      .then((profile) => {
        setCompany(profile);
        setCompanyDataError(null);
      })
      .catch((error: Error) => setCompanyDataError(error.message));
  }, []);

  const enterAuthenticatedApp = useCallback((authenticatedUser: AuthUser) => {
    // Authentication succeeds independently of company-data hydration. A bad
    // legacy import or a failing snapshot must never strand a valid session.
    setUser(authenticatedUser);
    setEmail(authenticatedUser.email);
    setCompanyDataError(null);
    setSessionError(null);
    if (authenticatedUser.role === "vendor") {
      setScreen("vendor-portal");
      return;
    }
    if (authenticatedUser.role === "superadmin" || authenticatedUser.isPlatformAdmin) {
      setScreen("admin-dashboard");
      return;
    }
    if (authenticatedUser.role === "admin") {
      setScreen("org-admin-dashboard");
    } else if (authenticatedUser.role === "employee") {
      setScreen("employee-dashboard");
    } else {
      setScreen("home");
    }
    // Legacy browser-storage import is an org-admin/finance action only;
    // employees get a read-only company snapshot.
    const canImportLegacy = authenticatedUser.role === "admin" || authenticatedUser.role === "finance";
    hydrateCompany(canImportLegacy);
  }, [hydrateCompany]);

  useEffect(() => {
    if (!getAccessToken()) {
      setAuthLoading(false);
      return;
    }
    let active = true;
    void currentUser()
      .then(({ user: sessionUser }) => {
        if (active) enterAuthenticatedApp(sessionUser);
      })
      .catch((error: Error & { status?: number }) => {
        if (active && error.status !== 401) setCompanyDataError(error.message);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [enterAuthenticatedApp]);

  const signIn = async (address: string, password: string, captchaId: string, captchaAnswer: string) => {
    const result = await signInWithPassword(address, password, captchaId, captchaAnswer);
    setVerificationEmail(address);
    setMfaToken(result.mfaToken);
    setScreen("verify-email");
  };

  const completeVerification = async (code: string) => {
    if (!mfaToken) throw new Error("Start sign-in again to receive a verification code.");
    const authenticatedUser = await confirmMfa(mfaToken, code);
    setMfaToken("");
    await enterAuthenticatedApp(authenticatedUser);
  };

  const startPasswordReset = (address: string) => {
    setVerificationEmail(address);
    setScreen("password-reset");
  };

  const signOut = async () => {
    setSessionError(null);
    try {
      await logout();
    } catch (error) {
      setSessionError((error as Error).message);
    } finally {
      clearCompanyData();
      setCompany(DEFAULT_PROFILE);
      setUser(null);
      setEmail("");
      setMfaToken("");
      setScreen("login");
      setDataRefreshError(null);
      setCompanyDataError(null);
      setShowScanModal(false);
      setScanPaymentRequest(null);
    }
  };

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setEmail("");
      setMfaToken("");
      setScreen("login");
      setCompanyDataError("Your session has expired. Please sign in again.");
    };
    window.addEventListener("erupeer:unauthorized", onUnauthorized);
    return () => window.removeEventListener("erupeer:unauthorized", onUnauthorized);
  }, []);

  /** Category id (see data/categories.tsx) -> screen. Add new features here. */
  const openCategory = (rawId: string, returnScreen: CategoryReturnScreen = "home") => {
    setCategoryReturnScreen(returnScreen);
    if (rawId === "view-history") {
      setHistoryReturnScreen(returnScreen);
      return setScreen("history");
    }
    const target = QUICK_ACTIONS[rawId] ?? { id: rawId };
    if (CATEGORY_IDS.includes(target.id)) {
      setCategoryId(target.id);
      setBudgetTab(target.tab ?? "overview");
      setSalaryMode(target.mode ?? "menu");
      setScreen("category");
    }
  };
  /** Bottom navigation (shared by Home and All services). */
  const navigate = (id: NavId) => {
    if (id === "home") setScreen("home");
    else if (id === "history") {
      setHistoryReturnScreen(screen === "categories" ? "categories" : "home");
      setScreen("history");
    } else if (id === "approval") setScreen("approval");
    else if (id === "profile") setScreen("profile");
  };
  /** Sidebar (laptops) - same destinations plus Settings, Support and Contact us. */
  const sideNavigate = (id: SideId) => {
    if (id === "settings" || id === "support" || id === "contact" || id === "audit") setScreen(id);
    else navigate(id);
  };
  const openVendorPortal = (from: Screen) => {
    setVendorPortalReturn(from);
    setScreen("vendor-portal");
  };
  // deep screens (e.g. the payment screen's gateway-settings link) jump to a page through this event
  useEffect(() => {
    const h = (e: Event) => setScreen((e as CustomEvent<TopPage>).detail);
    window.addEventListener("eruppee:nav", h);
    return () => window.removeEventListener("eruppee:nav", h);
  }, []);
  useEffect(() => {
    if (!user || user.role === "superadmin" || user.role === "vendor" || user.isPlatformAdmin) {
      setEnabledServiceKeys(null);
      return;
    }
    loadEnabledServices();
    const handleServicesUpdated = (e: Event) => {
      const items = (e as CustomEvent<OrgServiceItem[]>).detail;
      if (Array.isArray(items)) {
        setEnabledServiceKeys(
          new Set(items.filter((s) => Boolean(s.enabled)).map((s) => s.service_key))
        );
      } else {
        loadEnabledServices();
      }
    };
    window.addEventListener("eruppee:services-updated", handleServicesUpdated);
    const refresh = () => {
      void refreshCompanyData()
        .then((profile) => {
          setCompany(profile);
          setDataRefreshError(null);
        })
        .catch((error: Error) => setDataRefreshError(error.message));
      loadEnabledServices();
    };
    const timer = window.setInterval(refresh, 15000);
    return () => {
      window.removeEventListener("eruppee:services-updated", handleServicesUpdated);
      window.clearInterval(timer);
    };
  }, [user?.id, user?.role, user?.isPlatformAdmin, loadEnabledServices]);

  useEffect(() => {
    if ((screen === "home" || screen === "categories") && user && user.role !== "superadmin" && user.role !== "vendor") {
      loadEnabledServices();
    }
  }, [screen, user, loadEnabledServices]);
  const backHome = () => setScreen("home");
  const exitCategory = () => setScreen(categoryReturnScreen);
  const userName = nameFromEmail(email);
  const initials = userName.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "U";
  const authed = !!user && screen !== "login" && screen !== "admin-dashboard";
  const sideActive: SideId =
    screen === "history" || screen === "approval" || screen === "profile" || screen === "audit" || screen === "settings" || screen === "support" || screen === "contact"
      ? screen
      : "home";

  // Super admin signs in through the same login form; there is no separate password gate.
  if (screen === "admin-dashboard" && user) {
    return <AdminDashboard onLogout={() => void signOut()} />;
  }

  if (screen === "org-admin-dashboard" && user) {
    return (
      <OrgAdminDashboard
        userName={userName}
        onSignOut={() => void signOut()}
        onNavigateTo={(target) => {
          if (target === "home") setScreen("home");
          else if (target === "approval") setScreen("approval");
          else if (target === "history") setScreen("history");
          else if (target === "settings") setScreen("settings");
          else if (target === "vendor-portal") openVendorPortal("org-admin-dashboard");
        }}
      />
    );
  }

  if (screen === "employee-dashboard" && user) {
    return <EmployeeDashboard userName={userName} onSignOut={() => void signOut()} />;
  }

  // The vendor portal is the existing, unchanged implementation, mounted in a scoped wrapper.
  if (screen === "vendor-portal" && user) {
    return (
      <div className="vendor-scope">
        <button type="button" className="btn btn--outline vendor-portal-back" onClick={() => setScreen(vendorPortalReturn)}>
          ← Back
        </button>
        <RoleShell
          user={{
            full_name: user.fullName ?? userName,
            email: user.email,
            role: backendRole(user.role),
            organization_name: user.organizationName,
          }}
          token={getAccessToken()}
          onLogout={() => void signOut()}
        />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div className="device">
        <div className={authed ? "shell" : "shell shell--bare"}>
          {authed && (
            <Sidebar
              active={sideActive}
              onNavigate={sideNavigate}
              isOrgAdmin={user?.role === "admin"}
              showAudit={user?.role === "admin" || user?.role === "finance"}
              onGoToOrgAdmin={() => setScreen("org-admin-dashboard")}
            />
          )}
          <div className="shell__main">
            {authed && dataRefreshError && (
              <p className="callout callout--warn" role="alert">Could not refresh shared company data: {dataRefreshError}</p>
            )}
            {authed && sessionError && <p className="callout callout--warn" role="alert">{sessionError}</p>}
            {authed && companyDataError && (
              <p className="callout callout--warn" role="alert">
                Company data could not be loaded: {companyDataError}{" "}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setCompanyDataError(null);
                    void refreshCompanyData()
                      .then((profile) => setCompany(profile))
                      .catch((error: Error) => setCompanyDataError(error.message));
                  }}
                >
                  Retry
                </button>
              </p>
            )}
            {authLoading && (
              <div className="screen" role="status">Checking your sign-in…</div>
            )}
            {!authLoading && screen === "login" && (
              <>
                {companyDataError && <p className="callout callout--warn" role="alert">Company data could not be loaded: {companyDataError}</p>}
                <Login onLogin={signIn} onForgotPassword={startPasswordReset} />
              </>
            )}
            {!authLoading && screen === "verify-email" && (
              <VerifyEmail
                email={verificationEmail}
                onBack={() => setScreen("login")}
                onVerified={completeVerification}
                onResend={async () => {
                  if (!mfaToken) throw new Error("Start sign-in again to request a code.");
                  await resendMfa(mfaToken);
                }}
              />
            )}
            {!authLoading && screen === "password-reset" && (
              <PasswordReset
                email={verificationEmail}
                onBack={() => setScreen("login")}
                onRequest={requestPasswordReset}
                onReset={confirmPasswordReset}
              />
            )}
            {user && screen === "home" && (
              <Home
                company={company.companyName}
                userName={userName}
                initials={initials}
                categories={enabledCategories}
                onSeeAllCategories={() => setScreen("categories")}
                onSelectCategory={(id) => openCategory(id, "home")}
                onOpenProfile={() => setScreen("profile")}
                onSignOut={() => void signOut()}
                onNavigate={navigate}
                onScan={() => setShowScanModal(true)}
                onGoToOrgAdmin={user.role === "admin" ? () => setScreen("org-admin-dashboard") : undefined}
              />
            )}
            {user && screen === "categories" && (
              <Categories
                categories={enabledCategories}
                onBack={() => setScreen("home")}
                onSelect={(c) => openCategory(c.id, "categories")}
                onOpenProfile={() => setScreen("profile")}
                onNavigate={navigate}
                onScan={() => setShowScanModal(true)}
                initials={initials}
              />
            )}
            {user && screen === "category" && (
              <>
                {(categoryId === "bills-hub" || categoryId === "utilities-hub") && (
                  <BillsHub
                    mode={categoryId === "utilities-hub" ? "utilities" : "all"}
                    enabledServiceKeys={enabledServiceKeys}
                    onSelect={(svcId) => {
                      setCategoryId(svcId);
                    }}
                    onExit={exitCategory}
                  />
                )}
                {categoryId === "software" && <SubscriptionsFlow onExit={exitCategory} />}
                {categoryId === "cloud" && (
                  <SubscriptionsFlow
                    serviceId="cloud"
                    title="Cloud / Azure"
                    providers={CLOUD_PROVIDERS}
                    searchPlaceholder="Search cloud provider"
                    allLabel="All cloud providers"
                    onExit={exitCategory}
                  />
                )}
                {categoryId === "rent" && <RentFlow onExit={exitCategory} />}
                {(categoryId === "electricity" || categoryId === "internet" || categoryId === "water") && (
                  <BillPayFlow key={categoryId} serviceId={categoryId} onExit={exitCategory} />
                )}
                {(categoryId === "housekeeping" || categoryId === "catering" || categoryId === "maintenance") && (
                  <ServicePortalNotice label="Vendor services" onOpen={() => openVendorPortal("category")} onExit={exitCategory} />
                )}
                {categoryId === "security" && <SecurityFlow initialMode={salaryMode} onExit={exitCategory} />}
                {categoryId === "budget" && <BudgetScreen key={budgetTab} initialTab={budgetTab} onExit={exitCategory} />}
              </>
            )}
            {user && screen === "history" && <History onBack={() => setScreen(historyReturnScreen)} onNavigate={navigate} />}
            {user && screen === "approval" && <Approvals onBack={backHome} onNavigate={navigate} />}
            {user && screen === "audit" && <Audit onBack={() => setScreen("approval")} onNavigate={navigate} />}
            {user && screen === "settings" && <Settings onBack={backHome} onOpenProfile={() => setScreen("profile")} />}
            {user && screen === "support" && <Support onBack={backHome} />}
            {user && screen === "contact" && <Contact onBack={backHome} defaultName={userName === "there" ? "" : userName} defaultEmail={email} />}
            {user && screen === "profile" && (
              <Profile
                profile={company}
                canEdit={user.role === "admin" || user.role === "finance"}
                onBack={() => setScreen("home")}
                onSave={async (p) => {
                  await saveProfile(p);
                  setCompany(p);
                }}
              />
            )}
            {showScanModal && (
              <QrScanModal
                onClose={() => setShowScanModal(false)}
                onPay={(req) => {
                  setShowScanModal(false);
                  setScanPaymentRequest(req);
                }}
              />
            )}
            {scanPaymentRequest && (
              <PayScreen
                request={scanPaymentRequest}
                onBack={() => setScanPaymentRequest(null)}
                onDone={() => setScanPaymentRequest(null)}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ServicePortalNotice({ label, onOpen, onExit }: { label: string; onOpen: () => void; onExit: () => void }) {
  return (
    <div className="screen screen--subs">
      <main className="cat-body subs-body">
        <h1 className="subs-h">{label}</h1>
        <p className="verify__sub">Vendor payments and escrow are managed in the existing vendor portal.</p>
        <button type="button" className="btn btn--primary" onClick={onOpen}>Open vendor portal</button>
        <button type="button" className="btn btn--outline" onClick={onExit}>Back</button>
      </main>
    </div>
  );
}

/** "priya.nair@acme.com" -> "Priya Nair". Falls back to "there" before login. */
function nameFromEmail(email: string): string {
  const local = email.split("@")[0]?.replace(/[0-9]+/g, "").trim();
  if (!local) return "there";
  return local.split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}
