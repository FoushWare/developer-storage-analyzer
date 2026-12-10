# Demo recording configuration (dark-first)

Deterministic setup for product footage. It never uses real-machine scan results.

## Rules

- **Fixture data only.** Build a disposable home with demo projects (for example with `tests/helpers/fixtures.ts`: `createFixture` + `populateStandardFixture`) and pass it with `DSA_HOME_DIR`. Never record a scan of a real home folder.
- **Dark theme and privacy masking** come from the presentation preset, not from changing anyone's settings:

  ```sh
  DSA_HOME_DIR="$FIXTURE/home" DSA_DATA_DIR="$FIXTURE/data" \
    npx developer-storage-analyzer dashboard --presentation --no-open
  ```

  The preset makes the session dark and masks paths (the Privacy button shows "Privacy on" and is locked). Saved settings and the theme stored in the browser are unchanged; a normal `dsa dashboard` looks as before.

- Keep **Scan automatically on launch** on to film the launch scan; the fixture scan takes under a second, so film the progress hero on a larger fixture if needed. Do not fake progress or results.
- 1920×1080, 30 fps, H.264 (yuv420p). Keep clean, caption-free clips for editing.
- Don't film a published npm install: the package is not published.

## Shots that can be filmed with this preset

Launch scan, progressive statistics, recommended selections, deselecting a recommendation, plan review, dry run, Files & folders navigation, Reveal in Finder (macOS only), dark Overview, dark storage map and Projects, cleanup History.

Reference screenshots: `docs/screenshots/dark/`.
