"""Organization finance services (company payments / recharge centre).

The Organization Admin enables a service, Finance configures and pays it, and
every payment is written to the immutable E-Rupee ledger. AutoPay is simulated
by a lazy scheduler that runs when a Finance workspace is loaded (and can be
triggered manually through the API).

Provider calls (electricity / internet / water bills) are simulated. Replace
``fetch_bill`` with an authorized BBPS/provider integration later without
changing the frontend contract.
"""

from calendar import monthrange
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import hashlib

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ledger import append_transaction
from app.models import (
    AuditEvent,
    CorporateBudget,
    FinanceService,
    FinanceServicePayment,
    FinanceSoftwareSubscription,
    PlatformSetting,
    User,
)

DEFAULT_FINANCE_SERVICES: list[tuple[str, str, str]] = [
    (
        "software_subscriptions",
        "Software Subscriptions",
        "Manage Cursor, Claude and other company software subscriptions.",
    ),
    ("office_rent", "Office Rent", "Manage recurring office rent payments."),
    ("electricity", "Electricity", "Manage office electricity bills."),
    ("internet_wifi", "Internet / Wi-Fi", "Manage office internet and Wi-Fi bills."),
    ("drinking_water", "Drinking Water", "Manage drinking water supplier payments."),
    ("housekeeping", "Housekeeping", "Manage housekeeping service payments."),
    ("catering", "Catering", "Manage approved company catering payments."),
    ("office_maintenance", "Office Maintenance", "Manage office maintenance expenses."),
    ("security_salary", "Security / Salary", "Manage security personnel and salary-related payments."),
    ("cloud_azure", "Cloud / Azure", "Manage Azure and other cloud subscriptions."),
    ("corporate_budget", "Corporate Budget", "Manage the organization's corporate payment budget."),
]

BILL_SERVICES = {"electricity", "internet_wifi", "drinking_water"}
BILL_PROVIDERS = {
    "electricity": "BESCOM (simulated)",
    "internet_wifi": "Office Fibre (simulated)",
    "drinking_water": "Aqua Supplier (simulated)",
}
BILL_BASE_AMOUNTS = {
    "electricity": Decimal("7400"),
    "internet_wifi": Decimal("3199"),
    "drinking_water": Decimal("1850"),
}
PAYABLE_CYCLES = {"monthly", "quarterly", "yearly", "one_time"}


def _money(value: Decimal | str | None) -> str:
    return format(Decimal(str(value or "0")), ".2f")


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def _aware(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _add_months(value: datetime, months: int) -> datetime:
    index = value.month - 1 + months
    year = value.year + index // 12
    month = index % 12 + 1
    day = min(value.day, monthrange(year, month)[1])
    return value.replace(year=year, month=month, day=day)


def advance_due_date(due: datetime, cycle: str | None, now: datetime) -> datetime | None:
    """Return the next due date after ``now`` for the given billing cycle."""
    if (cycle or "monthly") == "one_time":
        return None
    step = {"monthly": 1, "quarterly": 3, "yearly": 12}.get(cycle or "monthly", 1)
    next_due = _add_months(_aware(due), step)
    guard = 0
    while next_due <= now and guard < 240:
        next_due = _add_months(next_due, step)
        guard += 1
    return next_due


def ensure_corporate_budget(db: Session, org_id: int) -> CorporateBudget:
    budget = db.scalar(select(CorporateBudget).where(CorporateBudget.organization_id == org_id))
    if budget is not None:
        return budget
    now = datetime.now(timezone.utc)
    budget = CorporateBudget(
        organization_id=org_id,
        annual_budget=Decimal("0"),
        monthly_budget=Decimal("0"),
        spent_this_month=Decimal("0"),
        spent_this_year=Decimal("0"),
        period_month=now.month,
        period_year=now.year,
    )
    db.add(budget)
    db.flush()
    return budget


def ensure_finance_services(db: Session, org_id: int) -> None:
    """Create the default service catalogue for an organization (idempotent)."""
    existing = {
        row.service_key
        for row in db.scalars(
            select(FinanceService).where(FinanceService.organization_id == org_id)
        ).all()
    }
    for key, name, description in DEFAULT_FINANCE_SERVICES:
        if key in existing:
            continue
        db.add(
            FinanceService(
                organization_id=org_id,
                service_key=key,
                name=name,
                description=description,
                enabled=False,
                configured=False,
                autopay_enabled=False,
                reminder_enabled=True,
                meta={},
            )
        )
    ensure_corporate_budget(db, org_id)
    db.flush()


def resolve_service(db: Session, org_id: int, reference: str | int) -> FinanceService | None:
    if isinstance(reference, int) or str(reference).isdigit():
        service = db.get(FinanceService, int(reference))
        if service is not None and service.organization_id == org_id:
            return service
        return None
    return db.scalar(
        select(FinanceService).where(
            FinanceService.organization_id == org_id,
            FinanceService.service_key == str(reference),
        )
    )


def list_services(db: Session, org_id: int) -> list[FinanceService]:
    ensure_finance_services(db, org_id)
    return list(
        db.scalars(
            select(FinanceService)
            .where(FinanceService.organization_id == org_id)
            .order_by(FinanceService.id)
        ).all()
    )


def serialize_service(service: FinanceService) -> dict:
    return {
        "id": service.id,
        "key": service.service_key,
        "name": service.name,
        "description": service.description or "",
        "enabled": bool(service.enabled),
        "configured": bool(service.configured),
        "autopay_enabled": bool(service.autopay_enabled),
        "reminder_enabled": bool(service.reminder_enabled),
        "amount": _money(service.amount) if service.amount is not None else None,
        "billing_cycle": service.billing_cycle,
        "next_due_date": _iso(service.next_due_date),
        "provider_name": service.provider_name,
        "account_reference": service.account_reference,
        "metadata": service.meta or {},
        "is_bill_service": service.service_key in BILL_SERVICES,
        "payable": service.service_key != "corporate_budget",
        "created_at": _iso(service.created_at),
        "updated_at": _iso(service.updated_at),
    }


def serialize_subscription(subscription: FinanceSoftwareSubscription) -> dict:
    return {
        "id": subscription.id,
        "provider_name": subscription.provider_name,
        "plan_name": subscription.plan_name or "",
        "seats": subscription.seats,
        "amount": _money(subscription.amount),
        "billing_cycle": subscription.billing_cycle,
        "next_due_date": _iso(subscription.next_due_date),
        "autopay_enabled": bool(subscription.autopay_enabled),
        "reminder_enabled": bool(subscription.reminder_enabled),
        "account_reference": subscription.account_reference,
        "status": subscription.status,
    }


def serialize_payment(
    payment: FinanceServicePayment, service: FinanceService | None
) -> dict:
    return {
        "id": payment.id,
        "service_id": payment.service_id,
        "service_key": service.service_key if service else "",
        "service_name": service.name if service else "Company payment",
        "amount": _money(payment.amount),
        "status": payment.status,
        "payment_method": payment.payment_method,
        "autopay": bool(payment.autopay),
        "due_date": _iso(payment.due_date),
        "paid_at": _iso(payment.paid_at),
        "reference": payment.reference,
        "description": payment.description,
        "ledger_transaction_id": payment.ledger_transaction_id,
        "created_at": _iso(payment.created_at),
    }


def _roll_budget(budget: CorporateBudget) -> CorporateBudget:
    now = datetime.now(timezone.utc)
    if budget.period_year == 0 and budget.period_month == 0:
        budget.period_year, budget.period_month = now.year, now.month
        return budget
    if budget.period_year != now.year:
        budget.period_year = now.year
        budget.period_month = now.month
        budget.spent_this_year = Decimal("0")
        budget.spent_this_month = Decimal("0")
    elif budget.period_month != now.month:
        budget.period_month = now.month
        budget.spent_this_month = Decimal("0")
    return budget


def get_budget(db: Session, org_id: int) -> CorporateBudget:
    budget = ensure_corporate_budget(db, org_id)
    return _roll_budget(budget)


def serialize_budget(budget: CorporateBudget | None) -> dict:
    if budget is None:
        return {
            "annual_budget": "0.00",
            "monthly_budget": "0.00",
            "spent_this_month": "0.00",
            "spent_this_year": "0.00",
            "remaining_monthly": "0.00",
            "remaining_yearly": "0.00",
            "period_month": 0,
            "period_year": 0,
        }
    remaining_monthly = (budget.monthly_budget or Decimal("0")) - (budget.spent_this_month or Decimal("0"))
    remaining_yearly = (budget.annual_budget or Decimal("0")) - (budget.spent_this_year or Decimal("0"))
    return {
        "annual_budget": _money(budget.annual_budget),
        "monthly_budget": _money(budget.monthly_budget),
        "spent_this_month": _money(budget.spent_this_month),
        "spent_this_year": _money(budget.spent_this_year),
        "remaining_monthly": _money(max(remaining_monthly, Decimal("0"))),
        "remaining_yearly": _money(max(remaining_yearly, Decimal("0"))),
        "period_month": budget.period_month,
        "period_year": budget.period_year,
    }


def _audit(
    db: Session,
    user_id: int,
    org_id: int,
    action: str,
    object_type: str,
    object_id: str,
    details: dict,
) -> None:
    db.add(
        AuditEvent(
            organization_id=org_id,
            actor_id=user_id,
            action=action,
            object_type=object_type,
            object_id=object_id,
            details=details,
        )
    )


def _record_payment(
    db: Session,
    user_id: int,
    org_id: int,
    service: FinanceService,
    amount: Decimal,
    *,
    autopay: bool,
    due_date: datetime | None,
    description: str,
    payment_source: str = "company_wallet",
) -> FinanceServicePayment:
    value = Decimal(str(amount)).quantize(Decimal("0.01"))
    if value <= 0:
        raise ValueError("This payment has no payable amount configured.")

    budget = get_budget(db, org_id)
    if budget.monthly_budget and budget.monthly_budget > 0:
        if budget.spent_this_month + value > budget.monthly_budget:
            raise ValueError(
                "This payment would exceed the monthly corporate budget. "
                "Update the budget or pay a smaller amount."
            )
    if budget.annual_budget and budget.annual_budget > 0:
        if budget.spent_this_year + value > budget.annual_budget:
            raise ValueError(
                "This payment would exceed the annual corporate budget. "
                "Update the budget before paying."
            )

    # Company payments are made from the simulated treasury, the same balance
    # that funds employee/vendor allocations.
    treasury = db.scalar(
        select(PlatformSetting)
        .where(PlatformSetting.key == "treasury_balance")
        .with_for_update()
    )
    available = Decimal(str(treasury.value.get("value"))) if treasury else Decimal("0")
    if treasury is None or value > available:
        raise ValueError(
            "The company wallet does not have enough balance for this payment."
        )

    now = datetime.now(timezone.utc)
    treasury.value = {"value": format(available - value, ".2f")}
    treasury.updated_at = now
    payment = FinanceServicePayment(
        organization_id=org_id,
        service_id=service.id,
        amount=value,
        status="settled",
        payment_method=payment_source,
        autopay=autopay,
        due_date=due_date,
        paid_at=now,
        description=description,
        created_at=now,
    )
    db.add(payment)
    db.flush()
    payment.reference = f"FSP-{payment.id:06d}"

    tx = append_transaction(
        db,
        org_id,
        "company_payment",
        value,
        "treasury",
        f"service:{service.service_key}"[:120],
        "settled",
        user_id,
        reason=description,
    )
    payment.ledger_transaction_id = str(tx.id)

    budget.spent_this_month = (budget.spent_this_month or Decimal("0")) + value
    budget.spent_this_year = (budget.spent_this_year or Decimal("0")) + value
    budget.updated_at = now

    service.configured = True
    service.updated_at = now
    _audit(
        db,
        user_id,
        org_id,
        "finance.service_paid",
        "finance_service",
        str(service.id),
        {
            "service_key": service.service_key,
            "amount": _money(value),
            "autopay": autopay,
            "reference": payment.reference,
            "ledger_transaction_id": tx.id,
        },
    )
    db.flush()
    return payment


def pay_service(
    db: Session,
    user: User,
    service: FinanceService,
    *,
    autopay: bool = False,
    payment_source: str = "company_wallet",
) -> FinanceServicePayment:
    if not service.enabled:
        raise ValueError("This service is disabled by the Organization Admin.")
    if service.service_key == "corporate_budget":
        raise ValueError("Corporate Budget is a budget envelope, not a payable service.")
    if service.amount is None or Decimal(service.amount) <= 0:
        raise ValueError("Configure the amount before paying this service.")

    due = _aware(service.next_due_date) if service.next_due_date else None
    payment = _record_payment(
        db,
        user.id,
        service.organization_id,
        service,
        Decimal(str(service.amount)),
        autopay=autopay,
        due_date=service.next_due_date,
        description=f"{service.name} payment",
        payment_source=payment_source,
    )
    now = datetime.now(timezone.utc)
    service.next_due_date = advance_due_date(due or now, service.billing_cycle, now)
    db.flush()
    return payment


def list_payments(db: Session, org_id: int) -> list[dict]:
    rows = db.execute(
        select(FinanceServicePayment, FinanceService)
        .join(FinanceService, FinanceService.id == FinanceServicePayment.service_id)
        .where(FinanceServicePayment.organization_id == org_id)
        .order_by(FinanceServicePayment.id.desc())
    ).all()
    return [serialize_payment(payment, service) for payment, service in rows]


def fetch_bill(
    db: Session,
    user: User,
    service: FinanceService,
    *,
    provider_name: str | None = None,
    account_reference: str | None = None,
) -> FinanceService:
    """Simulated bill-provider fetch.

    Production: replace this with an authorized BBPS/electricity/internet
    provider call. The stored fields and API response stay the same.
    """
    if service.service_key not in BILL_SERVICES:
        raise ValueError("Bill fetch is only available for electricity, internet and water.")
    if not service.enabled:
        raise ValueError("This service is disabled by the Organization Admin.")
    account = (account_reference or service.account_reference or "").strip()
    if not account:
        raise ValueError("Add the consumer/account number before fetching the bill.")

    now = datetime.now(timezone.utc)
    period = f"{now.year}-{now.month:02d}"
    digest = hashlib.sha256(
        f"{service.service_key}:{account}:{period}".encode()
    ).hexdigest()
    variation = Decimal(int(digest[:6], 16) % 1800)
    amount = BILL_BASE_AMOUNTS[service.service_key] + variation

    due = now.replace(day=15, hour=0, minute=0, second=0, microsecond=0)
    if due <= now:
        due = _add_months(due, 1)

    service.provider_name = (
        (provider_name or service.provider_name or BILL_PROVIDERS[service.service_key]).strip()
    )
    service.account_reference = account
    service.amount = amount
    service.billing_cycle = "monthly"
    service.next_due_date = due
    service.configured = True
    service.updated_at = now
    service.meta = {
        **(service.meta or {}),
        "bill_provider": "simulated",
        "bill_period": period,
        "bill_fetched_at": now.isoformat(),
        "bill_due_date": due.isoformat(),
    }
    _audit(
        db,
        user.id,
        service.organization_id,
        "finance.bill_fetched",
        "finance_service",
        str(service.id),
        {"service_key": service.service_key, "amount": _money(amount), "period": period},
    )
    db.flush()
    return service


def refresh_due_bills(db: Session, org_id: int, actor: User) -> list[FinanceService]:
    """Refresh enabled bill services once per billing period.

    This is the lazy "automatic refresh" that runs when Finance opens the
    workspace: after the first-time account setup, electricity/internet/water
    amounts and due dates update themselves each month without another click.
    """
    now = datetime.now(timezone.utc)
    period = f"{now.year}-{now.month:02d}"
    services = db.scalars(
        select(FinanceService).where(
            FinanceService.organization_id == org_id,
            FinanceService.enabled.is_(True),
            FinanceService.service_key.in_(BILL_SERVICES),
            FinanceService.account_reference.is_not(None),
        )
    ).all()
    refreshed: list[FinanceService] = []
    for service in services:
        if (service.meta or {}).get("bill_period") == period:
            continue
        try:
            refreshed.append(fetch_bill(db, actor, service))
        except ValueError:
            continue
    if refreshed:
        db.flush()
    return refreshed


def list_subscriptions(db: Session, org_id: int) -> list[dict]:
    rows = db.scalars(
        select(FinanceSoftwareSubscription)
        .where(
            FinanceSoftwareSubscription.organization_id == org_id,
            FinanceSoftwareSubscription.status != "deleted",
        )
        .order_by(FinanceSoftwareSubscription.id)
    ).all()
    return [serialize_subscription(row) for row in rows]


def pay_subscription(
    db: Session,
    user: User,
    subscription: FinanceSoftwareSubscription,
    *,
    autopay: bool = False,
) -> FinanceServicePayment:
    service = resolve_service(db, subscription.organization_id, "software_subscriptions")
    if service is None or not service.enabled:
        raise ValueError("Software Subscriptions is not enabled by the Organization Admin.")
    if subscription.status != "active":
        raise ValueError("This subscription is paused.")

    due = _aware(subscription.next_due_date) if subscription.next_due_date else None
    description = f"{subscription.provider_name} subscription"
    if subscription.plan_name:
        description = f"{subscription.provider_name} {subscription.plan_name} subscription"
    payment = _record_payment(
        db,
        user.id,
        subscription.organization_id,
        service,
        Decimal(str(subscription.amount)),
        autopay=autopay,
        due_date=subscription.next_due_date,
        description=description,
    )
    now = datetime.now(timezone.utc)
    subscription.next_due_date = advance_due_date(
        due or now, subscription.billing_cycle, now
    )
    subscription.updated_at = now
    db.flush()
    return payment


def list_reminders(db: Session, org_id: int) -> list[dict]:
    now = datetime.now(timezone.utc)
    items: list[dict] = []

    services = db.scalars(
        select(FinanceService).where(
            FinanceService.organization_id == org_id,
            FinanceService.enabled.is_(True),
            FinanceService.reminder_enabled.is_(True),
            FinanceService.autopay_enabled.is_(False),
            FinanceService.next_due_date.is_not(None),
            FinanceService.service_key != "corporate_budget",
        )
    ).all()
    for service in services:
        due = _aware(service.next_due_date)
        items.append(
            {
                "id": f"service-{service.id}",
                "kind": "service",
                "service_id": service.id,
                "subscription_id": None,
                "name": service.name,
                "provider_name": service.provider_name,
                "amount": _money(service.amount) if service.amount is not None else None,
                "due_date": _iso(service.next_due_date),
                "days_until": (due.date() - now.date()).days,
                "autopay": False,
            }
        )

    subscriptions = db.scalars(
        select(FinanceSoftwareSubscription).where(
            FinanceSoftwareSubscription.organization_id == org_id,
            FinanceSoftwareSubscription.status == "active",
            FinanceSoftwareSubscription.reminder_enabled.is_(True),
            FinanceSoftwareSubscription.autopay_enabled.is_(False),
            FinanceSoftwareSubscription.next_due_date.is_not(None),
        )
    ).all()
    for subscription in subscriptions:
        due = _aware(subscription.next_due_date)
        items.append(
            {
                "id": f"subscription-{subscription.id}",
                "kind": "subscription",
                "service_id": None,
                "subscription_id": subscription.id,
                "name": subscription.provider_name,
                "provider_name": subscription.plan_name,
                "amount": _money(subscription.amount),
                "due_date": _iso(subscription.next_due_date),
                "days_until": (due.date() - now.date()).days,
                "autopay": False,
            }
        )

    items.sort(key=lambda item: item["days_until"])
    return items


def process_due_finance_services(db: Session, org_id: int, actor_id: int) -> list[int]:
    """Lazy AutoPay scheduler: settle anything due for services/subscriptions."""
    actor = db.get(User, actor_id)
    if actor is None:
        return []

    now = datetime.now(timezone.utc)
    paid: list[int] = []

    services = db.scalars(
        select(FinanceService).where(
            FinanceService.organization_id == org_id,
            FinanceService.enabled.is_(True),
            FinanceService.autopay_enabled.is_(True),
            FinanceService.service_key != "corporate_budget",
        )
    ).all()
    for service in services:
        if service.next_due_date is None or not service.amount:
            continue
        if _aware(service.next_due_date) > now:
            continue
        try:
            payment = pay_service(db, actor, service, autopay=True)
        except ValueError:
            continue
        paid.append(payment.id)

    subscriptions = db.scalars(
        select(FinanceSoftwareSubscription).where(
            FinanceSoftwareSubscription.organization_id == org_id,
            FinanceSoftwareSubscription.status == "active",
            FinanceSoftwareSubscription.autopay_enabled.is_(True),
            FinanceSoftwareSubscription.next_due_date.is_not(None),
        )
    ).all()
    for subscription in subscriptions:
        if _aware(subscription.next_due_date) > now:
            continue
        try:
            payment = pay_subscription(db, actor, subscription, autopay=True)
        except ValueError:
            continue
        paid.append(payment.id)

    if paid:
        db.flush()
    return paid


def finance_workspace(db: Session, org_id: int, user: User) -> dict:
    ensure_finance_services(db, org_id)
    budget = get_budget(db, org_id)
    return {
        "finance_services": [serialize_service(service) for service in list_services(db, org_id)],
        "finance_payments": list_payments(db, org_id),
        "corporate_budget": serialize_budget(budget),
        "finance_subscriptions": list_subscriptions(db, org_id),
        "finance_reminders": list_reminders(db, org_id),
    }


def finance_services_summary(db: Session, org_id: int) -> dict:
    ensure_finance_services(db, org_id)
    return {
        "finance_services": [serialize_service(service) for service in list_services(db, org_id)],
        "corporate_budget": serialize_budget(get_budget(db, org_id)),
    }
