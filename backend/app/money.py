"""Rupee ↔ paise helpers. Limits and totals are evaluated in integer paise."""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP, InvalidOperation


def rupees_to_paise(amount: Decimal | str | int | float) -> int:
    value = Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if value < 0:
        raise ValueError("Amount cannot be negative.")
    return int(value * 100)


def paise_to_rupees(paise: int) -> Decimal:
    return (Decimal(int(paise)) / Decimal(100)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def parse_rupees_strict(amount: Decimal | str) -> Decimal:
    """Accept at most two decimal places; reject richer fractions."""
    text = str(amount).strip()
    try:
        value = Decimal(text)
    except (InvalidOperation, ValueError) as exc:
        raise ValueError("Amount must be a number with at most two decimal places.") from exc
    if value != value.quantize(Decimal("0.01")):
        raise ValueError("Amount must have at most two decimal places.")
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
