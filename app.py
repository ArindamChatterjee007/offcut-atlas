"""Launch the local Offcut Atlas desk with Python and a browser."""

import argparse
from contextlib import closing
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sqlite3
import sys
from urllib.parse import urlsplit
import webbrowser

import demo
from cutting import Conflict, Invalid
import reports
from workshop import connect, dispatch, initialize


ROOT = Path(__file__).resolve().parent
ASSETS = {
    "/": ("index.html", "text/html"),
    "/web/desk.js": ("web/desk.js", "text/javascript"),
    "/web/sheet.js": ("web/sheet.js", "text/javascript"),
    "/web/atlas.css": ("web/atlas.css", "text/css"),
    "/web/mark.svg": ("web/mark.svg", "image/svg+xml"),
    # The desktop replaces the static site's worker transport with same-origin HTTP.
    "/web/connection.js": ("web/local.js", "text/javascript"),
}


class Desk(ThreadingHTTPServer):
    def __init__(self, database: Path, port: int, sample: bool = False):
        self.database = database
        self.sample = sample
        database.parent.mkdir(exist_ok=True, parents=True)
        with closing(connect(database)) as db:
            initialize(db)
            if sample:
                demo.seed(db)
        super().__init__(("127.0.0.1", port), Handler)
        self.url = f"http://127.0.0.1:{self.server_port}"


class Handler(BaseHTTPRequestHandler):
    def send_content(self, body: bytes, mime: str, status: int = 200, filename: str = "") -> None:
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def reply(self, data: dict, status: int = 200) -> None:
        self.send_content(json.dumps(data).encode(), "application/json", status)

    def payload(self) -> dict:
        if self.headers.get_content_type() != "application/json":
            raise Invalid("Expected JSON input.")
        size = self.headers.get("Content-Length", "")
        if not size.isdecimal() or len(size) > 5 or not 1 <= int(size) <= 16384:
            raise Invalid("The form is empty or too large.")
        try:
            result = json.loads(self.rfile.read(int(size)))
        except (ValueError, RecursionError) as exc:
            raise Invalid("The submitted JSON is invalid.") from exc
        if not isinstance(result, dict):
            raise Invalid("Expected a single form.")
        return result

    def handle_desk(self) -> None:
        assert isinstance(self.server, Desk)
        host = self.headers.get("Host", "")
        if (host not in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}")
                or self.headers.get("Origin", f"http://{host}") != f"http://{host}"):
            self.reply({"error": "Use the local workshop address."}, HTTPStatus.FORBIDDEN)
            return
        path = urlsplit(self.path).path
        if self.command == "GET" and path in ASSETS:
            name, mime = ASSETS[path]
            self.send_content((ROOT / name).read_bytes(), mime)
            return
        try:
            with closing(connect(self.server.database)) as db:
                if self.command == "POST" and path in (
                    "/api/preview", "/api/receive", "/api/reserve", "/api/finish", "/api/cancel"
                ):
                    self.reply(dispatch(db, path.split("/")[-1], self.payload(), self.server.sample))
                    return
                if self.command == "GET" and (path == "/api/desk" or path.startswith("/reports/")):
                    state = dispatch(db, "desk", {}, self.server.sample)
                    if path == "/api/desk":
                        self.reply(state)
                        return
                    for key, table in state["reports"].items():
                        if path == f"/reports/{key}.csv":
                            self.send_content(reports.csv_bytes(table), "text/csv", filename=f"atlas-{key}.csv")
                            return
            self.reply({"error": "Page not found."}, HTTPStatus.NOT_FOUND)
        except Conflict as exc:
            self.reply({"error": str(exc)}, HTTPStatus.CONFLICT)
        except Invalid as exc:
            self.reply({"error": str(exc)}, HTTPStatus.BAD_REQUEST)
        except sqlite3.Error as exc:
            self.log_error("Workshop storage error: %s", exc)
            self.reply({"error": "Database operation failed. Check the terminal and refresh before retrying."},
                       HTTPStatus.INTERNAL_SERVER_ERROR)

    do_GET = handle_desk
    do_POST = handle_desk


def main() -> None:
    parser = argparse.ArgumentParser(description="Offcut Atlas | local workshop")
    parser.add_argument("--demo", action="store_true", help="Use a separate, persistent sample workshop.")
    parser.add_argument("--port", type=int, default=8765, help="Local port, or 0 for an available port.")
    parser.add_argument("--open", action="store_true", help="Open the local page in your browser.")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("Choose a port from 0 to 65535.")
    path = ROOT / "data" / ("demo.sqlite3" if args.demo else "workshop.sqlite3")
    with Desk(path, args.port, args.demo) as server:
        print(f"Offcut Atlas: {server.url}  |  {path.name}  |  Ctrl+C to stop", flush=True)
        if args.open and not webbrowser.open(server.url):
            print("Open the address above in a browser.", file=sys.stderr)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nWorkshop stopped.")


if __name__ == "__main__":
    main()
