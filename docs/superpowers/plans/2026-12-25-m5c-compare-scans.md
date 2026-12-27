# M5c: change map, fade, results table, scans in the Coach

Spec: `docs/design.md` 6.2, 6.4 (waist), 7.1, 7.2 (steps 8 and 11), 7.4, 7.5.

## Decisions
- **Limbs are lined up by their centre line**, not by surface matching: a thicker tapered arm would slide along the old one and hide its growth. The torso uses the existing rigid alignment. Nothing is stretched.
- **The map is stricter than the tape.** 1 cm around is 1.6 mm outward. A patch of about 4 cm averages far fewer points than a whole ring, so it needs 1.5 times the noise floor. It will often be grey. The Coach never uses it.
- **Lagging** follows design 7.4 (3 scan days over 12 weeks), which is stricter than the brief's "2+ scans". Judged on the latest 12 weeks, and only while the last scan is under 8 weeks old.
- **Extra sets:** included automatically in a new block, one click in a running one. If a session is full, a muscle that is neither a priority nor lagging gives up a set. Recovery (stalls, poor sleep) and pain come first.
- **Waist rule:** needs a scan newer than the last calorie change, so one scan can't lower calories twice. If weight is already rising slowly, calories stay instead of going up.
- Tape values give the same advice when there are too few scans.

## Files
- `scan/change.ts` (map), `core/growth.ts` (lagging, waist), `core/plan.ts` (`moreSets`), `core/nutrition.ts`, `core/verdict.ts`
- worker job `compare`, api `compareScans`
- `renderer/Compare.tsx`, `Viewer.tsx` (colours, fade), Coach, Checkin, Food, Plan

## Review focus
1. Another arm angle must stay grey. 2. Growth in one place must not leak to another. 3. Advice must not repeat after it was accepted. 4. Locked or missing scan files. 5. Comparing while an import runs.
