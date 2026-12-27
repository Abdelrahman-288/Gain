# M5b: landmarks, measurements, alignment, noise floor, tape values

Spec: `docs/design.md` 7.2 (steps 8 to 10), 7.3, 7.5. Comparing scans, the change map and the Coach are M5c.

## Decisions
- **One set of places for all scans.** Each place is a share of your height: from the floor for torso and legs, and from the shoulder joint along the arm for arms. Found on the first usable scan. If you move one, every scan is measured again, so scans always compare like with like.
- **Limbs are not aligned by their shape to find a place.** A thicker tapered arm fits an older one by sliding along it, which would hide growth.
- **Tape:** 5 slices within 1 cm either side, averaged by direction, then the convex outline. A gap over 45 degrees gives "couldn't measure".
- **Alignment** uses the torso only and never scales. It is worked out per pair when comparing (M5c), so nothing is stored. Now it already notices when a new scan has front and back swapped compared with your first one.
- **Noise floor** = the starting value, with the weight of 4 measurements, mixed with your own same-day pairs and (from the 4th scan day) the scatter around the trend. Never below 0.5 cm.
- **Older scans** are measured the first time they are open. A rules number makes that happen again when the method improves.
- Slices of your body are not stored outside the encrypted files, only centimetres and where they were taken.

## Files
- `scan/measure.ts`, `scan/align.ts`, `core/noise.ts`, `shared/scan.ts`, migration 6 (`tape`)
- `main/scan.worker.ts` also measures, `main/index.ts`, `store.ts`
- `renderer/Measurements.tsx`, `Viewer.tsx` (rings to drag)

## Review focus
1. Arms at another angle must not look like growth.
2. Left stays left after swapping front and back.
3. Holes, touching thighs, missing hands.
4. Cancelling or closing while all scans are measured again.
5. Locked scans, and scans from 0.5.0 without measurements.
