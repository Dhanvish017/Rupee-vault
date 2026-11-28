"""Serve the built UI and proxy /api so teammates on the same Wi-Fi can open it.

Why: macOS Application Firewall blocks incoming connections to the Homebrew
`node` binary, so Vite's dev server cannot be reached via the LAN IP even
though it listens on 0.0.0.0. Python is allowed, so this stdlib-only server
serves `dist/` and forwards `/api` to the FastAPI backend on 127.0.0.1:8000.

Run:
    python3 serve_lan.py            # http://<your-LAN-IP>:5173
    python3 serve_lan.py 8080       # custom port

Rebuild the UI after code changes: npm run build
Stop with Ctrl-C.
"""

from __future__ import annotations

import mimetypes
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DIST = Path(__file__).resolve().parent / "dist"
BACKEND = "http://127.0.0.1:8000"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5173

HOP_BY_HOP = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailers", "transfer-encoding", "upgrade", "content-length",
}

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("image/svg+xml", ".svg")


class Handler(BaseHTTPRequestHandler):
    server_version = "ErupeeLAN/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: object) -> None:
        print(f"{self.address_string()} - {fmt % args}", flush=True)

    def _send(self, status: int, body: bytes, headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (headers or {}).items():
            if key.lower() not in HOP_BY_HOP:
                self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _proxy_api(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        headers = {
            k: v for k, v in self.headers.items()
            if k.lower() not in {"host", "origin", "referer", "connection", "content-length"}
        }
        req = urllib.request.Request(
            f"{BACKEND}{self.path}", data=body, headers=headers, method=self.command
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                payload = res.read()
                self._send(res.status, payload, dict(res.headers.items()))
        except urllib.error.HTTPError as exc:
            self._send(exc.code, exc.read(), dict(exc.headers.items()))
        except Exception as exc:  # backend down / refused
            message = f"Backend unavailable: {exc}".encode()
            self._send(502, message, {"Content-Type": "text/plain; charset=utf-8"})

    def _static(self) -> None:
        from urllib.parse import unquote, urlsplit

        raw_path = unquote(urlsplit(self.path).path)
        relative = raw_path.lstrip("/")
        candidate = (DIST / relative).resolve()
        if relative and DIST.resolve() not in candidate.parents:
            self._send(403, b"Forbidden", {"Content-Type": "text/plain"})
            return
        if not candidate.is_file():
            candidate = DIST / "index.html"  # SPA client-side route fallback
        if not candidate.is_file():
            self._send(404, b"dist/ not found - run `npm run build`", {"Content-Type": "text/plain"})
            return
        content = candidate.read_bytes()
        content_type = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
        self._send(200, content, {"Content-Type": f"{content_type}; charset=utf-8"})

    def do_GET(self) -> None:
        self._proxy_api() if self.path.startswith("/api/") else self._static()

    def do_HEAD(self) -> None:
        self.do_GET()

    def do_POST(self) -> None:
        self._proxy_api()

    def do_PUT(self) -> None:
        self._proxy_api()

    def do_PATCH(self) -> None:
        self._proxy_api()

    def do_DELETE(self) -> None:
        self._proxy_api()

    def do_OPTIONS(self) -> None:
        self._proxy_api()


if __name__ == "__main__":
    if not DIST.is_dir():
        raise SystemExit(f"Missing {DIST}. Run `npm run build` first.")
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Serving {DIST} on http://0.0.0.0:{PORT} (API -> {BACKEND})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
