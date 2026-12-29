"""Price of a stay, worked out by code from what the admin entered. No price entered = no quote (never a guess).

Price of one night:
  1. start with the property's weekday or weekend price (hotel: of the room category)
  2. the strongest rule for that date changes it: a property's own rule before one for all properties,
     then higher priority, then the shorter period. Only ONE rule counts per night.
Then: extra guests, minus the best long-stay discount.
"""
from dataclasses import dataclass, field
from datetime import date

from .availability import nights
from .policy import GlobalConfig, PriceRule, PropertyConfig


@dataclass
class Price:
    total: int
    negotiable: bool
    lines: list[dict] = field(default_factory=list)


class NoPrice(Exception):
    """The admin has not entered a price"""


class MinNights(Exception):
    def __init__(self, n: int, name: str = ""):
        self.nights, self.name = n, name


def _rule(d: date, cfg: PropertyConfig, g: GlobalConfig) -> PriceRule | None:
    found = [(1, r) for r in cfg.pricing.rules if r.start <= d <= r.end] + [(0, r) for r in g.rules if r.start <= d <= r.end]
    return min(found, key=lambda x: (-x[0], -x[1].priority, (x[1].end - x[1].start).days))[1] if found else None


def calculate(p, cfg: PropertyConfig, g: GlobalConfig, a: date, b: date, guests: int, room: str = "", rooms: int = 1) -> Price:
    pr = cfg.pricing
    if p.kind == "hotel":
        own = pr.rooms.get(room)
        site_price = next((int(r.get("price") or 0) for r in p.rooms if r["name"] == room), 0)
        weekday = own.weekday if own and own.weekday else site_price
        weekend = own.weekend if own and own.weekend else weekday
    else:
        weekday, weekend, rooms = pr.weekday, pr.weekend or pr.weekday, 1
    if not weekday:
        raise NoPrice
    stay, lines, total, negotiable, need, why = nights(a, b), [], 0, True, pr.min_nights, ""
    for d in stay:
        base = weekend if d.weekday() in g.weekend_nights else weekday
        r = _rule(d, cfg, g)
        cost = base if not r else round(r.value) if r.kind == "fixed" else round(base * (1 + r.value / 100))
        if r:
            negotiable = negotiable and r.negotiable
            if r.min_nights > need:
                need, why = r.min_nights, r.name
        lines.append({"night": d.isoformat(), "amount": cost * rooms, "rule": r.name if r else "weekend" if d.weekday() in g.weekend_nights else "weekday"})
        total += cost * rooms
    if len(stay) < need:
        raise MinNights(need, why)
    if p.kind != "hotel" and pr.base_guests and pr.extra_guest and guests > pr.base_guests:
        extra = (guests - pr.base_guests) * pr.extra_guest * len(stay)
        lines.append({"extra_guests": guests - pr.base_guests, "amount": extra})
        total += extra
    off = max((x.percent for x in pr.long_stay if len(stay) >= x.nights), default=0)
    if off:
        cut = round(total * off / 100)
        lines.append({"long_stay_percent": off, "amount": -cut})
        total -= cut
    return Price(total, negotiable, lines)


def floor_of(total: int, n_nights: int, rooms: int, negotiable: bool, cfg: PropertyConfig) -> int:
    """Lowest total the agent may ever agree to by itself. Without negotiation that is the price itself."""
    n = cfg.negotiation
    if not (n.enabled and negotiable and n.max_discount):
        return total
    low = -(-total * (100 - n.max_discount) // 100)
    return int(min(total, max(low, (n.min_per_night or 0) * n_nights * rooms)))
