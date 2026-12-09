# Dashboard security and privacy audit (#35)

Date: 2026-12-09 · Scope: `packages/server`, `apps/dashboard`, CLI network behaviour · Method: threat-model review plus automated attack tests. This is a self-audit by the implementer, not an independent penetration test.

## Threats and results

| #   | Threat                                              | Control                                                                                                                                                | Evidence                                                                                                                                                   | Result |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Another machine reaches the API                     | Binds `127.0.0.1` only                                                                                                                                 | `server.test.ts` "binds to loopback only"                                                                                                                  | Pass   |
| 2   | DNS rebinding (evil.example resolving to 127.0.0.1) | `Host` must be `127.0.0.1:<port>` or `localhost:<port>`, else 421                                                                                      | `server.test.ts` foreign Host cases; E2E API security test                                                                                                 | Pass   |
| 3   | A web page you visit triggers cleanup (CSRF)        | `SameSite=Strict` cookie, required `X-DSA-CSRF` header (forces CORS preflight, never approved), `Origin` and `Sec-Fetch-Site` checks, JSON-only bodies | `server.test.ts` "cross-origin pages cannot trigger scans or cleanup", CSRF and Origin tests                                                               | Pass   |
| 4   | Launch link reuse or leak                           | Single-use token, exchanged for a cookie and redirected away; `Referrer-Policy: no-referrer`                                                           | `server.test.ts` single-use test                                                                                                                           | Pass   |
| 5   | Session theft by script                             | `HttpOnly` cookie, strict CSP (`script-src 'self'`, no inline script), no third-party content                                                          | E2E privacy test checks `document.cookie` and cookie flags                                                                                                 | Pass   |
| 6   | Clickjacking                                        | `frame-ancestors 'none'`, `X-Frame-Options: DENY`                                                                                                      | header assertions                                                                                                                                          | Pass   |
| 7   | Reading arbitrary files through static serving      | `..`, NUL and encoded traversal rejected; only files under the assets dir                                                                              | `server.test.ts` static traversal test                                                                                                                     | Pass   |
| 8   | Using "Reveal in Finder" to probe paths             | Only paths from the latest scan; macOS only; `execFile('/usr/bin/open', ['-R', path])`                                                                 | `server.test.ts` reveal test                                                                                                                               | Pass   |
| 9   | Oversized or malformed input                        | 256 KB body cap (413), 415 for non-JSON, Zod validation (400), rate limit (429)                                                                        | `server.test.ts` body tests                                                                                                                                | Pass   |
| 10  | Error messages leak paths or stacks                 | Generic 500 message; Zod messages capped                                                                                                               | `server.test.ts` leak test                                                                                                                                 | Pass   |
| 11  | Replay or tampering of a cleanup plan               | Hash-bound, 15-minute TTL, executed-plan set, re-validation at execution                                                                               | `cleanup.test.ts`, `filesystem-adversarial.test.ts`                                                                                                        | Pass   |
| 12  | Telemetry or hidden network calls (CLI)             | No network code                                                                                                                                        | `privacy.test.ts` intercepts TCP, UDP and `fetch` while running scan, report, doctor and clean dry-run, with a control test proving the interception works | Pass   |
| 13  | Telemetry or external assets (dashboard)            | All assets bundled; CSP `connect-src 'self'`                                                                                                           | E2E "privacy" test records every browser request across all pages                                                                                          | Pass   |

## Privacy claims, verified

- No telemetry, analytics, crash reporting or update checks (threats 12 and 13).
- No file contents are read except the small metadata files listed in ADR-0003 and ADR-0007.
- Scan results and history stay in the local data directory (mode 0700, files 0600).
- `--redact` replaces your home path with `~` in CLI output and reports.

## Residual risks

- **Local processes running as you** can read the launch URL from the terminal or connect to the port. A local attacker with your user account can already delete your files, so this is out of scope, but it is the reason the port is loopback-only and the token single-use.
- **Browser extensions** with access to `127.0.0.1` pages can act inside the dashboard. Use a browser profile you trust.
- `style-src 'unsafe-inline'` is allowed because the chart library sets inline styles. Scripts remain `'self'` only.
- Not yet tested on real macOS hardware (#34).

No high-severity findings remain open.
