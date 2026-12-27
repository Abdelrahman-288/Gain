# Gain: design document

Status: **approved** (2026-12-23). All milestones built (version 1.0.0, 2026-12-26). Accuracy on real iPhone scans is still unchecked.

Labels: **[You]** = you decided it. **[My call]** = I decided it; change anything you disagree with.

## 1. What this is and why

You train about 5 days a week and aren't growing. Growth stalls when one of three things is off: progression, food, or sets and recovery. Gain finds the weakest one each week, says so in plain words, and changes the plan to fix it.

**It has succeeded if** you open it after training, finish logging in a couple of minutes, always know next session's weights, and after 3 months can see whether you are growing and why.

**Non-goals:** phone app, cloud account, AI chat (a later idea), medical or posture advice, body-fat estimates.

**It has failed if** logging feels like work, if it shows measurement error as growth, or if it ever loses your data.

## 2. Decisions

| Topic | Decision |
|---|---|
| Weight-gain target | 0.25-0.5% of bodyweight per **week** **[You]** |
| Lagging muscle | No real change over about 12 weeks **while** other areas or bodyweight grew **[You]** |
| Daily input | About 20 seconds: weight, sleep, taps on usual meals. Any field can be skipped **[My call]** |
| Scan app to try first | 3d Scanner App, then Scaniverse. Your test scans decide **[My call]** |
| File transfer | Any folder you choose, so iCloud, OneDrive and cable all work **[My call]** |
| Units, name | kg and cm by default, lb available. "Gain". English **[My call]** |
| Training days, equipment, injuries, food, currency | Entered in the wizard, never built in **[My call]** |

## 3. Approaches considered

**The app**

| Option | For | Against |
|---|---|---|
| **A. Electron + React + TypeScript (chosen)** | Your suggestion. One language throughout, mature 3D support, PDF export built in | About 100 MB installer, more memory |
| B. Tauri (Rust shell) | Small installer | Two languages, for a benefit you'd barely notice |
| C. .NET desktop app | Native Windows feel | Weaker 3D tools, slower to build this interface |

**Measuring the scans**

| Option | For | Against |
|---|---|---|
| **A. Own geometry code in TypeScript (chosen)** | Offline, testable against known shapes, measures the real surface | We write the slicing and alignment ourselves |
| B. Fit a standard body model to the scan | Finds landmarks well | Smooths away the small changes we want to see; restrictive licences |
| C. Bundle Python and Open3D | Ready-made alignment | Large installer and a second runtime that can break |

**Libraries:** node:sqlite, built into Electron (database), three.js (3D), meshoptimizer (simplifying), electron-builder (installer), Vitest and Playwright (tests). Surface distances and the few charts turned out small enough to need no library.

## 4. Structure

```
src/core/      Coaching rules, notes parser, food maths. No screen or database code
src/scan/      Mesh cleaning, alignment, slicing, noise floor. No screen code
src/main/      Database, files, backups, folder watching, reminders
src/renderer/  Screens, the 3D viewer, and the worker that runs src/scan
```

- `core` and `scan` are plain functions (data in, result out), so every rule is testable alone.
- Heavy mesh work runs in a worker thread with progress and a cancel button.
- Screens reach the database only through a small typed set of calls that validate their input. The app blocks all network access.

## 5. Data model

One SQLite file. Weights are stored in kg, lengths in cm, dates as local dates. Lb is display only.

| Group | Tables |
|---|---|
| You | `profile`, `setting`, `daily_log` (weight, sleep) |
| Exercises | `exercise` (type, rep range, weight step, swap group, main or accessory), `exercise_alias`, `exercise_muscle` (direct = 1 set, secondary = 0.5) |
| Plan | `block`, `planned_session`, `planned_exercise`, `plan_change` (what, why, source, approved) |
| Log | `session` (trained, rest or skipped), `set_log` (weight, reps), `exercise_effort`, `pain_report` |
| Food | `food` (nutrition, liked or avoided), `food_price`, `pantry`, `meal`, `meal_item`, `meal_log`, `nutrition_target` (with reason) |
| Weekly | `checkin`, `verdict` (saved with the numbers behind it), `photo` |
| Scans | `scan` (file, quality, measurements), `tape`, and the setting `scanPlaces` (where to measure). The noise floor is worked out from the scans, not stored |

Photos and meshes are files in the data folder, `%APPDATA%\Gain`. The original scan is always kept, so better processing later can re-measure old scans.

## 6. Coaching logic

### 6.1 Progression, per exercise
1. All sets reach the top of the rep range: add the smallest step, aim for the bottom of the range.
2. Within the range: same weight, aim for one more rep.
3. Any set below the range, or "Couldn't finish": keep the weight.
4. **Stalled:** three sessions in a row with no increase in weight, or in total reps at the same weight. Light weeks don't count.

What a stall suggests, first match wins:
- Three or more lifts stalled, or sleep is poor: a light week.
- The muscle is below its set target: one extra set.
- Accessory: swap it. Main lift: keep it, change the rep range for the rest of the block.

### 6.2 Sets and the 8-week block
- Each muscle starts from your current weekly sets. The target zone is 10-20: if you are below 10 it builds up over the block instead of jumping, and it never goes above 20.
- Weeks 1-7 rise by about one set per muscle every two weeks. Week 8 is light: about half the sets at about 90% of the weight.
- A session is capped at your available time (60 minutes is about 20 working sets). Over the cap, muscles you didn't prioritise lose sets first.
- Main lifts stay between blocks. Accessories rotate within their swap group.
- A lagging muscle gets +2 sets a week, at most two muscles at once, never above 20, reviewed after a block.

Split suggestion: 3 days = Full body, 4 = Upper/Lower, 5 = Push/Pull/Legs + Upper/Lower, 6 = Push/Pull/Legs. You can override it.

### 6.3 Weights plan
Uses your own rate of progress over the last 8 weeks. Until that exists, it uses a cautious rate for your experience. The 3-month figure is shown as a range labelled "estimate".

### 6.4 Food
- **Starting calories:** estimated maintenance (Mifflin-St Jeor formula with activity) + 250 kcal.
- **Protein:** 1.8 g/kg by default, adjustable from 1.6 to 2.2.
- **Trend:** the slope of the last 28 days of weigh-ins. Needs at least 8 weigh-ins across 3 weeks; otherwise it says "not enough data".

| Trend per week | Daily change |
|---|---|
| Below 0.1% (flat) or falling | +300 kcal |
| 0.1-0.25% | +150 kcal |
| 0.25-0.5% | No change |
| 0.5-0.75% | -150 kcal |
| Above 0.75% | -300 kcal |

- At most one change every 3 weeks, so the last one has time to show.
- Limits: never below estimated maintenance, never more than 500 kcal above it. Both estimates update from your real data.
- Waist up beyond its noise floor over 6+ weeks while limbs aren't: -150 kcal, and aim for the slow end of the range.
- If you logged too few meals, the advice becomes "log meals this week" or "add a meal like X", not a claim about what you ate.

### 6.5 The weekly verdict
Each link gets a severity: 0 fine, 1 watch, 2 off, 3 badly off, or "not enough data". The highest wins; ties go to the order below.

| Link | Off (2) | Badly off (3) |
|---|---|---|
| 1. Showing up (4 weeks) | Under 80% of planned sessions | Under 60% |
| 2. Calories (weight trend) | 0.1-0.25% a week, or 0.5-0.75% | Flat or falling, or above 0.75% |
| 3. Protein (14 days) | Under 85% of target | Under 70% |
| 4. Sets per muscle (done vs this week's plan, 4 weeks) | A priority muscle under 80% | Two or more muscles under 60% |
| 5. Sleep (14 nights) | Under 7 hours | Under 6 hours |
| 6. Progression | A third of main lifts stalled | Two thirds stalled |

Progression is last because it is usually the *result* of the others. If it is the only problem, the fix is in training itself. Severity 1 means close to a limit. Every verdict shows its numbers and how sure it is. If all is fine, it says to keep going.

### 6.6 Pain
Reporting pain on the body map stops weight increases for exercises that load that area and offers a swap. The same area for 2+ weeks, or 7/10 or worse, shows "see a doctor or physiotherapist". The app never names a condition.

### 6.7 Notes parser

| You type | Read as |
|---|---|
| `bench 62.5x8 8 7` | 62.5 kg for 8, 8, 7 |
| `squat 80x8, 85x6` | 80 for 8, then 85 for 6 |
| `row 3x10 50` or `3x10@50` | 3 sets of 10 at 50 kg |
| `pullups bw 10 8 6` | Bodyweight for 10, 8, 6 |
| `62,5` / `135lb` | 62.5 / converted to kg |

Names match by saved nicknames, then by similar spelling. Anything uncertain is highlighted. **Nothing is saved until you confirm**, and each correction becomes a nickname. Your real notes will be added as test cases.

### 6.8 Smaller rules
- **Warm-up, first heavy lift:** empty bar x10, then 50% x5, 70% x3, 85% x1, rounded to weights your gym has. Steps too close together are dropped.
- **Expected pace:** a cautious range based on training years, for example "+1 cm arms in about 3 months". Shown as an estimate, never a promise.
- **Meals:** suggestions leave out avoided foods, fit the calories and protein left today and the weekly budget, and rank by foods you like, then cost. "Cook from what you have" ranks by fewest missing ingredients. The grocery list is the planned meals minus your pantry, rounded up to pack sizes.
- **History import:** Excel/CSV columns are matched by you once, then shown in the same confirm step as pasted notes.
- **Supplements:** only creatine and protein powder, always marked optional.

## 7. Scan pipeline

### 7.1 A limit you should know first
A **1 cm** gain in arm circumference moves the skin outward by only about **1.6 mm**, which is smaller than a phone scan's error at any single point. So:
- **Circumferences are the main evidence.** They average many points around the limb.
- **The change map is supporting evidence.** It averages small patches, and will probably be mostly grey ("no real change") for the first months. That is honest, not broken.
- The Coach acts on measurements, never on map colours.

### 7.2 Steps
1. **Find.** Check your chosen folder every 30 seconds. Wait until the file is fully synced, skip files already seen, then offer to import. Accepts OBJ, GLB, glTF, PLY, and ZIPs containing them. A PLY with points but no surface (such as a Gaussian splat) is refused with the right export setting to use.
2. **Units and up-axis.** Try fixed options only (m, cm, mm, inches; X, Y or Z up) and pick the one closest to your height. Ask you if unclear. A scan is never stretched to fit.
3. **Clean.** Find the floor and cut just above it, keep the body, drop loose pieces.
4. **Quality.** Check holes, missing limbs, arms touching the body and doubled surfaces from movement. Result: good, usable with warnings, or poor.
5. **Scale check.** Warn if height is more than 2% off your profile.
6. **Simplify.** About 150,000 triangles for viewing and comparing. Measurements use the detailed cleaned mesh.
7. **Stand and face forward.** Up from the floor, sideways from body width, front from the feet. One click to flip if wrong.
8. **Align.** Rigid ICP on torso and hips, ignoring the worst-matching points. For the map, each arm and leg section is then also aligned rigidly by itself, because a slightly different arm angle would otherwise look like growth. No scaling at any point.
9. **Landmarks.** Found from the body's shape: where arms leave the torso, where legs join, narrowest neck, widest hips. You drag to correct them on the first scan. Later scans reuse the same relative positions.
10. **Measure.** Slice perpendicular to the limb's own axis, take the outer contour, and wrap it like a tape (convex outline). Use the median of 5 slices within 1 cm either side. Small gaps are bridged; large ones give "couldn't measure". Volume adds up slice areas along the region.
11. **Compare.** Build the results table and change map against any scan you pick.

### 7.3 Noise floor
- Starts at **1.0 cm** for arms, forearms, calves and neck, and **1.5 cm** for shoulders, chest, waist, hips and thighs.
- Same-day scan pairs adjust it per area. One pair is weak evidence, so it moves gradually and never goes below 0.5 cm.
- From the fourth scan, scatter around your trend line also counts. The trend itself doesn't, so real growth isn't mistaken for noise.
- Any change under the floor reads "no real change". Left/right differences follow the same rule.
- Two scans on each scan day are recommended; the app averages them.

### 7.4 Lagging rule
A muscle area lags when **all** are true:
- at least 3 usable scans across at least 12 weeks,
- its change is below its noise floor,
- another area grew beyond its floor, or bodyweight rose at least 1.5% in that time.

If nothing grew, the Coach looks at food and sleep, not extra sets. Areas map to muscles: upper arm to biceps and triceps, chest to chest and back, thigh to quads and hamstrings, calf to calves, shoulders to side delts.

### 7.5 Manual fallback
Tape values can be entered for any date. Tape is compared only with tape, and scan only with scan, because the two methods differ.

### 7.6 Always shown on this screen
"Accurate to roughly ±1 cm. Shows size and shape only, not muscle versus fat. Trust the trend over 2-3 scans."

## 8. Screens

| Screen | Main content |
|---|---|
| Setup wizard | 6 steps, saved as you go, editable later in My profile |
| Coach | Verdict and fix, 5 tiles, today's workout, 20-second daily entry, next scan date |
| Plan & splits | Split choice, calendar you rearrange (drag or keyboard), weights plan, sets per muscle with reasons |
| Log session | Pre-filled table, paste box, "exactly as planned", effort, pain map, next targets, print/copy |
| Weekly check-in | Weight, photos, scan if due, verdict, approve next week |
| Progress | Expected pace, consistency, records, photo slider, monthly PDF |
| Body scan | Guide, import, viewer, landmarks, results table, change map, scan fade slider, history |
| Food & budget | Targets, meals, prices ranked by cost per 30 g protein, pantry, groceries, meal prep |
| Settings | Reminders, units, backup and restore, import, scan folder, password |

**Look:** dark, lime for progress, orange for lagging. Colour is never the only signal; a label or icon always goes with it.

**Two details to know**
- **Photo outline:** a live outline only works when the laptop's camera takes the photo. For iPhone photos, the app overlays the previous one after import and lets you nudge it into line. Both are supported. iPhone HEIC photos are converted on import.
- **Food list:** ships with about 150 common foods using public-domain USDA nutrition data, all editable. Prices start empty. I'll adjust the list to your country.

## 9. Data safety and privacy

- **Crashes:** every change is a database transaction. A half-typed session is saved as a draft as you type.
- **Backups:** daily and after each check-in, to your folder. Keeps 14 daily and 12 monthly copies. Each is checked by opening it. Restoring first saves a copy of the current data.
- **Updates:** numbered migrations, with an automatic backup before each.
- **Password (optional):** actually encrypts scan and photo files instead of just hiding the screen. You get a recovery code; **if you lose both, those files can't be recovered.** Measurements in centimetres stay readable so the Coach can use them.
- **Cloud folders:** if the backup folder looks like OneDrive or iCloud, the app warns you and offers to leave out scans and photos.
- **Reminders:** the app must be running, so it can start with Windows and sit in the tray. This is off until you turn it on.
- **Installer:** not code-signed (certificates cost money), so Windows will show an "unknown publisher" warning.

## 10. Testing

- **Coaching:** every rule in section 6 at, just under and just over its limits.
- **Parser:** the table above, your real notes and messy input.
- **Scan pipeline:** cylinders, tapered limbs and a simple body with known sizes.
  - Circumference within 2 mm on clean shapes and 5 mm with added scan-like noise.
  - Every unit and axis combination detected.
  - A rotated, shifted copy aligns back within 1 mm.
  - A changed arm angle alone gives no "growth".
  - +0.5 cm reads "no real change"; +2 cm reads "grew".
- **Data:** backup and restore, migrations, and killing the app mid-save.
- **Whole app:** automated click-through of every screen with 16 weeks of sample data and two synthetic scans. Sample data lives in a separate database, never mixed with yours.

These targets cover the maths only. Real accuracy depends on your scans, and the app reports your own noise floor.

## 11. Milestones

| | You can... | I need from you |
|---|---|---|
| **M1** | Install and open it, complete the wizard, back up and restore | - |
| **M2** | Pick a split, see the plan, log and paste sessions, get next targets | 3-5 real workout notes |
| **M3** | Get a verdict, track weight, use food and budget | Country, currency, foods you avoid |
| **M4** | Do the Sunday check-in, compare photos, get reminders, import history | Any old log, if you have one |
| **M5a** | Import a scan, see it cleaned and checked in 3D | 2 same-day scans, iPhone model |
| **M5b** | Get measurements and your noise floor | A few tape measurements from the same day |
| **M5c** | See the change map, with scans feeding the Coach | A later scan, if ready |
| **M6** | Use the final installer and monthly PDF | Your final feedback |

After each milestone I run the app, go through every screen, and tell you what I checked and what I couldn't. README and CHANGELOG are kept up to date throughout.

## 12. Risks

| Risk | What we do |
|---|---|
| Scans too noisy to show growth | Test your real scans early. Tape entry gives the same Coach features |
| Scan app changes its free exports | Several formats and apps supported; the guide shows the date it was checked |
| Landmarks land in the wrong place | You can drag them, and positions are reused |
| Loose shorts or breathing change the torso | Guide asks for the same tight shorts and a relaxed breath out. Higher noise floor for the torso |
| Rules don't suit you | Every suggestion shows its reason, and you approve plan changes |
| Too little data logged | The app says "not enough data" instead of guessing |

## 13. Later ideas (not being built)

Optional AI chat coach.
