"""Pydantic request and response schemas for Hearth API."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class SetupRequest(BaseModel):
    username: str = Field(min_length=2, max_length=40)
    display_name: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=6, max_length=128)
    seed_starter_data: bool = True

    @field_validator("username")
    @classmethod
    def clean_username(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not cleaned or " " in cleaned:
            raise ValueError("Username cannot contain spaces")
        return cleaned


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=40)
    password: str = Field(min_length=1, max_length=128)


class CreateMemberRequest(BaseModel):
    username: str = Field(min_length=2, max_length=40)
    display_name: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=6, max_length=128)
    role: Literal["admin", "member"] = "member"
    avatar_color: str = "#2F6B56"

    @field_validator("username")
    @classmethod
    def clean_username(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not cleaned or " " in cleaned:
            raise ValueError("Username cannot contain spaces")
        return cleaned


class UpdateProfileRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=60)
    avatar_color: str | None = None
    current_password: str | None = None
    new_password: str | None = Field(default=None, min_length=6, max_length=128)


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=50)
    icon: str = Field(default="package", max_length=32)
    color: str = Field(default="#2F6B56", max_length=24)


class SimpleTaxonomyIn(BaseModel):
    name: str = Field(min_length=1, max_length=50)


def _empty_to_none(v):
    if v == "" or v is None:
        return None
    return v


def _clean_frequency_days(v):
    if v == "" or v is None:
        return None
    val = int(v)
    if val < 0:
        raise ValueError("frequency_days must be >= 0")
    return None if val == 0 else val


class ItemCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    brand: str = Field(default="", max_length=80)
    category_id: int | None = None
    location_id: int | None = None
    store_id: int | None = None
    quantity: float = Field(default=1, ge=0)
    unit: str = Field(default="pcs", max_length=24)
    min_quantity: float = Field(default=1, ge=0)
    target_quantity: float = Field(default=2, ge=0)
    expiry_date: date | None = None
    notes: str = Field(default="", max_length=500)
    force_shopping: bool = False
    estimated_price: float | None = Field(default=None, ge=0)
    barcode: str = Field(default="", max_length=64)
    package_size: str = Field(default="", max_length=64)
    image_url: str = Field(default="", max_length=500)

    @field_validator("expiry_date", "estimated_price", mode="before")
    @classmethod
    def coerce_empty_optional(cls, v):
        return _empty_to_none(v)


class ItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    brand: str | None = Field(default=None, max_length=80)
    category_id: int | None = None
    location_id: int | None = None
    store_id: int | None = None
    quantity: float | None = Field(default=None, ge=0)
    unit: str | None = Field(default=None, max_length=24)
    min_quantity: float | None = Field(default=None, ge=0)
    target_quantity: float | None = Field(default=None, ge=0)
    expiry_date: date | None = None
    clear_expiry_date: bool = False
    notes: str | None = Field(default=None, max_length=500)
    force_shopping: bool | None = None
    estimated_price: float | None = Field(default=None, ge=0)
    clear_estimated_price: bool = False
    barcode: str | None = Field(default=None, max_length=64)
    package_size: str | None = Field(default=None, max_length=64)
    image_url: str | None = Field(default=None, max_length=500)

    @field_validator("expiry_date", "estimated_price", mode="before")
    @classmethod
    def coerce_empty_optional(cls, v):
        return _empty_to_none(v)


class AdjustStockRequest(BaseModel):
    delta: float


class ShoppingExtraCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    quantity: float = Field(default=1, gt=0)
    unit: str = Field(default="pcs", max_length=24)
    category_id: int | None = None
    store_id: int | None = None
    notes: str = Field(default="", max_length=300)
    estimated_price: float | None = Field(default=None, ge=0)

    @field_validator("estimated_price", mode="before")
    @classmethod
    def coerce_empty_optional(cls, v):
        return _empty_to_none(v)


class PurchaseInventoryItemRequest(BaseModel):
    purchased_quantity: float | None = Field(default=None, gt=0)
    new_expiry_date: date | None = None
    unit_price: float | None = Field(default=None, ge=0)

    @field_validator("new_expiry_date", "unit_price", mode="before")
    @classmethod
    def coerce_empty_optional(cls, v):
        return _empty_to_none(v)


class BatchPurchaseEntry(BaseModel):
    kind: Literal["inventory", "extra"]
    id: int
    purchased_quantity: float | None = Field(default=None, gt=0)
    new_expiry_date: date | None = None
    unit_price: float | None = Field(default=None, ge=0)

    @field_validator("new_expiry_date", "unit_price", mode="before")
    @classmethod
    def coerce_empty_optional(cls, v):
        return _empty_to_none(v)


class BatchPurchaseRequest(BaseModel):
    entries: list[BatchPurchaseEntry] = Field(min_length=1)


class ChoreCreate(BaseModel):
    title: str = Field(min_length=1, max_length=140)
    category: str = Field(default="Cleaning", max_length=50)
    assigned_to: int | None = None
    frequency_days: int | None = Field(default=None, ge=1, le=3650)
    due_date: date | None = None
    notes: str = Field(default="", max_length=500)

    @field_validator("due_date", "assigned_to", mode="before")
    @classmethod
    def coerce_empty_optional(cls, v):
        return _empty_to_none(v)

    @field_validator("frequency_days", mode="before")
    @classmethod
    def coerce_frequency(cls, v):
        return _clean_frequency_days(v)


class ChoreUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=140)
    category: str | None = Field(default=None, max_length=50)
    assigned_to: int | None = None
    frequency_days: int | None = Field(default=None, ge=1, le=3650)
    due_date: date | None = None
    clear_due_date: bool = False
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("due_date", "assigned_to", mode="before")
    @classmethod
    def coerce_empty_optional(cls, v):
        return _empty_to_none(v)

    @field_validator("frequency_days", mode="before")
    @classmethod
    def coerce_frequency(cls, v):
        return _clean_frequency_days(v)

