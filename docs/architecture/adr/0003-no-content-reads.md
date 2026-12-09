# ADR-0003: Metadata-only scanning

Status: accepted (2026-12-09)

Scanning uses `readdir` and `lstat` only. Project detection relies on marker _file names_ (package.json, Cargo.toml, lockfiles…). The single exception is reading up to 64 KB of a project root `.gitignore` (opened with `O_NOFOLLOW`) when a rule needs to know whether `dist`/`build`/`vendor` is ignored. Credentials, `.env` files and source files are never opened.
