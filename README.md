# Gain

A private muscle-building coach for one person, on one Windows laptop. Works fully offline: no account, no tracking.

**Version 1.0.0.** It finds your weakest link each week (training, food, or sets and recovery) and says what to change. The design is in [docs/design.md](docs/design.md).

## Install

1. Run `dist\Gain-Setup-1.0.0.exe`.
2. Windows may say "unknown publisher", because the installer isn't signed. Choose **More info**, then **Run anyway**.
3. Open Gain from the Start menu and answer the 6 setup steps. Answers are kept as you type, so you can stop at any point.

## Your first week

1. **Coach**, then **Choose your plan**. Pick a split and get 8 weeks of training.
2. Before the gym: **Copy for my phone** or **Print**.
3. After the gym: **Log session**. Type sets like `62.5x8 8 7`, paste your notes, or press **Did it exactly as planned**.
4. The first time you do an exercise, Gain asks you to find the weight. From then on it sets your target.

You can write sets in these ways. Unclear ones are marked for you to check, and nothing is saved before you confirm.

| You type | Read as |
|---|---|
| `bench 62.5x8 8 7` | 62.5 for 8, 8 and 7 reps |
| `squat 80x8, 85x6` | 80 for 8, then 85 for 6 |
| `row 3x10 50` or `3x10@50` | 3 sets of 10 at 50 |
| `pullups bw 10 8 6` | Bodyweight for 10, 8 and 6 |
| `135lb x 8` | Converted to your unit |

Dumbbell weights are per hand.

## Each day, about 20 seconds

On **Coach**: type your morning weight and sleep, and click the usual meals you ate. Skip what you don't know. After about 3 weeks of weigh-ins, Coach can tell you if you eat enough, and offers a new calorie target. Nothing changes until you click it.

## Each Sunday, about 5 minutes

**Weekly check-in** goes through your average weight, photos, the verdict, and next week's plan. You can do it from Friday, and until Thursday if you forget.

**Photos:** choose files from your iPhone (HEIC works) or use the laptop camera with its 10-second timer. The earlier photo lies see-through on top, so you can match your pose or move the new photo into line. Location details are removed. Compare two dates in **Progress**.

## Monthly report

**Progress**, **Monthly report**: pick one of the last 12 months, press **Show report**, then **Save as PDF**. With two scans it includes the body coloured by what changed, which takes a few seconds. The PDF is an ordinary file without a password, so choose a private folder.

## Reminders

In Settings, all off at first. With one on, Gain keeps running next to the clock when you close its window. To quit it, right-click its icon there. Turn on **Start Gain with Windows** too, or reminders only come on days you've opened Gain.

## Import old training

Settings, **Import past training**. Days you already logged are never changed, and a backup is made first.

- **Notes:** each day starts with a line that has its date, like `3 March` or `3/3/2025 Push`.
- **Excel or CSV:** `.xlsx`, `.csv`, `.tsv`. The first row must be the column names. You check which column is which and match each exercise once.
- Lines that can't be read are listed, not guessed.

## Food & budget

- **Foods & prices:** fill in what a pack costs in your shop. The cheapest protein comes first. "At home" is what you have in the kitchen.
- **Meals:** mark what you eat often as **Usual**, or add your own.
- **This week:** plan 7 days, with or without meal prep, and get a grocery list. **I bought these** adds it to what you have at home. Eating a meal takes it off again.
- **Foods you avoid** (My profile) are left out everywhere. If you have an allergy, always check the label: Gain only knows the usual ingredients.
- Calories and protein are typical values. Use **Edit** to copy the label of what you buy.

## Try it with sample data

This opens Gain with 16 weeks of made-up data, in its own folder. It never touches yours.

```powershell
& "$env:LOCALAPPDATA\Programs\Gain\Gain.exe" --sample
```

## Your data

- Everything is in `%APPDATA%\Gain`. The database is `gain.db`, photos and scans are in `media`. Sample data is in `%APPDATA%\Gain-sample`, and you can delete that folder.
- Uninstalling Gain leaves this folder in place.

## Password for photos and scans

Optional, in Settings. It encrypts the files themselves, on this laptop and in your backup folder. They stay open until you close Gain.

- You get a recovery code. Write it down. **If you lose both the password and the code, those photos and scans can't be recovered.**
- Weights, food, training and the measurements from scans and tape are not encrypted.
- If your backup folder syncs online, your cloud account may keep older, readable versions for a while. Empty its recycle bin too.

## Backup and restore

- Gain makes a backup on each day you use it, and after every saved session and check-in. It keeps the last 14 days and 12 months.
- **Choose a backup folder in Settings** (USB drive or OneDrive). Until you do, backups are only on this laptop. If the folder can't be reached, Gain saves the backup on the laptop and tells you.
- A OneDrive or iCloud folder puts a copy of your data online. You can leave photos and scans out in Settings, or encrypt them with a password.
- Photos and scans are copied to the backup folder's `media` folder. Keep it next to the backup files, because restoring needs it. **Without a backup folder, they exist only on this laptop.**
- Deleting a photo or scan deletes its backup copy too.
- To go back: Settings, then **Restore**. Your current data is copied first, to `%APPDATA%\Gain\backups`.
- On a new laptop: install Gain, choose **Units and restoring a backup** on the first screen, then **Restore from a file**.

## How to scan

Body scan in the app has the full guide with the pose. In short:

1. On the iPhone, get **3d Scanner App**. If it gives you trouble, try **Scaniverse**.
2. In the morning, before eating: tight shorts, hair flat, feet hip-width apart, arms held out 30 to 45 degrees. A helper walks slowly around you, or you turn slowly in front of the phone on a tripod.
3. Export the **mesh** as **GLB** or **OBJ**. Not USDZ, point cloud or splat.
4. Get the file to the laptop with a cable, or through a OneDrive or iCloud Drive folder. AirDrop doesn't work with Windows.
5. In **Body scan**, choose that folder once. Gain checks it every 30 seconds while it's open. It doesn't look inside folders within it. Or use **Import a scan file**.

Scan twice on the first day, then every 4 weeks. Scans are accurate to roughly ±1 cm, and show size and shape, not muscle versus fat.

**Measurements:** after your first scan, check the rings on the body. If one is in the wrong place, click **Move the measuring places** and drag it. All scans use the same places. "Counts from" shows how large a difference must be before Gain calls it a change. It starts at 1 to 1.5 cm and follows your own same-day scans, but never goes below 0.5 cm. These numbers haven't been checked against real iPhone scans yet.

**What changed:** choose an earlier scan under **Compare with**. **What changed** colours the body by how far its surface moved, and **Fade** goes from one scan to the other. Go by the measurement table: the map needs a larger change before it shows a colour, so expect a mostly grey body in the first months. Hands, feet, head and joints are not tracked.

**What the Coach does with it:** from three scan days over at least 12 weeks, a muscle that didn't grow while others did (or while your weight went up 1.5%) is offered 2 extra sets a week, for at most two muscles. You accept it with one click, and a new block includes it. If your waist grows over 6 weeks but your arms and legs don't, it advises 150 kcal less, never below what keeps your weight. Tape values work the same way when there are too few scans.

If a scan comes out poorly, scan again or use **Enter tape values**.

Gain keeps your original file. If it can't find someone of your height in the scan, it asks for the unit and direction instead of guessing.

## For development

Needs Node.js 20.19 or newer.

| Command | What it does |
|---|---|
| `npm install` | Get the libraries |
| `npm run dev` | Run with live reload. Uses separate data in `%APPDATA%\Gain-dev` |
| `npm run typecheck` and `npm test` | Type check; rules, database and backup tests |
| `npm run build`, then `npm run e2e` | Click through the real app |
| `npm run dist` | Build the installer into `dist` |

iPhone photos are read with [libheif](https://github.com/strukturag/libheif) (LGPL-3.0), through `heic-decode`.

## License

[MIT](LICENSE)
