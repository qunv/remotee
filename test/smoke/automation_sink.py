#!/usr/bin/env python3
import hashlib
import json
import os
import socketserver
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(os.environ.get("SINK_ROOT", "/data"))
ROOT.mkdir(parents=True, exist_ok=True)
EVENTS = ROOT / "events.jsonl"
OBJECTS = ROOT / "objects"
OBJECTS.mkdir(parents=True, exist_ok=True)
EVENT_LOCK = threading.Lock()
REQUEST_COUNTS = {}


def record_event(record):
    with EVENT_LOCK:
        with EVENTS.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(record, separators=(",", ":")) + "\n")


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
        record_event(record)
        with EVENT_LOCK:
            REQUEST_COUNTS[self.path] = REQUEST_COUNTS.get(self.path, 0) + 1
            attempts = REQUEST_COUNTS[self.path]
        if self.path == "/slack-rate-limit" and attempts == 1:
            self.send_response(429)
            self.send_header("Retry-After", "1")
            self.end_headers()
            self.wfile.write(b"rate_limited")
            return
        if self.path == "/slack-rate-limit":
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"ok")
            return
        if self.path.startswith("/bot") and self.path.endswith("/sendMessage"):
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"ok":true,"result":{"message_id":77}}')
            return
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
        record_event(metadata)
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


class SMTPHandler(socketserver.StreamRequestHandler):
    def handle(self):
        self.wfile.write(b"220 automation-sink ESMTP\r\n")
        self.wfile.flush()
        sender = ""
        recipients = []
        while True:
            line = self.rfile.readline()
            if not line:
                return
            command = line.decode("utf-8", "replace").rstrip("\r\n")
            upper = command.upper()
            if upper.startswith("EHLO") or upper.startswith("HELO"):
                self.wfile.write(b"250-automation-sink\r\n250 PIPELINING\r\n")
            elif upper.startswith("MAIL FROM:"):
                sender = command.split(":", 1)[1].strip()
                self.wfile.write(b"250 ok\r\n")
            elif upper.startswith("RCPT TO:"):
                recipients.append(command.split(":", 1)[1].strip())
                self.wfile.write(b"250 ok\r\n")
            elif upper == "DATA":
                self.wfile.write(b"354 end with <CRLF>.<CRLF>\r\n")
                self.wfile.flush()
                lines = []
                while True:
                    data_line = self.rfile.readline()
                    if not data_line or data_line in (b".\r\n", b".\n"):
                        break
                    if data_line.startswith(b".."):
                        data_line = data_line[1:]
                    lines.append(data_line)
                record_event({
                    "method": "SMTP",
                    "from": sender,
                    "recipients": recipients,
                    "body": b"".join(lines).decode("utf-8", "replace"),
                })
                self.wfile.write(b"250 queued\r\n")
            elif upper == "QUIT":
                self.wfile.write(b"221 bye\r\n")
                self.wfile.flush()
                return
            else:
                self.wfile.write(b"250 ok\r\n")
            self.wfile.flush()


class ThreadingSMTPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    http_server = ThreadingHTTPServer(("0.0.0.0", 8080), Handler)
    threading.Thread(target=http_server.serve_forever, daemon=True).start()
    ThreadingSMTPServer(("0.0.0.0", 2525), SMTPHandler).serve_forever()
