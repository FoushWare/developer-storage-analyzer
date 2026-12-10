# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private vulnerability reporting: **Security → Report a vulnerability** on this repository. Include steps to reproduce, affected version, and impact.

You can expect an acknowledgement within 7 days. Fixes for issues that can delete or expose user data are prioritized over all other work.

## Scope

In scope: anything that could make the tool delete, move or expose data the user did not approve. That includes path escapes, symlink or race issues, plan tampering, command injection, and remote or cross-origin access to the local dashboard.

Out of scope: attacks that require code execution as the same macOS user (such a process can already delete the user's files), and denial of service of the local dashboard by local processes.

## Design references

- [Threat model](docs/security/threat-model.md)
- [Executor review](docs/security/executor-review.md)
- [Dashboard security audit](docs/security/dashboard-audit.md)

## Supported versions

Until 1.0, only the latest release receives security fixes.
