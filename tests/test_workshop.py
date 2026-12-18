import csv
import io
import itertools
import json
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import demo
import reports
from app import Desk
from cutting import Conflict, Invalid, Order, best_layout, floor_price, labour, money
from workshop import change, connect, initialize, options, snapshot


STOCK = dict(material="Foam / 5 mm", width=1200, height=800, basis="960.00", rack="A1")
JOB = dict(label="Counter sign", material=STOCK["material"], part_w=800, part_h=500,
           qty=1, kerf=0, rotate=False, minutes=45, rate="360", extras="50",
           margin=25, quote="1000", sheet_id=1)
RESULT = dict(job_id=1, actual_min=50, actual_extra="60", sale="1000", keep=["A", "B"])


class CuttingTests(unittest.TestCase):
    def test_paise_and_minimum_price_not_markup(self):
        self.assertEqual(money("13.4", "Price"), 1340)
        self.assertEqual(labour(30, 101), 51)
        for amount, margin in [(72000, 25), (42778, 30), (10001, 95), (1, 0)]:
            price = floor_price(amount, margin)
            self.assertGreaterEqual(price * (100 - margin), amount * 100)
            self.assertLess((price - 1) * (100 - margin), amount * 100)

    def test_kerf_and_return_threshold(self):
        order = Order.parse(dict(JOB, part_w=500, part_h=400, kerf=2))
        below = best_layout(order, 601, 400, 10000)
        at = best_layout(order, 602, 400, 10000)
        assert below and at
        self.assertFalse(below.pieces)
        self.assertEqual((at.pieces[0].width, at.pieces[0].basis), (100, 1661))
        pair = Order.parse(dict(JOB, part_w=500, part_h=400, kerf=2, qty=2))
        self.assertIsNone(best_layout(pair, 1001, 400, 10000))
        self.assertIsNotNone(best_layout(pair, 1002, 400, 10000))

    def test_partial_row_returns_the_unused_tail(self):
        order = Order.parse(dict(JOB, part_w=250, part_h=170, qty=5, kerf=3))
        result = best_layout(order, 765, 350, 12345)
        assert result
        self.assertEqual(result.cols, 3)
        self.assertEqual([(p.code, p.x, p.y, p.width, p.height) for p in result.pieces],
                         [("C", 506, 173, 250, 170)])

    def test_grids_fit_without_overlap(self):
        cases = itertools.product((300, 602, 1020), (205, 510, 805), (1, 3, 5, 9), (0, 3), (False, True))
        for width, height, qty, kerf, rotate in cases:
            with self.subTest(size=(width, height), count=qty, gap=kerf, rotate=rotate):
                spec = Order.parse(dict(JOB, part_w=270, part_h=180, qty=qty, kerf=kerf, rotate=rotate))
                cut = best_layout(spec, width, height, 98765)
                fits = any(((width+kerf)//(w+kerf)) * ((height+kerf)//(h+kerf)) >= qty
                           for w, h in ([(270, 180), (180, 270)] if rotate else [(270, 180)]))
                self.assertEqual(cut is not None, fits)
                if not cut:
                    continue
                self.assertTrue(rotate or not cut.turned)
                w, h = (180, 270) if cut.turned else (270, 180)
                rects = [((i % cut.cols)*(w+kerf), (i // cut.cols)*(h+kerf), w, h) for i in range(qty)]
                rects.extend((p.x, p.y, p.width, p.height) for p in cut.pieces)
                for x, y, a, b in rects:
                    self.assertTrue(0 <= x < x+a <= width and 0 <= y < y+b <= height)
                for (x, y, a, b), (u, v, c, d) in itertools.combinations(rects, 2):
                    self.assertTrue(x+a+kerf <= u or u+c+kerf <= x or y+b+kerf <= v or v+d+kerf <= y)
                self.assertLessEqual(cut.recovered_area + qty*w*h, width*height)
                self.assertLessEqual(cut.recovery, 98765)


class WorkshopTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "tests.db"
        self.db = connect(self.path)
        self.addCleanup(self.db.close)
        initialize(self.db)
        change(self.db, "receive", STOCK)

    def test_preview_is_not_a_hold_and_booking_recomputes_values(self):
        plan, = options(self.db, JOB)
        self.assertEqual((plan["floor"], plan["no_return_floor"]), (96000, 170667))
        self.assertEqual(snapshot(self.db)["jobs"], [])
        change(self.db, "reserve", dict(JOB, charge=0, pieces=[], cols=99))
        job, = snapshot(self.db)["jobs"]
        self.assertEqual((job["charge"], job["cols"], job["plan_profit"]), (40000, 1, 28000))
        self.assertEqual(options(self.db, JOB), [])

    def test_two_buyers_cannot_hold_one_sheet(self):
        gate = threading.Barrier(2)

        def try_hold():
            with closing(connect(self.path)) as db:
                gate.wait(timeout=5)
                try:
                    change(db, "reserve", JOB)
                except Conflict:
                    return "conflict"
                return "booked"

        with ThreadPoolExecutor(2) as pool:
            attempts = [pool.submit(try_hold) for _ in range(2)]
            self.assertCountEqual([a.result() for a in attempts], ["booked", "conflict"])
        self.assertEqual(len(snapshot(self.db)["jobs"]), 1)

    def test_release_does_not_charge_or_create_stock(self):
        change(self.db, "reserve", JOB)
        change(self.db, "cancel", {"job_id": 1})
        self.assertRaises(Conflict, change, self.db, "finish", RESULT)
        self.assertEqual(len(options(self.db, JOB)), 1)
        change(self.db, "reserve", JOB)
        self.assertEqual(reports.build(snapshot(self.db))["balance"]["rows"][0][1:], [96000, 0, 96000, 0, 0])

    def test_reuse_reconciles_after_reopening(self):
        change(self.db, "reserve", JOB)
        change(self.db, "finish", RESULT)
        self.assertRaises(Conflict, change, self.db, "cancel", {"job_id": 1})
        self.assertRaises(Conflict, change, self.db, "finish", RESULT)
        change(self.db, "reserve", dict(JOB, sheet_id=2, part_w=200, part_h=250, qty=2,
                                        minutes=20, extras=20, quote=320))
        change(self.db, "finish", dict(job_id=2, actual_min=25, actual_extra=20, sale=320, keep=[]))
        with closing(connect(self.path)) as reopened:
            state = snapshot(reopened)
            self.assertEqual(reopened.execute("PRAGMA foreign_key_check").fetchall(), [])
        second, first = state["jobs"]
        self.assertEqual((first["profit"], second["profit"], second["waste"]), (24000, -5000, 100000))
        self.assertEqual(reports.build(state)["balance"]["rows"][0][1:], [96000, 36000, 0, 60000, 0])

    def test_bad_inputs_do_not_change_stock(self):
        for bad in [dict(rotate=1),dict(qty="1.5"),dict(margin=100),dict(rate="NaN"),
                    dict(label="  "),dict(quote="4.899"),dict(kerf=-1),dict(extras=True)]:
            self.assertRaises(Invalid, change, self.db, "reserve", dict(JOB, **bad))
        change(self.db, "reserve", JOB)
        for kept in [["A","A"], ["C"], "B", [None]]:
            self.assertRaises(Invalid, change, self.db, "finish", dict(RESULT, keep=kept))
        self.assertEqual(snapshot(self.db)["sheets"][0]["state"], "Held")
        change(self.db, "finish", dict(RESULT, sale=0, keep=["A"]))
        self.assertEqual(reports.build(snapshot(self.db))["variance"]["rows"][0][-1], "N/A")

    def test_failed_child_insert_rolls_back_whole_closure(self):
        change(self.db, "reserve", JOB)
        self.db.execute("""CREATE TRIGGER blocked BEFORE INSERT ON sheets WHEN NEW.piece='B'
                         BEGIN SELECT RAISE(ABORT, 'unavailable'); END""")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "unavailable"):
            change(self.db, "finish", RESULT)
        state = snapshot(self.db)
        self.assertEqual([s["state"] for s in state["sheets"]], ["Held"])
        self.assertEqual(state["jobs"][0]["state"], "Reserved")

    def test_csv_keeps_labels_as_text_and_money_numeric(self):
        change(self.db, "reserve", dict(JOB, label="=1+1, test"))
        result = reports.csv_bytes(reports.build(snapshot(self.db))["queue"])
        _, row = csv.reader(io.StringIO(result.decode("utf-8-sig")))
        self.assertEqual((row[1], row[-1]), ("'=1+1, test", "1000.00"))


class ServerTests(unittest.TestCase):
    def test_offcut_choice_limits_exposure_if_no_piece_returns(self):
        spec = dict(JOB, material="Foam PVC / 5 mm", part_w=290, part_h=195, qty=3, kerf=2,
                    rotate=True, minutes=35, extras=45, margin=30, quote="611.12")
        with closing(connect(Path(":memory:"))) as db:
            initialize(db)
            demo.seed(db)
            small, full, _ = options(db, spec)
            self.assertEqual((small["charge"], full["charge"]), (17278, 17299))
            self.assertEqual((small["floor"], small["no_return_floor"]), (61112, 87858))
            self.assertEqual(full["recovery"] - small["recovery"], 59979)
            booking = change(db, "reserve", dict(spec, sheet_id=small["sheet"]["id"]))
            change(db, "finish", dict(job_id=booking, actual_min=35, actual_extra=45, sale="611.12", keep=[]))
            self.assertEqual(snapshot(db)["jobs"][0]["profit"], -388)

    def test_desk_exports_and_conflict_response(self):
        with tempfile.TemporaryDirectory() as directory, Desk(Path(directory) / "demo.db", 0, True) as server:
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            try:
                with urlopen(server.url + "/api/desk", timeout=5) as response:
                    state = json.load(response)
                self.assertEqual(len(state["reports"]), 6)
                with urlopen(server.url + "/web/sheet.js", timeout=5) as response:
                    self.assertEqual(response.headers.get_content_type(), "text/javascript")
                    self.assertEqual(response.read(), (Path(__file__).resolve().parents[1] / "web/sheet.js").read_bytes())
                for name, table in state["reports"].items():
                    with urlopen(f"{server.url}/reports/{name}.csv", timeout=5) as response:
                        lines = response.read().decode("utf-8-sig").splitlines()
                    self.assertGreater(len(lines), 1)
                    self.assertEqual(len(lines), 1+len(table["rows"]))
                self.assertTrue(all(row[-1] == 0 for row in state["reports"]["balance"]["rows"]))
                req = Request(server.url + "/api/finish", json.dumps(RESULT).encode(),
                              {"Content-Type": "application/json"})
                with self.assertRaises(HTTPError) as failure:
                    urlopen(req, timeout=5)
                self.assertEqual(failure.exception.code, 409)
                failure.exception.close()
            finally:
                server.shutdown()
                thread.join()
