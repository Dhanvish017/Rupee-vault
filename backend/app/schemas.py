from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class LoginInput(BaseModel):
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=1, max_length=256)


class TokenOutput(BaseModel):
    access_token: str
    token_type: str = "bearer"


class LoginOutput(BaseModel):
    access_token: str | None = None
    token_type: str = "bearer"
    mfa_required: bool = False
    mfa_setup_required: bool = False
    mfa_token: str | None = None
    email_hint: str | None = None
    delivery_mode: str | None = None
    manual_key: str | None = None
    qr_svg: str | None = None
    # Populated only when ERUPEE_TESTING is enabled, for automated tests.
    demo_code: str | None = None


class MfaInput(BaseModel):
    mfa_token: str = Field(min_length=20, max_length=4000)
    code: str = Field(pattern=r"^\d{6}$")


class MfaResendInput(BaseModel):
    mfa_token: str = Field(min_length=20, max_length=4000)


class MfaResendOutput(BaseModel):
    ok: bool = True
    email_hint: str | None = None
    delivery_mode: str | None = None


class PasswordResetRequestInput(BaseModel):
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class PasswordResetConfirmInput(BaseModel):
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    code: str = Field(pattern=r"^\d{6}$")
    password: str = Field(min_length=12, max_length=128)


class GenericMessageOutput(BaseModel):
    ok: bool = True
    message: str


class UserOutput(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    organization_id: int | None
    organization_name: str | None = None
    credentials_immutable: bool = False

    model_config = ConfigDict(from_attributes=True)


class DeviceLocationInput(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_m: float = Field(gt=0, le=5000)
    captured_at: datetime
    source: str = Field(default="device", pattern=r"^device$")


class PaymentInput(BaseModel):
    token_uid: str = Field(min_length=10, max_length=36)
    merchant_code: str = Field(min_length=1, max_length=240)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    description: str = Field(default="", max_length=240)
    idempotency_key: str = Field(min_length=8, max_length=128, pattern=r"^[A-Za-z0-9._:-]+$")
    device_location: DeviceLocationInput | None = None


class PaymentEvaluateInput(BaseModel):
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    merchant_code: str = Field(min_length=1, max_length=240)
    token_uid: str | None = Field(default=None, min_length=10, max_length=36)
    device_location: DeviceLocationInput | None = None
    employee_id: int | None = Field(default=None, gt=0)


class MerchantScanInput(BaseModel):
    code: str = Field(min_length=1, max_length=240)


class MerchantAllowInput(BaseModel):
    merchant_code: str = Field(min_length=1, max_length=80)


class InvoiceInput(BaseModel):
    token_uid: str = Field(min_length=10, max_length=36)
    invoice_number: str = Field(min_length=1, max_length=100)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    milestone: str = Field(min_length=1, max_length=240)
    evidence: str = Field(min_length=1, max_length=4000)


class OrganizationInput(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    cin_number: str = Field(min_length=5, max_length=32)
    gst_number: str = Field(min_length=5, max_length=20)


class OrganizationSettingsInput(BaseModel):
    plan: str = Field(min_length=1, max_length=40)
    status: str = Field(pattern=r"^(active|suspended)$")


class EmployeeInput(BaseModel):
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    full_name: str = Field(min_length=2, max_length=160)
    password: str = Field(min_length=12, max_length=128)


class PasswordChangeInput(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=12, max_length=128)


class AccountAccessInput(BaseModel):
    is_active: bool


class UserPasswordResetInput(BaseModel):
    password: str = Field(min_length=12, max_length=128)


class PolicyStatusInput(BaseModel):
    status: str = Field(pattern=r"^(active|inactive)$")


class OrganizationAdminInput(EmployeeInput):
    pass


class PlatformSettingsInput(BaseModel):
    treasury_label: str = Field(default="Local simulated treasury", max_length=100)
    treasury_balance: Decimal = Field(gt=0, max_digits=14, decimal_places=2)


class ExceptionInput(BaseModel):
    transaction_id: int = Field(gt=0)
    justification: str = Field(min_length=8, max_length=1000)


# class ExceptionDecision(BaseModel):
#     approved: bool
#     reason: str = Field(min_length=3, max_length=1000)

class ExceptionDecision(BaseModel):
    approved: bool
    reason: str = Field(min_length=5, max_length=500)

class MerchantInput(BaseModel):
    merchant_code: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=2, max_length=160)
    category: str = Field(default="lodges", pattern=r"^(hotels|lodges|airlines|cabs|other)$")
    # Reference MCC only — optional; never treated as payment-channel verified on create.
    mcc: str | None = Field(default=None, max_length=4)
    city: str | None = Field(default=None, max_length=120)
    pin_code: str | None = Field(default=None, max_length=6)
    address: str | None = Field(default=None, max_length=320)
    payment_provider: str | None = Field(default=None, max_length=120)
    upi_vpa: str | None = Field(default=None, max_length=120)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    idempotency_key: str | None = Field(default=None, min_length=8, max_length=128)
    password: str | None = Field(default=None, min_length=12, max_length=128)
    # Real provider MID — only accept if explicitly supplied; seed never invents one.
    provider_merchant_id: str | None = Field(default=None, max_length=120)


class MerchantUpdateInput(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    category: str | None = Field(default=None, pattern=r"^(hotels|lodges|airlines|cabs|other)$")
    mcc: str | None = Field(default=None, max_length=4)
    city: str | None = Field(default=None, max_length=120)
    pin_code: str | None = Field(default=None, max_length=6)
    address: str | None = Field(default=None, max_length=320)
    payment_provider: str | None = Field(default=None, max_length=120)
    upi_vpa: str | None = Field(default=None, max_length=120)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class MerchantPasswordInput(BaseModel):
    password: str = Field(min_length=12, max_length=128)


class MccCategoryInput(BaseModel):
    code: str = Field(pattern=r"^\d{4}$")
    label: str = Field(min_length=2, max_length=120)


class PolicyEventCompleteInput(BaseModel):
    event_type: str = Field(min_length=2, max_length=40)
    source: str = Field(min_length=2, max_length=80)
    evidence_ref: str = Field(min_length=2, max_length=240)


class MerchantStatusInput(BaseModel):
    action: str = Field(pattern=r"^(verify|approve|decline|suspend|activate|deactivate)$")
    provider_merchant_id: str | None = Field(default=None, max_length=120)
    payment_provider: str | None = Field(default=None, max_length=120)


class PolicyMerchantsInput(BaseModel):
    merchant_ids: list[str] = Field(min_length=1, max_length=100)


class PolicyGeofenceInput(BaseModel):
    required: bool = False
    radius_m: float = Field(gt=0, le=50_000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class PolicyWeeklyWindowInput(BaseModel):
    timezone: str = Field(default="Asia/Kolkata", min_length=3, max_length=64)
    days: list[str] = Field(default_factory=list, max_length=7)
    start: str = Field(default="00:00", pattern=r"^\d{2}:\d{2}$")
    end: str = Field(default="23:59", pattern=r"^\d{2}:\d{2}$")

class PolicyApprovalDecision(BaseModel):
    approved: bool
    reason: str | None = Field(default=None, max_length=500)

class PolicyInput(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    beneficiary_id: int | None = Field(default=None, gt=0)
    beneficiary_ids: list[int] = Field(default_factory=list, max_length=50)
    merchant_ids: list[str] = Field(default_factory=list, max_length=100)
    blocked_merchant_ids: list[str] = Field(default_factory=list, max_length=100)
    allowed_mcc: list[str] = Field(default_factory=list, max_length=100)
    budget: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    max_transaction: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    total_per_employee_cap: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    valid_from: datetime
    valid_until: datetime
    milestone_required: bool = False
    events_required: bool = False
    required_events: list[str] = Field(default_factory=list, max_length=10)
    auto_return_on_expiry: bool = True
    timezone: str = Field(default="Asia/Kolkata", min_length=3, max_length=64)
    weekly_window: PolicyWeeklyWindowInput | None = None
    geofence: PolicyGeofenceInput | None = None


class AllocationInput(BaseModel):
    owner_id: int = Field(gt=0)
    policy_id: int = Field(gt=0)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    valid_until: datetime


class TokenTransferInput(BaseModel):
    new_owner_id: int = Field(gt=0)


class InsurancePolicyInput(BaseModel):
    employee_id: int = Field(gt=0)
    insurance_type: str = Field(pattern=r"^(health|accident|life|travel)$")
    insurer: str = Field(min_length=2, max_length=160)
    policy_name: str = Field(min_length=2, max_length=160)
    policy_number: str = Field(min_length=4, max_length=80)
    coverage_amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    premium: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    start_date: datetime
    expiry_date: datetime
    status: str = Field(default="active", pattern=r"^(active|pending)$")
    nominee_name: str | None = Field(default=None, max_length=160)
    nominee_relation: str | None = Field(default=None, max_length=80)
    nominee_contact: str | None = Field(default=None, max_length=160)
    insurer_contact: str = Field(min_length=3, max_length=240)
    claims_url: str = Field(min_length=8, max_length=500)
    claims_instructions: str = Field(min_length=8, max_length=4000)
    renewal_reminder_days: int = Field(default=30, ge=1, le=180)


class InsurancePolicyUpdate(BaseModel):
    insurer: str | None = Field(default=None, min_length=2, max_length=160)
    policy_name: str | None = Field(default=None, min_length=2, max_length=160)
    policy_number: str | None = Field(default=None, min_length=4, max_length=80)
    coverage_amount: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    premium: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    start_date: datetime | None = None
    expiry_date: datetime | None = None
    status: str | None = Field(default=None, pattern=r"^(active|pending)$")
    nominee_name: str | None = Field(default=None, max_length=160)
    nominee_relation: str | None = Field(default=None, max_length=80)
    nominee_contact: str | None = Field(default=None, max_length=160)
    insurer_contact: str | None = Field(default=None, min_length=3, max_length=240)
    claims_url: str | None = Field(default=None, min_length=8, max_length=500)
    claims_instructions: str | None = Field(default=None, min_length=8, max_length=4000)
    renewal_reminder_days: int | None = Field(default=None, ge=1, le=180)
    insurance_type: str | None = Field(default=None, pattern=r"^(health|accident|life|travel)$")


class ClaimSupportInput(BaseModel):
    policy_id: int = Field(gt=0)
    claim_type: str = Field(min_length=2, max_length=80)
    incident_date: datetime
    description: str = Field(min_length=8, max_length=4000)


class ClaimSupportDecision(BaseModel):
    status: str = Field(pattern=r"^(submitted|under_review|resolved|rejected)$")
    admin_notes: str | None = Field(default=None, max_length=2000)


BILLING_CYCLE_PATTERN = r"^(monthly|quarterly|yearly|one_time)$"


class FinanceServiceUpdate(BaseModel):
    """Organization Admin toggles `enabled`; Finance configures the rest."""

    enabled: bool | None = None
    autopay_enabled: bool | None = None
    reminder_enabled: bool | None = None
    amount: Decimal | None = Field(default=None, ge=0, max_digits=18, decimal_places=2)
    billing_cycle: str | None = Field(default=None, pattern=BILLING_CYCLE_PATTERN)
    next_due_date: datetime | None = None
    provider_name: str | None = Field(default=None, max_length=150)
    account_reference: str | None = Field(default=None, max_length=255)


class FinanceServicePayInput(BaseModel):
    amount: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=2)
    payment_source: str = Field(default="company_wallet", max_length=50)


class FinanceBillFetchInput(BaseModel):
    provider_name: str | None = Field(default=None, max_length=150)
    account_reference: str | None = Field(default=None, max_length=255)


class CorporateBudgetInput(BaseModel):
    annual_budget: Decimal = Field(ge=0, max_digits=18, decimal_places=2)
    monthly_budget: Decimal = Field(ge=0, max_digits=18, decimal_places=2)


class SoftwareSubscriptionInput(BaseModel):
    provider_name: str = Field(min_length=1, max_length=150)
    plan_name: str | None = Field(default=None, max_length=150)
    seats: int = Field(default=1, ge=1, le=100000)
    amount: Decimal = Field(gt=0, max_digits=18, decimal_places=2)
    billing_cycle: str = Field(default="monthly", pattern=BILLING_CYCLE_PATTERN)
    next_due_date: datetime | None = None
    autopay_enabled: bool = False
    reminder_enabled: bool = True
    account_reference: str | None = Field(default=None, max_length=255)


class SoftwareSubscriptionUpdate(BaseModel):
    provider_name: str | None = Field(default=None, min_length=1, max_length=150)
    plan_name: str | None = Field(default=None, max_length=150)
    seats: int | None = Field(default=None, ge=1, le=100000)
    amount: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=2)
    billing_cycle: str | None = Field(default=None, pattern=BILLING_CYCLE_PATTERN)
    next_due_date: datetime | None = None
    autopay_enabled: bool | None = None
    reminder_enabled: bool | None = None
    account_reference: str | None = Field(default=None, max_length=255)
    status: str | None = Field(default=None, pattern=r"^(active|paused)$")


class SuperAdminMetricsOutput(BaseModel):
    totalOrganizations: int = 0
    activeOrganizations: int = 0
    pendingApprovals: int = 0
    suspendedOrganizations: int = 0
    activeSubscriptions: int = 0
    expiredSubscriptions: int = 0
    totalRegisteredUsers: int = 0
    pendingUserApprovals: int = 0
    totalTransactions: int = 0
    platformActivityScore: int = 100


class SuperAdminChartsOutput(BaseModel):
    onboardingTrends: list[dict] = Field(default_factory=list)
    activeVsSuspended: dict = Field(default_factory=dict)
    planDistribution: list[dict] = Field(default_factory=list)
    expiryTrends: list[dict] = Field(default_factory=list)
    organizationActivity: list[dict] = Field(default_factory=list)
    transactionTrends: list[dict] = Field(default_factory=list)


class SuperAdminActivityOutput(BaseModel):
    id: str
    action: str
    title: str
    description: str
    time: str
    companyName: str
    icon: str = "⚡"
    color: str = "#5b6cf0"


class SuperAdminDashboardStatsOutput(BaseModel):
    metrics: SuperAdminMetricsOutput
    charts: SuperAdminChartsOutput
    recentActivities: list[SuperAdminActivityOutput] = Field(default_factory=list)
    pendingOnboarding: list[dict] = Field(default_factory=list)
    subscriptionsNearingExpiry: list[dict] = Field(default_factory=list)


class PlatformCompanyOutput(BaseModel):
    id: str
    name: str
    createdAt: str
    userCount: int = 0
    totalPaymentsPaise: int = 0
    status: str = "active"


class PlatformActivityOutput(BaseModel):
    id: str
    title: str
    description: str
    time: str
    icon: str = "⚡"
    color: str = "#5b6cf0"


class PlatformSpendingCategoryOutput(BaseModel):
    name: str
    percentage: int = 0
    color: str = "#5b6cf0"


class PlatformMonthlyDataOutput(BaseModel):
    month: str
    funds: int = 0
    expenses: int = 0


class PlatformStatsOutput(BaseModel):
    totalCompanies: int = 0
    activeCompanies: int = 0
    suspendedCompanies: int = 0
    inactiveCompanies: int = 0
    totalUsers: int = 0
    totalTransactions: int = 0
    totalFundsPaise: int = 0
    totalExpensesPaise: int = 0
    successRate: int = 100
    failedRate: int = 0
    companies: list[PlatformCompanyOutput] = Field(default_factory=list)
    recentActivities: list[PlatformActivityOutput] = Field(default_factory=list)
    spendingCategories: list[PlatformSpendingCategoryOutput] = Field(default_factory=list)
    monthlyData: list[PlatformMonthlyDataOutput] = Field(default_factory=list)
