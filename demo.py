"""A fictional workshop. All fixtures use the same allocation and closing rules as the UI."""

import base64
import json
from pathlib import Path
import sqlite3
from typing import Callable

from cutting import Invalid
from reports import csv_bytes
from workshop import connect, dispatch, finish, initialize, receive, reserve, transaction


def seed(db: sqlite3.Connection) -> None:
    pvc = "Foam PVC / 5 mm"
    ply = "Birch ply / 4 mm"
    clear = "Clear acrylic / 3 mm"

    def day(n: int) -> str:
        return f"2026-08-{n:02d}T09:00:00+00:00"

    def intake(grade: str, rack: str, w: int, h: int, cost: int) -> int:
        return receive(db, dict(material=grade, rack=rack, width=w, height=h, basis=cost), day(1))

    def book(d: int, name: str, grade: str, source: int, size: tuple[int, int], qty: int,
             gap: int, minutes: int, extras: int, quote: int, rotate: bool = True) -> int:
        return reserve(db, dict(label=name, sheet_id=source, material=grade, part_w=size[0],
                                part_h=size[1], qty=qty, kerf=gap, rotate=rotate, minutes=minutes,
                                rate=360, extras=extras, margin=25, quote=quote), day(d))

    def close(d: int, number: int, minutes: int, extras: int, sale: int, keep: bool = True) -> None:
        codes = [r[0] for r in db.execute("SELECT code FROM offcuts WHERE job_id=?", (number,))]
        finish(db, dict(job_id=number, actual_min=minutes, actual_extra=extras, sale=sale,
                        keep=codes if keep else []), day(d), cancel=False)

    with transaction(db, write=True):
        if db.execute("SELECT 1 FROM sheets LIMIT 1").fetchone():
            return
        board = intake(pvc, "A1", 1200, 800, 960)
        first = book(2, "Fern Cafe / counter sign", pvc, board, (800, 500), 1, 0, 45, 50, 1000, False)
        close(3, first, 50, 60, 1000)
        side = db.execute(
            "SELECT id FROM sheets WHERE parent_job=? AND piece='A'", (first,)
        ).fetchone()[0]
        close(5, book(4, "Library shelf cards", pvc, side, (200, 250), 2, 0, 20, 20, 320, False),
              25, 20, 320, False)
        wood = intake(ply, "B2", 1800, 1200, 2700)
        close(8, book(7, "Orchard / aisle markers", ply, wood, (410, 260), 6, 3, 90, 200, 2390, False),
              78, 180, 2390)
        acrylic = intake(clear, "C1", 1500, 1000, 2100)
        close(11, book(9, "Moss Studio / nameplates", clear, acrylic, (240, 170), 12, 3, 85, 125, 1920),
              88, 120, 1890)
        blank = intake(pvc, "A2", 1800, 1200, 2160)
        dropped = book(12, "Summer sale / withdrawn", pvc, blank, (900, 450), 2, 2, 30, 90, 1600)
        finish(db, {"job_id": dropped}, day(13), cancel=True)
        book(14, "Harbour Books / window set", pvc, blank, (440, 330), 6, 2, 75, 180, 2060)
        book(15, "River Walk / wayfinding", ply, intake(ply, "B3", 1680, 1050, 2205),
             (360, 240), 8, 3, 95, 155, 2400, False)
        intake(pvc, "A3", 1200, 800, 960)
        intake(pvc, "A4", 1800, 1200, 2268)
        intake(ply, "B1", 2440, 1220, 3721)
        intake(clear, "C2", 1500, 1000, 2175)


def browser_desk() -> Callable[[str, str], str]:
    """Keep the public demo and its exports in one disposable browser database."""
    db = connect(Path(":memory:"))
    initialize(db)
    seed(db)

    def run(action: str, payload: str) -> str:
        try:
            result = dispatch(db, action, json.loads(payload), True)
        except Invalid as exc:
            return json.dumps({"error": str(exc)})
        if action == "desk":
            for table in result["reports"].values():
                table["csv"] = base64.b64encode(csv_bytes(table)).decode("ascii")
        return json.dumps(result)

    return run
