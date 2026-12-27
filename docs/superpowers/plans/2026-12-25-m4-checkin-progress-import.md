# M4: weekly check-in, progress, photos, reminders, import

Spec: `docs/design.md` (6.7, 6.8, 8, 9, 11). Rules in `src/core`, files and Windows parts in `src/main`, screens in `src/renderer`.

## Decisions
- **Check-in week:** Friday to Sunday is this week, Monday to Thursday is still last week. One check-in per week, kept with the numbers behind its verdict.
- **Photos** are files in `media`, shrunk to 2000 px and re-encoded, which also removes the location. File names are random and files never change, so backups copy each one once.
- **Backups:** photos go to the chosen folder (can be turned off). Deleting a photo also deletes its backup copies, later if the drive is unplugged.
- **Photo outline:** see-through previous photo, live for the laptop camera, after import for phone photos. Nudge with sliders.
- **Reminders** are off until turned on. Only then does Gain stay in the tray, and starting with Windows is a separate choice.
- **Import** never overwrites a day that is already logged. A backup is made first.
- **Excel** files are read by our own small reader: the npm version of SheetJS has known security holes.
- Not here: scan step and scan reminder (M5), password lock (M5a, together with scans), monthly PDF (M6).

## Files
- `shared/progress.ts` types. `core/checkin.ts`, `core/records.ts`, `core/reminders.ts`, `core/importer.ts`, `core/xlsx.ts`, `core/unzip.ts`
- `main/media.ts`, `main/heic.worker.ts`, `main/background.ts` (tray and notifications), migration 4
- `renderer/Checkin.tsx`, `Progress.tsx`, `Photos.tsx`, `Import.tsx`, `Verdict.tsx`

## Review focus
1. Day/month order in dates, and dates without a year.
2. Import over days that already have a session.
3. Restoring a backup from before or after photos were added or deleted.
4. HEIC, rotated and huge photos.
5. A reminder after the laptop was asleep, and never twice a day.
