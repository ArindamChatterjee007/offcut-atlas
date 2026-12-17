"""Rectangular, one-sheet jobs. Lengths are millimetres; amounts are integer paise."""

from dataclasses import dataclass
import re
from typing import Mapping, Optional


MIN_EDGE = 100


class Invalid(ValueError):
    """A correction the operator can make before trying again."""


class Conflict(Invalid):
    """A change of state requires a fresh choice."""


def text(value: object, label: str, limit: int) -> str:
    if not isinstance(value, str) or not value.isprintable():
        raise Invalid(f"Enter {label} as a single line.")
    clean = " ".join(value.split())
    if not 1 <= len(clean) <= limit:
        raise Invalid(f"Enter {label} (1 to {limit} characters).")
    return clean


def integer(value: object, label: str, low: int, high: int) -> int:
    if not re.fullmatch(r"[0-9]{1,12}", str(value)) or not low <= int(str(value)) <= high:
        raise Invalid(f"{label} must be a whole number from {low} to {high}.")
    return int(str(value))


def money(value: object, label: str, *, positive: bool = False) -> int:
    # Form amounts cross the API as text. No binary floating point enters the ledger.
    if not isinstance(value, (str, int)) or not re.fullmatch(
        r"[0-9]{1,8}(\.[0-9]{1,2})?", str(value)
    ):
        raise Invalid(f"{label}: enter 0 to 99999999.99 rupees, with at most two decimals.")
    whole, _, fraction = str(value).partition(".")
    result = int(whole) * 100 + int(fraction.ljust(2, "0"))
    if positive and not result:
        raise Invalid(f"{label} must be greater than zero.")
    return result


@dataclass(frozen=True)
class Order:
    part_w: int
    part_h: int
    qty: int
    kerf: int
    rotate: bool
    minutes: int
    rate: int
    extras: int
    margin: int

    @classmethod
    def parse(cls, data: Mapping[str, object]) -> "Order":
        rotate = data.get("rotate")
        if not isinstance(rotate, bool):
            raise Invalid("Choose whether the material may be rotated.")
        return cls(
            integer(data.get("part_w"), "Part width", 1, 10000),
            integer(data.get("part_h"), "Part height", 1, 10000),
            integer(data.get("qty"), "Quantity", 1, 100),
            integer(data.get("kerf"), "Cut width", 0, 20),
            rotate,
            integer(data.get("minutes"), "Planned minutes", 1, 6000),
            money(data.get("rate"), "Hourly labour rate", positive=True),
            money(data.get("extras"), "Other direct costs"),
            integer(data.get("margin"), "Target margin", 0, 95),
        )


@dataclass(frozen=True)
class Offcut:
    code: str
    x: int
    y: int
    width: int
    height: int
    basis: int


@dataclass(frozen=True)
class Layout:
    cols: int
    turned: bool
    split: str
    pieces: tuple[Offcut, ...]

    @property
    def recovery(self) -> int:
        return sum(p.basis for p in self.pieces)

    @property
    def recovered_area(self) -> int:
        return sum(p.width * p.height for p in self.pieces)


def labour(minutes: int, rate: int) -> int:
    return (minutes * rate + 30) // 60


def floor_price(cost: int, margin: int) -> int:
    """Smallest whole-paisa price that achieves the requested sales margin."""
    return (100 * cost + 99 - margin) // (100 - margin)


def best_layout(order: Order, width: int, height: int, basis: int) -> Optional[Layout]:
    """Compare uniform rows, either first trim and optionally a quarter turn."""
    area = width * height
    k = order.kerf
    best = None
    best_key = None
    for turned in (False, True):
        if turned and (not order.rotate or order.part_w == order.part_h):
            continue
        w, h = (order.part_h, order.part_w) if turned else (order.part_w, order.part_h)
        for cols in range(1, min(order.qty, (width + k) // (w + k)) + 1):
            rows = (order.qty + cols - 1) // cols
            block_w = cols * (w + k) - k
            block_h = rows * (h + k) - k
            if block_h > height:
                continue
            last = order.qty - (rows - 1) * cols
            tail_x = last * (w + k)
            for split in ("vertical", "horizontal"):
                # The first trim spans the sheet; the second spans only the block.
                rectangles = (
                    ("A", block_w + k, 0, width - block_w - k,
                     height if split == "vertical" else block_h),
                    ("B", 0, block_h + k, block_w if split == "vertical" else width,
                     height - block_h - k),
                    ("C", tail_x, block_h - h, block_w - tail_x, h),
                )
                pieces = tuple(
                    Offcut(code, x, y, a, b, basis * a * b // area)
                    for code, x, y, a, b in rectangles if min(a, b) >= MIN_EDGE
                )
                layout = Layout(cols, turned, split, pieces)
                key = (-layout.recovery, -layout.recovered_area, len(pieces),
                       -max((p.width * p.height for p in pieces), default=0))
                if best_key is None or key < best_key:
                    best, best_key = layout, key
    return best
