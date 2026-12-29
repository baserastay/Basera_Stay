"""What the admin can set for the agent: instructions, visibility, prices, negotiation. Versioned in the "config" table.

Order when two things disagree (strongest first):
  1. backend rules (availability, prices, floor)  2. visibility  3. a property's instructions  4. global instructions
"""
from datetime import date
from typing import Literal

from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import db

Visibility = Literal["public", "internal", "hidden", "restricted"]
# Fields of a property on the website -> what customers may be told unless the admin changes it
FIELDS: dict[str, Visibility] = {
    "location": "public", "map": "public", "bedrooms": "public", "bathrooms": "public", "beds": "public",
    "guests": "public", "pool": "public", "images": "public", "description": "public", "amenities": "public",
    "houseRules": "public", "faqs": "public", "roomTypes": "public",
    "price": "internal",           # "Starting from": only a calculated quote is told
    "platformLinks": "hidden",     # Airbnb, MakeMyTrip...
}


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PriceRule(Strict):
    name: str = Field(min_length=1, max_length=80)
    start: date
    end: date  # last night, included
    kind: Literal["fixed", "percent"]  # fixed: price of the night; percent: +20 / -10 on the normal price
    value: float = Field(ge=-90, le=10_000_000)
    priority: int = Field(0, ge=0, le=100)
    negotiable: bool = True
    min_nights: int = Field(1, ge=1, le=30)

    @model_validator(mode="after")
    def check(self):
        if self.end < self.start:
            raise ValueError("The rule ends before it starts")
        if self.kind == "fixed" and self.value <= 0:
            raise ValueError("A fixed price must be more than 0")
        if self.kind == "percent" and self.value > 500:
            raise ValueError("A percent rule can add at most 500%")
        return self


class LongStay(Strict):
    nights: int = Field(ge=2, le=365)
    percent: float = Field(gt=0, le=90)


class NightPrice(Strict):
    weekday: int | None = Field(None, ge=1, le=10_000_000)
    weekend: int | None = Field(None, ge=1, le=10_000_000)  # empty = same as weekday


class Pricing(NightPrice):
    rooms: dict[str, NightPrice] = {}  # hotel: per room category (empty = the price in the website's Admin)
    base_guests: int | None = Field(None, ge=1, le=1000)  # guests included in the price
    extra_guest: int = Field(0, ge=0, le=1_000_000)  # per extra guest and night
    min_nights: int = Field(1, ge=1, le=30)
    long_stay: list[LongStay] = Field([], max_length=10)
    rules: list[PriceRule] = Field([], max_length=200)


class Negotiation(Strict):
    enabled: bool = False
    min_per_night: int | None = Field(None, ge=1, le=10_000_000)
    max_discount: float = Field(0, ge=0, le=90)  # percent
    target_discount: float = Field(0, ge=0, le=90)  # percent we would like to stop at
    max_rounds: int = Field(3, ge=1, le=10)

    @model_validator(mode="after")
    def check(self):
        if self.target_discount > self.max_discount:
            raise ValueError("The target discount cannot be more than the maximum discount")
        return self


class Fact(Strict):
    label: str = Field(min_length=1, max_length=100)
    value: str = Field(min_length=1, max_length=1000)
    visibility: Visibility = "public"


class PropertyConfig(Strict):
    instructions: str = Field("", max_length=4000)
    highlight: str = Field("", max_length=160)  # line on the property card
    recommend: bool = True
    max_group: int | None = Field(None, ge=1, le=1000)
    visibility: dict[str, Visibility] = {}
    facts: list[Fact] = Field([], max_length=100)
    skip: list[str] = Field([], max_length=200)  # lines of the website the bot must not use (the admin's own fact says it better)
    pricing: Pricing = Pricing()
    negotiation: Negotiation = Negotiation()

    @model_validator(mode="after")
    def check(self):
        _known(self.visibility)
        return self


class GlobalConfig(Strict):
    enabled: bool = True
    instructions: str = Field("Always be polite. Talk in natural Hinglish by default. Sound like a helpful sales executive, never robotic.", max_length=4000)
    welcome: str = Field("", max_length=400)
    visibility: dict[str, Visibility] = {}
    weekend_nights: list[int] = [4, 5]  # Monday = 0: Friday and Saturday night
    rules: list[PriceRule] = Field([], max_length=200)

    @model_validator(mode="after")
    def check(self):
        _known(self.visibility)
        if any(d not in range(7) for d in self.weekend_nights):
            raise ValueError("Weekend nights must be 0 (Monday) to 6 (Sunday)")
        if any(r.kind == "fixed" for r in self.rules):
            raise ValueError("A rule for all properties must be a percent: a fixed price belongs to one property")
        return self


def _known(v: dict) -> None:
    bad = set(v) - set(FIELDS)
    if bad:
        raise ValueError(f"Unknown field: {', '.join(sorted(bad))}")


class Conflict(Exception):
    """Somebody else saved in the meantime."""


def load(key: str) -> tuple[dict, int]:
    r = db.one("SELECT value, version FROM config WHERE key = %s", (key,))
    return (r["value"], r["version"]) if r else ({}, 0)


def global_config() -> GlobalConfig:
    return GlobalConfig(**load("global")[0])


def property_config(pid: str) -> PropertyConfig:
    return PropertyConfig(**load(f"property:{pid}")[0])


def save(key: str, value: BaseModel, version: int, who: str) -> int:
    with db.tx() as c:
        c.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (key,))
        cur = c.execute("SELECT version FROM config WHERE key = %s", (key,)).fetchone()
        if (cur["version"] if cur else 0) != version:
            raise Conflict
        v = Jsonb(value.model_dump(mode="json"))
        c.execute("""INSERT INTO config (key, value, version, updated_by) VALUES (%s, %s, %s, %s)
                     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = EXCLUDED.version,
                     updated_by = EXCLUDED.updated_by, updated_at = now()""", (key, v, version + 1, who))
        c.execute("INSERT INTO config_history (key, version, value, updated_by) VALUES (%s, %s, %s, %s)", (key, version + 1, v, who))
    return version + 1


def visibility_of(field: str, p: PropertyConfig, g: GlobalConfig) -> Visibility:
    return p.visibility.get(field) or g.visibility.get(field) or FIELDS[field]
