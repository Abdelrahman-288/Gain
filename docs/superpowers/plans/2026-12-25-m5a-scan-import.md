# M5a: scan guide, import, cleaning, 3D viewer, password lock

Spec: `docs/design.md` 7.1, 7.2 (steps 1 to 7), 7.6, 9. Alignment, landmarks, measurements and tape values are M5b.

## Decisions
- **Worker in the main process**, not the window: the files are there, and the simplifier needs no exception in the window's security rules.
- **Shape only.** Colour textures are accepted in the file but not shown.
- **Own readers** for OBJ, PLY and glTF. The three.js ones need a window for textures. USDZ and point-only files are refused, with the export to choose instead.
- **Original is kept** (compressed), so it can be read again with better rules.
- **Up and unit** come from the floor and your height. If no person of about your height is found, Gain asks.
- **Lock:** a random key encrypts photos and scans (AES-256-GCM). The key is stored twice, locked by the password and by the recovery code, in `media/lock.json`, so it travels with the backup. Locked again when the window closes.
- **Scan due** every 4 weeks after the first one: on Coach, in the check-in, and as a reminder.

## Files
- `scan/mesh.ts`, `scan/read.ts`, `scan/clean.ts`, `scan/body.ts` (made-up body), `shared/scan.ts`
- `main/scan.worker.ts`, `main/scans.ts` (run, watch), `main/lock.ts`, `main/media.ts`, migration 5
- `renderer/Scan.tsx`, `Viewer.tsx`, `Lock.tsx`

## Review focus
1. No floor, tilted floor, walls, furniture in the scan.
2. A crash or full disk while files are being locked or unlocked.
3. Restoring onto a new laptop with a locked backup, or an older backup from before the lock.
4. Files still syncing, and files Gain has already offered.
5. Huge files, and cancelling half-way.
