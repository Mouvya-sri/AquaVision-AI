# AquaSentinel cleanup and enhancement update

## Working project selected
This package is based on `aquasentinel-work`, the project folder containing the current React/Vite frontend, Express backend, SQLite database, and image-processing service.

## Enhancement changes made
- Reduced the default Balanced preset's red-channel compensation and white-balance strength to reduce the risk of excessive pink/purple color shifts.
- Slightly reduced saturation and dehaze strength for a more restrained, natural-looking default result.
- Increased the default sharpening control modestly and adjusted the local multi-scale edge-recovery gains conservatively.
- Kept the original upload unchanged; enhancement continues to write a separate output file.
- Did not change unrelated application features or database schema.

These are conservative algorithm-parameter adjustments, not a claim that all underwater images will become perfectly sharp. Blur that has removed source detail cannot be fully reversed without inventing detail.

## Cleanup performed in this delivery
Excluded from this clean package:
- `node_modules/` folders: generated dependencies; reinstall from package manifests.
- `dist/`: generated frontend build output.
- Duplicate Phase 1 snapshots and nested project ZIP archives from the parent upload.
- `backend/.env`: local environment file may contain credentials or secrets; recreate it locally from the provided `.env.example`.

Preserved:
- Frontend and backend source files.
- `package.json` and lockfiles.
- SQLite database and its accompanying WAL/SHM files.
- Existing uploaded original and enhanced media files.
- Tests and project documentation.
- Windows startup launcher.

## Verification performed in this environment
- All 15 backend JavaScript source files passed `node --check`.
- Automated backend tests could not run because the uploaded dependency install did not contain a compatible Linux `sharp` native runtime.
- The Vite production build could not be verified because the frontend dependency installation was incomplete in this environment.
- Therefore, image-processing output and full browser integration still need to be verified on the target Windows machine after installing dependencies.

## Run on Windows
1. Install Node.js 24 or newer.
2. In the project folder, create `backend\.env` by copying `.env.example`.
3. Set a strong `SESSION_SECRET` in `backend\.env`.
4. Open a terminal in this folder and run `npm install`.
5. Open a second terminal in `backend` and run `npm install`.
6. Run `start-aquasentinel.bat`, or start the API and frontend with the commands in `README.md`.

Keep the original uploaded ZIP as a backup until the cleaned copy has been tested successfully.
