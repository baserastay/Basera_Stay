"""Bargaining, decided by code. The model only words the answer and never learns the floor.

Each round the agent comes down a smaller step: from the quote towards the target, and only in the last round as far as
the floor. A customer who offers at least the next step gets their own number.
"""
from dataclasses import dataclass
from typing import Literal

from .policy import Negotiation


@dataclass
class Decision:
    kind: Literal["accept", "counter", "final", "fixed"]
    total: int
    rounds: int


def _step(list_total: int, floor: int, target: int, r: int, last: int) -> int:
    if r >= last:
        return floor
    part = 1 - (1 - r / last) ** 2  # 3 rounds: 56 %, 89 % of the way
    raw = list_total - (list_total - max(floor, target)) * part
    return max(floor, min(list_total, -(-int(raw) // 100) * 100))


def decide(list_total: int, current: int, floor: int, rounds: int, offer: int | None, n: Negotiation) -> Decision:
    """current: the price on the table. offer: the customer's total, None = just "kam karo"."""
    if offer is not None and offer >= current:
        return Decision("accept", current, rounds)  # never more than we asked
    if floor >= current:
        return Decision("final" if current < list_total else "fixed", current, rounds)
    if rounds >= n.max_rounds:
        return Decision("final", current, rounds)
    r = rounds + 1
    target = round(list_total * (100 - n.target_discount) / 100) if n.target_discount else floor
    ours = min(current, _step(list_total, floor, target, r, n.max_rounds))
    if offer is not None and offer >= ours:
        return Decision("accept", max(offer, floor), r)
    return Decision("final" if r >= n.max_rounds else "counter", ours, r)
