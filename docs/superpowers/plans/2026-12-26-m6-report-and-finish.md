# M6: monthly report, polish, installer, final review

**Goal:** a monthly PDF report with the scan change map and measurement table, then a finished 1.0.0.

**Spec:** `docs/design.md` (sections 7, 8, 10, 11) and the original brief.

**Approach:** the report is one React component. It is shown on Progress as a white page, and Electron's own PDF export prints exactly that page. No PDF library.

## Decisions

- **Months:** the last 12 with data. In the first week of a month the finished one is chosen, after that the current one ("so far").
- **No hindsight:** everything is worked out as it stood on the last day of that month.
- **Scan:** the month's last usable scan, against the last one before that month. If there is none before it, against an earlier one in the same month.
- **Map:** four sides, legend and the same thing in words, because a print can be black and white.
- **Locked:** measurements stay, the map is left out, and the report says so.
- **Privacy:** the PDF is an ordinary file wherever the user saves it. Say that before saving, and warn if the folder syncs online.
- Meal logs are loaded for 400 days instead of 60, or older months would show no food.

## Review focus

- A month without scan, food or training: each part says so, with no zeros posing as results.
- The first of a month, or a month with one weigh-in: no "change" from too little data.
- Scan comparison fails or is stopped: the report can still be saved.
- The PDF is open in another program while saving: a plain message.
- Pounds.

## Tasks

- [x] **1. `src/core/report.ts`**: `reportMonths(state, today)`, `monthReport(state, month, today)`. `records.ts`: `betterSet`, `dayStates` shared with the calendar. Tests in `tests/report.test.ts`.
- [x] **2. Pictures**: `src/renderer/bodyPictures.ts`: `bodyPictures(shape, colours, heightCm) → string[]`.
- [x] **3. Screen**: `src/renderer/Report.tsx` on Progress. `Legend` and `MapWords` shared with Body scan.
- [x] **4. Saving**: `saveReport(month) → { path, cloud } | null`.
- [x] **5. App test**: save the PDF, check its text, page count and pictures. Locked, pounds, empty month.
- [x] **6. Polish**: look at every screen at two sizes and fix what's off.
- [x] **7. Final review**: go through the brief line by line, then all tests, installer 1.0.0, README, CHANGELOG, design.
