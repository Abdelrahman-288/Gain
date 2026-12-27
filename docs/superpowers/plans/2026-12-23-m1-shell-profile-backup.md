# M1 Implementation Plan: shell, profile wizard, database, backup

**Goal:** an installable Gain app with a 6-step setup wizard, a safe local database, and backup and restore.

**Architecture:** Electron main process owns SQLite and files. The sandboxed React window talks to it through one typed, validated API. The wizard and "My profile" are the same form working on an autosaved draft.

**Spec:** `docs/design.md` (sections 2, 4, 5, 8, 9, 10, 11). Built directly in the main session; the user approved starting M1.

## Global constraints
- Fully offline: every non-local request is blocked.
- Weights stored in kg, dates as local `YYYY-MM-DD`; lb is display only.
- Backups: 14 daily + 12 monthly, each verified by opening. Restore first saves the current data. Migration first makes a backup.
- Dark theme, lime for progress, orange for warnings; colour never the only signal; every input has a label.
- Unbuilt screens are visibly marked as coming later.

## Changes from the design
- `node:sqlite` (built into Electron) replaces better-sqlite3: no native module to rebuild.
- The profile is one validated JSON document in the `profile` table, so an unfinished draft and a finished profile share one shape.
- With no backup folder chosen, or the USB drive unplugged, backups go to the app's data folder and the app says so.

## Review focus
1. Backup folder missing (USB unplugged): still back up locally and say so.
2. Restoring a file that isn't a Gain backup, is damaged, or is from a newer version: refuse, current data untouched.
3. Database damaged at start: keep the damaged file, offer the latest backup.
4. App killed in the middle of the wizard: reopen at the same step with the same answers.
5. Decimal comma (`72,5`) and lb input: read correctly, no drift after saving.

## Tasks

### 1. Shared types and validation: `src/shared/profile.ts`, `src/shared/units.ts`
- `profileSchema` (zod) with one sub-schema per step: `about, goal, history, gym, injuries, food`; types `Profile`, `Draft = { step: number; data: ... }`.
- `parseNumber(text): number | null` accepts comma or point. `toDisplay(kg, unit)`, `toKg(value, unit)`.
- Tests: `72,5` is 72.5; 135 lb survives save and display as 135; limits reject height 20 and an empty training week.

### 2. Database: `src/main/db.ts`
- `openDb(path, { migrations?, beforeMigrate? }): DatabaseSync`, WAL, `synchronous=FULL`, `application_id` set.
- `checkDb(path): void` throws a plain-language error for not-Gain, damaged or newer files.
- `src/main/store.ts`: `getProfile, saveProfile, getDraft, saveDraft, getSettings, saveSettings`.
- Tests: fresh open; reopening keeps data; failed migration rolls back; backup hook runs before migrating existing data only.

### 3. Backup: `src/main/backup.ts`
- `backupTo(db, dir, now): string` (temporary file, verify, rename), `prune(names): string[]` (names to delete), `runBackup(db, chosen, local, now)`, `listBackups(dirs)`, `restoreFile(source, dbPath)`.
- Tests: round trip; retention over 400 days; unknown files never deleted; review focus 1 and 2.

### 4. Main process and preload: `src/main/index.ts`, `src/preload/index.ts`, `src/shared/api.ts`
- One instance, sandbox, network block, validated calls, startup recovery (review focus 3), daily and hourly backup check.

### 5. Screens: `src/renderer/`
- App shell, `ProfileForm` (wizard and edit), Coach start page, Settings (units, backup, restore).

### 6. End to end: `e2e/app.spec.ts`
- Complete the wizard; kill mid-wizard and resume (4); edit profile; change units; choose folder, back up, change, restore; damaged database (3); keyboard-only step; network blocked. Screenshots reviewed by eye.

### 7. Installer, `README.md`, `CHANGELOG.md`
- `npm run dist` makes the installer; the packaged app is launched and checked.
