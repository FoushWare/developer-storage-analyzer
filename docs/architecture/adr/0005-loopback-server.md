# ADR-0005: Loopback dashboard server security

Status: accepted (2026-12-09)

The dashboard server binds to `127.0.0.1` only. The CLI opens `http://127.0.0.1:<port>/auth/<one-time-token>`; the server exchanges the token for an HttpOnly, SameSite=Strict session cookie and redirects to `/`. Every `/api` request needs the cookie **and** an `X-DSA-CSRF` header whose value is only readable by same-origin script (`/api/session`). Host must be `127.0.0.1:<port>` or `localhost:<port>` (DNS rebinding), Origin—when present—must match. No CORS headers are emitted. A strict CSP blocks external resources. Request bodies are capped at 256 KB.
