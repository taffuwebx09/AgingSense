# AgingSense Windows App

## Windows installer
The Windows installer is built by GitHub Actions. Open **Actions → Build AgingSense Windows Installer → Run workflow**. Download the `AgingSense-Windows-Setup` artifact after the workflow succeeds.

## Local architecture
- Electron is a quiet background launcher and bundles its own Node runtime.
- It starts the local Express service bound only to `127.0.0.1:4317).
- The default browser opens the local UI at `http://127.0.0.1:4317`.
- Projection processing runs in the local Node process.
- Master files and generated JSON reports persist under `%LOCALAPPDATA%\AgingSense\data`.
- Use the tray icon → **Exit AgingSense** to stop the background service cleanly.
- Re-launching checks the health endpoint first and avoids starting a second backend.

## Development
`npm install`, `npm run build`, then `npm run desktop:dev`.
