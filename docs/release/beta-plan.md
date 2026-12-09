# Opt-in beta plan (#40)

## Goals

Confirm on real Macs that scans are accurate, permission behaviour matches the docs, and cleanup never touches anything unexpected, before publishing 0.1.0-beta.1 (see [macos-acceptance.md](macos-acceptance.md)).

## Cohort

- 5–15 volunteers who opt in explicitly (no automatic enrolment), across Apple Silicon and Intel and at least two macOS versions.
- Mix of stacks: JavaScript, iOS/Xcode, Python, Docker, AI models.
- Participants install from a tarball produced by the **Release dry run** workflow (`npm install -g ./developer-storage-analyzer-0.1.0-beta.1.tgz`).

## What participants do

1. `dsa doctor --json` and `dsa scan --redact`, read-only.
2. Explore the dashboard; note anything wrong or confusing.
3. Optional: `dsa clean --dry-run`, then a real cleanup of **low-risk items only**, to the Trash, after reviewing the plan.
4. Report through the bug report template, which asks whether any file changed unexpectedly.

## Privacy

- There is no telemetry: feedback is only what participants choose to paste.
- Templates ask for `--redact` output and remind participants to review it first.
- Nobody is asked to share scan results that contain project names they consider private.

## Support expectations

- Best effort, by the maintainer; response target 3 working days.
- Any report of unexpected data change pauses the beta until it is understood and fixed.

## Exit criteria (gate for publishing)

- [ ] At least 5 participants on at least 2 macOS versions completed steps 1–2
- [ ] Zero reports of unexpected data change
- [ ] All high-severity issues closed
- [ ] Compatibility doc updated with verified rows
- [ ] Maintainer approves publishing (see [release checklist](checklist.md))
