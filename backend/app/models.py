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


class AdjustStockRequest(BaseModel):
    delta: float


class ShoppingExtraCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    quantity: float = Field(default=1, gt=0)
    unit: str = Field(default="pcs", max_length=24)
    category_id: int | None = None
    store_id: int | None = None
    notes: str = Field(default="", max_length=300)


class PurchaseInventoryItemRequest(BaseModel):
    purchased_quantity: float | None = Field(default=None, gt=0)
    new_expiry_date: date | None = None


class BatchPurchaseEntry(BaseModel):
    kind: Literal["inventory", "extra"]
    id: int
    purchased_quantity: float | None = Field(default=None, gt=0)
    new_expiry_date: date | None = None


class BatchPurchaseRequest(BaseModel):
    entries: list[BatchPurchaseEntry] = Field(min_length=1)
