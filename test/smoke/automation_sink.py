#!/usr/bin/env python3
import hashlib
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(os.environ.get("SINK_ROOT", "/data"))
ROOT.mkdir(parents=True, exist_ok=True)
EVENTS = ROOT / "events.jsonl"
OBJECTS = ROOT / "objects"
OBJECTS.mkdir(parents=True, exist_ok=True)


class Handler(BaseHTTPRequestHandler):
    server_version = "RemoteeAutomationSink/1.0"

    def log_message(self, *_):
        return

    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"healthy")
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        body = self._body()
        record = {
            "method": "POST",
            "path": self.path,
            "apiVersion": self.headers.get("X-Remotee-API-Version", ""),
            "event": self.headers.get("X-Remotee-Event", ""),
            "delivery": self.headers.get("X-Remotee-Delivery", ""),
            "signature": self.headers.get("X-Remotee-Signature", ""),
            "body": body.decode("utf-8", "replace"),
        }
        with EVENTS.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(record, separators=(",", ":")) + "\n")
        self.send_response(204)
        self.end_headers()

    def do_PUT(self):
        body = self._body()
        target = OBJECTS / self.path.lstrip("/")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
        metadata = {
            "method": "PUT",
            "path": self.path,
            "authorization": self.headers.get("Authorization", ""),
            "amzDate": self.headers.get("X-Amz-Date", ""),
            "sha256": hashlib.sha256(body).hexdigest(),
            "bytes": len(body),
        }
        with EVENTS.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(metadata, separators=(",", ":")) + "\n")
        self.send_response(200)
        self.end_headers()

    def do_DELETE(self):
        target = OBJECTS / self.path.lstrip("/")
        try:
            target.unlink()
        except FileNotFoundError:
            pass
        self.send_response(204)
        self.end_headers()

    def _body(self):
        length = int(self.headers.get("Content-Length", "0"))
        return self.rfile.read(length)


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
