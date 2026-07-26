#!/usr/bin/env bash
set -euo pipefail

host="${SMOKE_HTTP_HOST:-127.0.0.1}"
port="${SMOKE_HTTP_PORT:-8080}"
body_limit="${SERVER_MANAGER_MAX_REQUEST_BODY_BYTES:-301989888}"
header_bytes="${SERVER_MANAGER_MAX_HEADER_BYTES:-65536}"

python3 - <<'PY' "$host" "$port" "$body_limit" "$header_bytes"
import socket
import sys

host, port, body_limit, header_limit = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])

def request(raw: bytes) -> str:
    with socket.create_connection((host, port), timeout=5) as connection:
        connection.sendall(raw)
        data = b""
        while b"\r\n" not in data:
            chunk = connection.recv(4096)
            if not chunk:
                break
            data += chunk
        return data.split(b"\r\n", 1)[0].decode("ascii", "replace")

body_line = request(
    b"POST /api/auth/login HTTP/1.1\r\n"
    + b"Host: localhost\r\nContent-Type: application/json\r\n"
    + f"Content-Length: {body_limit + 1}\r\n".encode()
    + b"Connection: close\r\n\r\n{}"
)
assert " 413 " in body_line, body_line

large_header = b"X-Large: " + b"a" * (header_limit + 8192) + b"\r\n"
header_line = request(
    b"GET /readyz HTTP/1.1\r\nHost: localhost\r\n"
    + large_header
    + b"Connection: close\r\n\r\n"
)
assert " 431 " in header_line, header_line
print(f"HTTP limit smoke passed: body=413 header=431 configured-body={body_limit} configured-header={header_limit}")
PY
