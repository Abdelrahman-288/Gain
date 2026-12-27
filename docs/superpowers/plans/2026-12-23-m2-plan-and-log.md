# M2 Implementation Plan: plan & splits, weights plan, log session

**Goal:** choose a split, get an 8-week plan with weights, log sessions by table or pasted notes, and see next time's targets.

**Architecture:** all rules are pure functions in `src/core` (no database, no screen, dates passed in). The main process only validates and stores. Screens load all training data once and compute views with `src/core`.

**Spec:** `docs/design.md` sections 5, 6.1-6.3, 6.6-6.8, 8.

## Decisions
- **Exercise library** lives in code; only custom exercises and learned nicknames are stored.
- **A block** is one validated JSON document: days, exercises, starting sets, light weeks. Sets for any week are calculated from it.
- **Starting sets** come from one question (sets per muscle now), because free text can't be read reliably. Later blocks use logged sets.
- **One session per date.** Any planned session can be logged on any day.
- **One text format** for fast entry and pasted notes, so there is one parser. A blank row means "not done".
- **Next block** starts with one click when the 8 weeks are over, never silently.
- A backup runs after each saved session, because the daily one is made before training is logged.
- Not in M2: sleep in the light-week rule (M3), approving the next week (M4), importing many past sessions (M4), extra sets from scans (M5c).

## Files
| File | Responsibility |
|---|---|
| `src/shared/training.ts` | Types and validation: block, session, pain, custom exercise |
| `src/core/dates.ts` | Local date strings |
| `src/core/exercises.ts` | Library: muscles, slot, equipment, rep range, joints loaded, nicknames |
| `src/core/plan.ts` | `recommendSplit`, `buildBlock`, `setsInWeek`, `muscleSets`, `alternatives`, `moveDay` |
| `src/core/progression.ts` | `nextTarget`, `stalledFor`, `suggestFix`, `warmUp`, `weightsPlan`, `painStatus` |
| `src/core/notes.ts` | `parseSets`, `formatSets`, `matchExercise`, `parseNotes` |
| `src/core/views.ts` | Combines these for one date: today's rows, next session |
| `src/renderer/Plan.tsx`, `Log.tsx`, `BodyMap.tsx`, `NextSession.tsx` | Screens |

## Review focus
1. Ambiguous notes (`3x10 50` or `8x12 12 10`): best guess, visibly marked for checking.
2. Editing or deleting an old session: targets recalculate.
3. A lift with no known weight: say how to find one, never invent it.
4. Equipment or injuries that rule out every exercise for a slot: still a usable plan.
5. Changing split in the middle of a block: logged history kept.
