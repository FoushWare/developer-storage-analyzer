# Dashboard guide

The dashboard is a local web UI served by the CLI. It uses the same scan, safety and cleanup engines as the command line.

## Starting it

```sh
npx developer-storage-analyzer          # interactive terminal: opens the dashboard
npx developer-storage-analyzer dashboard --port 4874 --no-open
```

The CLI prints a one-time launch link (`http://127.0.0.1:<port>/auth/<token>`). Opening it starts a browser session; the link cannot be reused. Press Ctrl+C in the terminal to stop the server. If the port is busy, the next ten ports are tried, then a random free port.

## Pages

| Page     | What it does                                                                                                                                                          |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview | Disk capacity, estimated reclaimable space, storage by category (chart with table view), risk distribution, largest items, recent cleanups                            |
| Scan     | Choose roots and categories, start or cancel a scan, live progress, warnings and per-scanner status                                                                   |
| Explorer | Search, filter by category/risk/size, sort, group, treemap view, item details and Reveal in Finder (macOS)                                                            |
| Projects | Detected projects with their artifacts and reclaimable size                                                                                                           |
| Cleanup  | Review selection, choose Trash or permanent deletion, build an immutable plan, acknowledge high-risk and permanent actions, dry run, confirm and see per-item results |
| History  | Past scans and cleanups, export as JSON, clear history                                                                                                                |
| Settings | Scan roots, exclusions, disabled scanners, concurrency, theme, retention, default cleanup mode                                                                        |

![Overview](../screenshots/overview-light.png)

## Size terms

- **Allocated size**: disk blocks actually used, each hard-linked file counted once.
- **Logical size**: the sum of file lengths.
- **Estimated reclaimable**: allocated blocks of files with a single link. Files shared through hard links (for example the pnpm store) are not counted because deleting one link frees nothing.

## Security model

- Binds to `127.0.0.1` only. Requests with any other `Host` header are rejected (DNS rebinding defence).
- Session cookie is `HttpOnly; SameSite=Strict` and is issued only through the one-time launch link.
- Every API call needs the `X-DSA-CSRF` header; foreign `Origin` and cross-site `Sec-Fetch-Site` requests are rejected.
- Strict Content Security Policy, no CORS, no external network requests, no telemetry.
- Reveal in Finder only accepts paths from the latest scan and runs `/usr/bin/open -R` without a shell.

See [threat model](../security/threat-model.md) for details.

## Accessibility

Light and dark themes, a skip link, keyboard-reachable navigation, labelled form controls, risk shown with icon and text (never colour alone), a table alternative for every chart, and reduced-motion support.
