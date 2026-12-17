"""The screen, print view and CSV export share the same six tables."""

import csv
import io


def sheet(number: int) -> str:
    return f"S-{number:03d}"


def job(number: int) -> str:
    return f"J-{number:03d}"


def size(w: int, h: int) -> str:
    return f"{w} x {h}"


def percent(numerator: int, denominator: int) -> str:
    return f"{100 * numerator / denominator:.1f}%" if denominator else "N/A"


def build(state: dict) -> dict:
    stock, jobs = state["sheets"], state["jobs"]
    closed = [j for j in jobs if j["state"] == "Closed"]
    balances: dict[str, list[int]] = {}
    for s in stock:
        values = balances.setdefault(s["material"], [0, 0, 0, 0])
        if s["parent_job"] is None:
            values[0] += s["basis"]
        if s["state"] == "Free":
            values[1] += s["basis"]
        if s["state"] == "Held":
            values[2] += s["basis"]
    for j in closed:
        balances[j["sheet"]["material"]][3] += j["actual_charge"]
    return {
        "stock": {
            "title": "Stock register", "kind": "Inventory",
            "note": "What is physically on the rack? Held sheets are included but cannot be promised twice.",
            "columns": ["Sheet", "Material", "Rack", "Size (mm)", "Origin", "State", "Value (INR)"],
            "rows": [[sheet(s["id"]), s["material"], s["rack"], size(s["width"], s["height"]),
                      job(s["parent_job"]) + "/" + s["piece"] if s["parent_job"] else "Intake",
                      s["state"], s["basis"]] for s in stock if s["state"] != "Used"],
        },
        "queue": {
            "title": "Cut queue", "kind": "Operations",
            "note": "Which jobs have a sheet set aside? Oldest reservations first. Price is for the entire batch.",
            "columns": ["Job", "Name", "Opened (UTC)", "Sheet", "Rack", "Qty", "Part (mm)", "Minutes", "Price (INR)"],
            "rows": [[job(j["id"]), j["label"], j["opened"][:10], sheet(j["sheet_id"]), j["sheet"]["rack"],
                      j["qty"], size(j["part_w"], j["part_h"]), j["minutes"], j["quote"]]
                     for j in reversed(jobs) if j["state"] == "Reserved"],
        },
        "variance": {
            "title": "Job profitability", "kind": "Financial",
            "note": "Did the job earn what was quoted? Contribution is net sale less material, labour and other direct costs. Margin is undefined on a zero sale.",
            "columns": ["Job", "Closed (UTC)", "Sale (INR)", "Cost (INR)", "Plan (INR)", "Actual (INR)", "Change (INR)", "Margin"],
            "rows": [[job(j["id"]), j["finished"][:10], j["sale"], j["cost"], j["plan_profit"],
                      j["profit"], j["variance"], percent(j["profit"], j["sale"])] for j in closed],
        },
        "yield": {
            "title": "Material yield", "kind": "Efficiency",
            "note": "Where did each cut go? All areas are in square millimetres. Yield counts only finished parts. A reused piece passes through more than one job.",
            "columns": ["Job", "Source", "Input (mm²)", "Parts (mm²)", "Kept (mm²)", "Waste (mm²)", "Yield"],
            "rows": [[job(j["id"]), sheet(j["sheet_id"]), j["sheet"]["width"] * j["sheet"]["height"],
                      j["product_area"], j["returned_area"], j["waste"],
                      percent(j["product_area"], j["sheet"]["width"] * j["sheet"]["height"])]
                     for j in closed],
        },
        "trail": {
            "title": "Offcut trail", "kind": "Traceability",
            "note": "Follow a piece from its parent job to its next use. Carried value is transferred stock, not additional income.",
            "columns": ["Parent", "Piece", "New sheet", "Size (mm)", "Carried (INR)", "State", "Next job"],
            "rows": [[job(s["parent_job"]), s["piece"], sheet(s["id"]), size(s["width"], s["height"]),
                      s["basis"], s["state"], job(s["claimed_by"]) if s["claimed_by"] else "-"]
                     for s in stock if s["parent_job"] is not None],
        },
        "balance": {
            "title": "Cost reconciliation", "kind": "Control",
            "note": "Does each rupee have one home? Original receipts less free stock, held stock and charges to closed jobs should leave zero.",
            "columns": ["Material", "Received (INR)", "Free (INR)", "Held (INR)", "Charged (INR)", "Gap (INR)"],
            "rows": [[name, received, free, held, charged, received - free - held - charged]
                     for name, (received, free, held, charged) in sorted(balances.items())],
        },
    }


def csv_bytes(report: dict) -> bytes:
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(report["columns"])
    for row in report["rows"]:
        cells = []
        for column, value in zip(report["columns"], row):
            if column.endswith("(INR)"):
                value = f"{'-' if value < 0 else ''}{abs(value) // 100}.{abs(value) % 100:02d}"
            elif isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")) and value != "-":
                value = "'" + value
            cells.append(value)
        writer.writerow(cells)
    return output.getvalue().encode("utf-8-sig")
