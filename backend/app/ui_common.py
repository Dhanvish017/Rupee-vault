"""Shared helpers for the new React UI's FastAPI adapter routers.

Everything here is additive. It does not change the programmable-e₹ gateway,
the policy/rule engine, the Ed25519 ledger, escrow, immutable accounts, or the
unchanged vendor portal. The JSON records are ordinary organisation-scoped
application data used by the new screens; money amounts stay as `Decimal` in
the database and are converted to integer paise only at the UI boundary.
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import current_user, require_org, require_roles
from app.models import AuditEvent, NewUiRecord, Organization, User
from app.rate_limit import limiter

DbSession = Annotated[Session, Depends(get_db)]
SuperAdmin = Annotated[User, Depends(require_roles("super_admin"))]
OrgAdmin = Annotated[User, Depends(require_roles("org_admin"))]
OrgFinanceUser = Annotated[User, Depends(require_roles("org_admin", "finance"))]
EmployeeUser = Annotated[User, Depends(require_roles("employee"))]
BusinessUser = Annotated[User, Depends(require_roles("org_admin", "finance", "employee"))]

COMPANY_COLLECTIONS = frozenset(
    {"profile", "budgets", "billers", "vendors", "properties", "employees", "subscriptions"}
)


def not_found(detail: str = "Record not found.") -> HTTPException:
    return HTTPException(status_code=404, detail=detail)


def bad_request(detail: str) -> HTTPException:
    return HTTPException(status_code=400, detail=detail)


def audit(
    db: Session,
    user: User,
    action: str,
    obj_type: str,
    obj_id: Any,
    details: dict[str, Any] | None = None,
) -> None:
    """Append an audit event using the same shape as the existing ERP audit helper."""
    db.add(
        AuditEvent(
            organization_id=user.organization_id,
            actor_id=user.id,
            action=action,
            object_type=obj_type,
            object_id=str(obj_id),
            details=details or {},
        )
    )


def iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def string_id(value: Any) -> str:
    return "" if value is None else str(value)


def numeric_id(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def to_paise(value: Any) -> int:
    """Convert a backend rupee Decimal/string to the UI's integer paise."""
    if value is None:
        return 0
    try:
        return int((Decimal(str(value)) * 100).quantize(Decimal("1")))
    except (InvalidOperation, ValueError):
        return 0


def to_rupees(value: Any) -> str:
    """Convert UI integer paise to the backend's decimal rupee string."""
    try:
        return str((Decimal(str(value)) / 100).quantize(Decimal("0.01")))
    except (InvalidOperation, ValueError):
        raise bad_request("Invalid amount in paise.")


def org_scope(user: User) -> int:
    return require_org(user)


def list_records(
    db: Session,
    organization_id: int,
    collection: str,
    *,
    owner_id: int | None = None,
) -> list[dict[str, Any]]:
    query = select(NewUiRecord).where(
        NewUiRecord.organization_id == organization_id,
        NewUiRecord.collection == collection,
    )
    if owner_id is not None:
        # Portable JSON comparison (works on SQLite tests and PostgreSQL).
        query = query.where(NewUiRecord.data["owner_id"] == str(owner_id))
    rows = db.scalars(query.order_by(NewUiRecord.id)).all()
    return [{**row.data, "id": string_id(row.record_id)} for row in rows]


def get_record(db: Session, organization_id: int, collection: str, record_id: str) -> dict[str, Any] | None:
    row = db.scalar(
        select(NewUiRecord).where(
            NewUiRecord.organization_id == organization_id,
            NewUiRecord.collection == collection,
            NewUiRecord.record_id == str(record_id),
        )
    )
    if row is None:
        return None
    return {**row.data, "id": string_id(row.record_id)}


def put_record(
    db: Session,
    organization_id: int,
    collection: str,
    record_id: str,
    data: dict[str, Any],
) -> dict[str, Any]:
    key = str(record_id) or uuid.uuid4().hex[:12]
    payload = {key: value for key, value in data.items() if key != "id"}
    row = db.scalar(
        select(NewUiRecord).where(
            NewUiRecord.organization_id == organization_id,
            NewUiRecord.collection == collection,
            NewUiRecord.record_id == key,
        )
    )
    if row is None:
        row = NewUiRecord(
            organization_id=organization_id,
            collection=collection,
            record_id=key,
            data=payload,
        )
        db.add(row)
    else:
        row.data = payload
        row.updated_at = datetime.now(timezone.utc)
    db.flush()
    return {**payload, "id": key}


def delete_record(db: Session, organization_id: int, collection: str, record_id: str) -> bool:
    row = db.scalar(
        select(NewUiRecord).where(
            NewUiRecord.organization_id == organization_id,
            NewUiRecord.collection == collection,
            NewUiRecord.record_id == str(record_id),
        )
    )
    if row is None:
        return False
    db.delete(row)
    db.flush()
    return True


def organization_or_404(db: Session, organization_id: Any) -> Organization:
    org = db.get(Organization, numeric_id(organization_id) or -1)
    if org is None:
        raise not_found("Organization not found.")
    return org


def csv_response(rows: list[dict[str, Any]], filename: str) -> Response:
    """Build an authenticated CSV download (no browser-navigation token leak)."""
    fields: list[str] = []
    for row in rows:
        for key in row:
            if key not in fields:
                fields.append(key)
    if not fields:
        fields = ["message"]
        rows = [{"message": "No records found."}]
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow({key: "" if row.get(key) is None else row.get(key) for key in fields})
    return Response(
        content=output.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


__all__ = [
    "BusinessUser",
    "COMPANY_COLLECTIONS",
    "DbSession",
    "EmployeeUser",
    "OrgAdmin",
    "OrgFinanceUser",
    "SuperAdmin",
    "audit",
    "bad_request",
    "csv_response",
    "delete_record",
    "get_record",
    "iso_utc",
    "limiter",
    "list_records",
    "not_found",
    "numeric_id",
    "org_scope",
    "put_record",
    "string_id",
    "to_paise",
    "to_rupees",
]
