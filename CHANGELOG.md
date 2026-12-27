# Changelog

## 1.0.0 (2026-12-26), milestone 6

- Monthly report in Progress, to save as a PDF: sessions, weight, food, sleep, weekly verdicts, main lifts and records, plus your scan's measurements and the body coloured by what changed.
- Plan explains in one place how Gain decides on weights, sets and food.
- Food mentions creatine next to protein powder, both optional.
- Fixed: printed pages no longer get a dark edge.
- Fixed: the sample data told a slightly different story on Saturdays.

## 0.7.0 (2026-12-25), milestone 5c

- Compare a scan with any earlier one: a body coloured by what grew, grew a little, didn't really change or got smaller, also as a table in words.
- A slider that fades from the earlier scan to the later one.
- The measurement table shows both values and the change for the two scans you picked. A real difference between left and right stands out.
- Muscles that lag behind in your scans are offered 2 extra sets a week, with the reason. A new block includes them.
- If your waist grows but your arms and legs don't, the Coach advises 150 kcal less.
- Coach and the weekly verdict use your scans, or your tape values when there are too few scans.
- Sample data now has three scans.
- Not in this version yet: the monthly report.

## 0.6.0 (2026-12-25), milestone 5b

- Scans are measured like with a tape: neck, shoulders, chest, waist, hips, and left and right upper arm, forearm, thigh and calf. Arms and legs are measured across the limb, however they are held.
- Rings on the 3D body show where. Drag them, or use sliders, to move a place. All scans are then measured again at the same places.
- Each scan day is compared with the one before. A difference that can come from scanning alone reads "No real change". Two scans on the same day teach Gain how exact yours are.
- Volume of the upper arms, chest and belly, thighs and calves as a second signal.
- Tape values for any date, compared only with other tape values.
- A scan that is the wrong way around compared with your first one is turned by itself.
- Progress shows your upper arm next to what to expect in 3 months.
- Scans from 0.5.0 are measured by themselves the first time. If you set a password, that happens after you enter it.
- Not in this version yet: the colour map of what changed, two scans on top of each other, and scans in the Coach's advice.

## 0.5.0 (2026-12-25), milestone 5a

- Body scan: import OBJ, GLB, glTF or PLY files, or ZIPs with one inside. Gain finds the unit and direction, removes the room, stands you up facing forward, and shows you in 3D.
- Every scan is checked: height against your profile, holes, arms or legs touching, and moving during the scan. Each problem comes with what to do about it.
- Choose a scan folder and Gain offers new scans by itself.
- A guide for scanning with an iPhone, with the pose to stand in.
- Optional password that encrypts photos and scans, also in your backup folder, with a recovery code.
- Coach, the check-in and an optional reminder tell you when the next scan is due.
- Scans are backed up together with photos. Sample data now has two scans.
- Fixed: every screen now opens at its top.
- Not in this version yet: measurements, and comparing two scans.

## 0.4.0 (2026-12-25), milestone 4

- Weekly check-in: average weight, photos, the verdict, and next week's plan to approve. Past check-ins keep the numbers behind their verdict.
- Progress photos from files (also iPhone HEIC) or the laptop camera, with the earlier photo see-through on top to line them up.
- Progress: what to expect in 3 months next to your last 12 weeks, a consistency calendar, personal records, and a slider to compare photos.
- Reminders for logging and the Sunday check-in. Off until you turn them on. Gain can start with Windows and stay next to the clock.
- Import old training from notes, Excel or CSV.
- Photos are backed up to your backup folder. You can turn that off.
- A backup after every check-in. Your data from 0.3.0 is backed up, then updated.

## 0.3.0 (2026-12-25), milestone 3

- Coach: names the weakest link of your week (showing up, calories, protein, sets, sleep or progression), what to do about it, and how sure it is.
- Quick entry for weight, sleep and usual meals. A weight that is more than 3 kg off is questioned first.
- Weight chart with the 4-week trend.
- Calorie and protein targets. Calories adjust from your weight trend, at most once every 3 weeks, and only when you click.
- Meals that fit what's left of your calories and budget, and meals from what you have at home.
- 133 foods with a price list, ranked by the cost of 30 g of protein. Add your own foods and meals.
- Week plan with a grocery list and total cost, and a meal-prep mode.
- Foods you avoid are left out, also by group ("dairy", "nuts", "vegetarian").
- A stalled lift together with poor sleep now suggests a light week.
- Sample data: start with `--sample`.
- Fixed: printing the next session from the Coach page no longer adds an empty page.

## 0.2.0 (2026-12-25), milestone 2

- Plan & splits: 4 splits with a suggestion for your days, and an 8-week block that builds up and ends with a light week.
- Your week: drag workouts to other days (or use the keyboard), and swap any exercise.
- Weights plan for main lifts: now, each week, light week, next block and a 3-month estimate.
- Sets per muscle: planned and done, against the 10-20 set zone.
- Log session: quick entry like `62.5x8 8 7`, pasted notes with a check step, "Did it exactly as planned", effort, and adding your own exercises. Unfinished entries survive a crash.
- Next targets and the reason for each, right after saving.
- Suggested fixes when a lift stalls for 3 sessions. You decide.
- Body map for pain: stops weight increases, offers a swap, and tells you when to see a doctor or physiotherapist.
- Next session with warm-up sets, to copy or print.
- A backup after every saved session. Your data from 0.1.0 is backed up, then updated.

## 0.1.0 (2026-12-23), milestone 1

- Setup wizard with 6 steps. Answers are saved as you type and survive a crash.
- My profile: edit any answer later, with save and discard.
- Coach start page showing your targets. The weekly verdict comes in milestone 3.
- Kilograms or pounds. Decimal commas work.
- Daily checked backups to a folder you choose, with a fallback to the laptop.
- Restore from a list or a file. Current data is copied first; wrong or damaged files are refused.
- If the data file is damaged at start, Gain offers the latest good backup and keeps the damaged file.
- Windows installer.
