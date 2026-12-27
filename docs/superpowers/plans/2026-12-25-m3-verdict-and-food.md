# M3 Implementation Plan: weekly verdict, bodyweight, food & budget

**Goal:** Coach names the weakest link and the fix; weight and sleep take seconds to enter; food has targets, meals, prices and a grocery list.

**Architecture:** same as M2. Rules are pure functions in `src/core`; the main process validates and stores; screens compute from one loaded state.

**Spec:** `docs/design.md` sections 6.4, 6.5, 6.8, 8.

## Decisions
- **A calorie change is a suggestion with one button**, like every other plan change. At most one every 3 weeks, because the trend only uses weigh-ins since the last change.
- **Maintenance** starts from the formula. With 14 fully logged food days (or 3 weeks on one target) it comes from what really happened.
- **Eating below target:** if the food log shows that, the fix is "reach the target", not a higher target.
- **A day counts for protein** when you tick "That's all I ate" or logged as many meals as you normally eat. Half-logged days would look like low protein.
- **Nutrition per 100 g:** calories and protein only, because only those have targets. Values are typical ones and can be edited.
- **Avoided foods** match by name and by group ("dairy", "nuts", "pork"). Words the app can't match are shown, never ignored silently.
- **Pantry** goes down when a meal is logged and up with "I bought these", otherwise "cook from what you have" is wrong within a day.
- **Sample data:** `Gain.exe --sample` opens a separate copy with 16 weeks of made-up data.
- Not in M3: saved weekly verdicts and approving the week (M4), waist and scans in the verdict (M5c), scan-due date (M5a).

## Files
| File | Responsibility |
|---|---|
| `src/shared/food.ts` | Types and validation: day, food, meal, meal log, target, week plan |
| `src/core/nutrition.ts` | Trend, maintenance, targets, calorie advice, intake averages |
| `src/core/verdict.ts` | The six links and the verdict |
| `src/core/foods.ts` | Food list, built-in meals, avoided and liked matching |
| `src/core/meals.ts` | Cost, ranking, suggestions, pantry, week plan, grocery list |
| `src/main/store.ts`, `db.ts` | Migration 3 and storage |
| `src/main/sample.ts` | Sample data |
| `src/renderer/Coach.tsx`, `Food.tsx`, `WeightChart.tsx` | Screens |

## Review focus
1. Allergy words in many forms ("no nuts", "lactose", "I don't eat pork"): never suggested.
2. Too little data: says so, never guesses.
3. One mistyped weight (7.8 or 780): refused or asked about, not averaged in.
4. No prices entered yet: everything still works, costs say "no price".
5. A calorie change just made: no second one straight after.
