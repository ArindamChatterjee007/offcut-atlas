"""Transactional changes to the workshop and a single read model for the desk."""

from contextlib import contextmanager
from dataclasses import asdict, fields
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import Generator

from cutting import MIN_EDGE, Conflict, Invalid, Order, best_layout, floor_price, integer, labour, money, text
import reports


def connect(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(path, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


@contextmanager
def transaction(db: sqlite3.Connection, *, write: bool = False) -> Generator[None, None, None]:
    with db:
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield


def initialize(db: sqlite3.Connection) -> None:
    db.executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))


def timestamp() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def receive(db: sqlite3.Connection, data: dict, now: str) -> int:
    grade = text(data.get("material"), "a material and thickness", 48)
    existing = db.execute("SELECT material FROM sheets WHERE material=? LIMIT 1", (grade,)).fetchone()
    cursor = db.execute(
        """INSERT INTO sheets(material,rack,width,height,basis,received)
           VALUES (?,?,?,?,?,?)""",
        (existing[0] if existing else grade, text(data.get("rack"), "a rack", 20),
         integer(data.get("width"), "Sheet width", 1, 10000),
         integer(data.get("height"), "Sheet height", 1, 10000),
         money(data.get("basis"), "Sheet cost", positive=True), now),
    )
    assert cursor.lastrowid is not None
    return cursor.lastrowid


def estimate(sheet: dict, order: Order, pieces: list[dict]) -> dict:
    recovery = sum(p["basis"] for p in pieces)
    charge = sheet["basis"] - recovery
    time_cost = labour(order.minutes, order.rate)
    planned = charge + time_cost + order.extras
    area = sheet["width"] * sheet["height"]
    product = order.part_w * order.part_h * order.qty
    return {
        "sheet": sheet, "pieces": pieces, "charge": charge, "recovery": recovery,
        "product_area": product, "loss": area - product - sum(p["width"] * p["height"] for p in pieces),
        "plan_labour": time_cost, "plan_cost": planned,
        "floor": floor_price(planned, order.margin),
        "no_return_floor": floor_price(planned + recovery, order.margin),
    }


def options(db: sqlite3.Connection, data: dict) -> list[dict]:
    grade = text(data.get("material"), "a material", 48)
    order = Order.parse(data)
    plans = []
    for row in db.execute("SELECT * FROM stock WHERE material=? AND state='Free'", (grade,)):
        layout = best_layout(order, row["width"], row["height"], row["basis"])
        if layout is None:
            continue
        plan = estimate(dict(row), order, [asdict(p) for p in layout.pieces])
        plan.update(cols=layout.cols, turned=layout.turned, split=layout.split)
        plans.append(plan)
    return sorted(plans, key=lambda p: (
        p["charge"], p["sheet"]["parent_job"] is None, p["loss"],
        p["sheet"]["width"] * p["sheet"]["height"], p["sheet"]["id"],
    ))


def reserve(db: sqlite3.Connection, data: dict, now: str) -> int:
    sheet_id = integer(data.get("sheet_id"), "Sheet ID", 1, 999999999)
    order = Order.parse(data)
    # Rebuild under the write lock. A preview is neither a hold nor a price authority.
    plan = next((p for p in options(db, data) if p["sheet"]["id"] == sheet_id), None)
    if plan is None:
        raise Conflict("This sheet is unavailable or no longer fits. Compare the free sheets again.")
    values = {
        **asdict(order), "sheet_id": sheet_id, "label": text(data.get("label"), "a job name", 64),
        "quote": money(data.get("quote"), "Agreed job price", positive=True),
        "cols": plan["cols"], "turned": int(plan["turned"]), "split": plan["split"], "opened": now,
    }
    cursor = db.execute(
        """INSERT INTO jobs(label,sheet_id,part_w,part_h,qty,kerf,rotate,minutes,rate,
                           extras,margin,quote,cols,turned,split,opened)
           VALUES (:label,:sheet_id,:part_w,:part_h,:qty,:kerf,:rotate,:minutes,:rate,
                   :extras,:margin,:quote,:cols,:turned,:split,:opened)""", values,
    )
    job_id = cursor.lastrowid
    assert job_id is not None
    db.executemany(
        """INSERT INTO offcuts(job_id,code,x,y,width,height,basis)
           VALUES (:job_id,:code,:x,:y,:width,:height,:basis)""",
        [dict(p, job_id=job_id) for p in plan["pieces"]],
    )
    return job_id


def finish(db: sqlite3.Connection, data: dict, now: str, *, cancel: bool) -> int:
    job_id = integer(data.get("job_id"), "Job ID", 1, 999999999)
    source = db.execute(
        "SELECT * FROM stock WHERE claimed_by=? AND state='Held'", (job_id,)
    ).fetchone()
    if not source:
        raise Conflict("Only an open reservation can be closed or cancelled. Refresh the desk.")
    if cancel:
        db.execute("UPDATE jobs SET cancelled=? WHERE id=?", (now, job_id))
        return job_id

    pieces = {p["code"]: p for p in db.execute("SELECT * FROM offcuts WHERE job_id=?", (job_id,))}
    keep = data.get("keep")
    if (not isinstance(keep, list)
            or not all(isinstance(c, str) and c in pieces for c in keep)
            or len(set(keep)) != len(keep)):
        raise Invalid("Choose each returned piece once from this job's cutting plan.")
    db.execute(
        "INSERT INTO results(job_id,actual_min,actual_extra,sale,finished) VALUES (?,?,?,?,?)",
        (job_id, integer(data.get("actual_min"), "Actual minutes", 0, 6000),
         money(data.get("actual_extra"), "Actual other costs"),
         money(data.get("sale"), "Actual net sale"), now),
    )
    for code in sorted(keep):
        piece = pieces[code]
        db.execute(
            """INSERT INTO sheets(material,rack,width,height,basis,received,parent_job,piece)
               VALUES (?,?,?,?,?,?,?,?)""",
            (source["material"], source["rack"], piece["width"], piece["height"],
             piece["basis"], now, job_id, code),
        )
    return job_id


def change(db: sqlite3.Connection, action: str, data: dict) -> int:
    with transaction(db, write=True):
        now = timestamp()
        if action == "receive":
            return receive(db, data, now)
        if action == "reserve":
            return reserve(db, data, now)
        if action in ("finish", "cancel"):
            return finish(db, data, now, cancel=action == "cancel")
        raise Invalid("Unknown workshop action.")


def snapshot(db: sqlite3.Connection) -> dict:
    """Read plans, including historical ones, from the dimensions allocated at booking."""
    sheets = {r["id"]: dict(r) for r in db.execute("SELECT * FROM stock ORDER BY id")}
    by_job: dict[int, list[dict]] = {}
    for p in db.execute(
        """SELECT o.*, s.id AS child FROM offcuts o
           LEFT JOIN sheets s ON s.parent_job=o.job_id AND s.piece=o.code
           ORDER BY o.job_id,o.code"""
    ):
        by_job.setdefault(p["job_id"], []).append(dict(p))
    jobs = []
    for row in db.execute(
        """SELECT j.*, r.actual_min, r.actual_extra, r.sale, r.finished
           FROM jobs j LEFT JOIN results r ON j.id=r.job_id ORDER BY j.id DESC"""
    ):
        j = dict(row)
        order = Order(**{f.name: j[f.name] for f in fields(Order)})
        sheet = sheets[j["sheet_id"]]
        pieces = by_job.get(j["id"], [])
        j.update(estimate(sheet, order, pieces))
        j["plan_profit"] = j["quote"] - j["plan_cost"]
        j["state"] = "Cancelled" if j["cancelled"] else "Reserved"
        if j["finished"]:
            kept = [p for p in pieces if p["child"] is not None]
            charge = sheet["basis"] - sum(p["basis"] for p in kept)
            time_cost = labour(j["actual_min"], j["rate"])
            cost = charge + time_cost + j["actual_extra"]
            profit = j["sale"] - cost
            leftover = sum(p["width"] * p["height"] for p in kept)
            j.update(state="Closed", actual_charge=charge, actual_labour=time_cost,
                     cost=cost, profit=profit, variance=profit - j["plan_profit"],
                     returned_area=leftover,
                     waste=sheet["width"] * sheet["height"] - j["product_area"] - leftover)
        jobs.append(j)
    return {"sheets": list(reversed(sheets.values())), "jobs": jobs}


def dispatch(db: sqlite3.Connection, action: str, data: dict, sample: bool) -> dict:
    if action == "desk":
        with transaction(db):
            state = snapshot(db)
        return dict(state, reports=reports.build(state), demo=sample, min_edge=MIN_EDGE)
    if action == "preview":
        return {"plans": options(db, data)}
    return {"id": change(db, action, data)}
