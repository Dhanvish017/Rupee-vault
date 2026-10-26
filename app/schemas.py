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
    manual_key: str | None = None
    qr_svg: str | None = None


class MfaInput(BaseModel):
    mfa_token: str = Field(min_length=20, max_length=4000)
    code: str = Field(pattern=r"^\d{6}$")


class UserOutput(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    organization_id: int | None
    organization_name: str | None = None

    model_config = ConfigDict(from_attributes=True)


class PaymentInput(BaseModel):
    token_uid: str = Field(min_length=10, max_length=36)
    merchant_code: str = Field(min_length=1, max_length=80)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    description: str = Field(default="", max_length=240)


class InvoiceInput(BaseModel):
    token_uid: str = Field(min_length=10, max_length=36)
    invoice_number: str = Field(min_length=1, max_length=100)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    milestone: str = Field(min_length=1, max_length=240)
    evidence: str = Field(min_length=1, max_length=4000)


class OrganizationInput(BaseModel):
    name: str = Field(min_length=2, max_length=160)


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


class ExceptionDecision(BaseModel):
    approved: bool
    reason: str = Field(min_length=3, max_length=1000)


class MerchantInput(BaseModel):
    merchant_code: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=2, max_length=160)
    mcc: str = Field(pattern=r"^\d{4}$")


class PolicyInput(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    beneficiary_id: int = Field(gt=0)
    merchant_ids: list[str] = Field(default_factory=list, max_length=100)
    allowed_mcc: list[str] = Field(default_factory=list, max_length=100)
    budget: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    max_transaction: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    valid_from: datetime
    valid_until: datetime
    milestone_required: bool = False


class AllocationInput(BaseModel):
    owner_id: int = Field(gt=0)
    policy_id: int = Field(gt=0)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    valid_until: datetime


class TokenTransferInput(BaseModel):
    new_owner_id: int = Field(gt=0)
