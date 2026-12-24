# Habit Tracker

A simple habit tracker: pick what you want to follow, tick it off every day, and see how it goes. Free, no account, no ads. It runs from a single HTML file, or on your own Google Sheet to sync phone and PC.

| Today | Month |
| :---: | :---: |
| <img src="docs/today.png" alt="Today view on a phone" width="260"> | <img src="docs/month.png" alt="Month grid on a PC" width="620"> |

| Filled in by the phone | Stats |
| :---: | :---: |
| <img src="docs/auto.png" alt="Sleep, screen time and steps marked as automatic" width="260"> | <img src="docs/stats.png" alt="Stats page on a PC with averages and a chart" width="620"> |

*Every screenshot uses the built-in demo or sample values: no real data.*

## What you can track

You choose the list on the first run and can change it any time. Some of the built-in suggestions:

| Group | Suggestions |
| :--- | :--- |
| Health | Exercise, Drink water, Eat healthy, Go for a walk, Early bedtime, Meditate, Vitamins |
| Productivity | Read, Focused work, Practice a language, Journal, Plan the day |
| Social & leisure | See friends, Family time, Movies & TV, Gaming, Play music |
| Home | Clean, Cook, Laundry, Shopping |
| Symptoms (optional) | Headache, Fatigue, Back pain, Stomach ache, Allergy |
| Numbers (optional) | Screen time, Coffees, Steps |

## Features

- **Today**: a grid with your habits and the last few days. One tap marks ✓, another ✗. Mood and sleep are right below; everything else is optional and stays closed until you open it. Each item can be a plain tick or an intensity scale, 0–3 or 0–10.
- **Month**: the whole month on one page, with sleep and mood lined up with the days.
- **Stats**: mood over time, year in color, streaks, weekly goals, what goes together, weekly reports. Can be printed to PDF.
- **Habit strength**: a 0–100 score that grows each time and drops only a little when you miss a day, so a broken streak is not starting over.
- **Notes**: all in one list, with search.
- **Items**: add, rename, reorder or hide items. Hiding never deletes history.
- Backup and restore, CSV export, Fitbit sleep import, screen time import from the Online Time Diary browser extension, dark and light theme.

## Try it

Download [`dist/tracker.html`](dist/tracker.html), double-click it and press **View the demo first**. Nothing to install.

In this mode the data lives only in that browser: clearing your browsing data deletes it, so download a backup from **Items** now and then: after two weeks of days without one, the page reminds you.

## Use it on phone and PC

It takes about ten minutes and a Google account: follow the [setup guide](SETUP_GOOGLE_SHEETS.md). The data goes into a Google Sheet of yours, and only you can open the page.

## Android app

An optional small [app](SETUP_GOOGLE_SHEETS.md#the-android-app-optional) for Android 14 or later, to use with the Google version. It shows a daily reminder and fills in screen time, sleep and steps from the phone, without ever replacing what you typed. Download it from the latest [release](https://github.com/RobertoReale/habit-tracker/releases/latest).

| Settings | Daily reminder |
| :---: | :---: |
| <img src="docs/android-settings.png" alt="The five steps of the app's settings" width="260"> | <img src="docs/android-reminder.png" alt="The reminder among the notifications" width="260"> |

## Privacy

- The code contacts no project server, uses no external libraries and does no tracking.
- In the Google version the data goes through Google and stays in your Drive. A copy is also kept in the browser of the devices you use, so the app opens right away.
- In the Google version the page and its functions answer only to you.
- The Android app has no internet access: it hands its daily totals to your page in the browser.
- Browser data and backup files are **not encrypted**: anyone using your device can read them.

## Limits

- No PIN lock, photos or several moods per day. Reminders and automatic values need the Android app and the Google version.
- Not a medical tool. "Impacts" show what goes together, not what causes what, and with few days they can be random.
- If you restore an item that was hidden for a while, those days count as "not done".
- If you edit the same field of the same day on two devices, the last save wins. A value filled in automatically never wins over one you typed.

## Development

Only Node.js 20 or later is needed; there are no dependencies to install.

```bash
npm test         # stats, automatic values, storage and backend tests
npm run build    # rebuilds dist/
npm run check    # checks that dist/ matches the sources
npm run build:apk   # Android app; needs a JDK and the Android SDK
```

| Folder | Content |
| :--- | :--- |
| `src/core/` | Calculations, file parsing and the rule for automatic values, no interface |
| `src/data/` | Initial items and demo data |
| `src/ui/` | Interface, SVG charts and browser storage |
| `src/gas/` | Google Apps Script backend |
| `android/` | Android app, in Java without libraries |
| `dist/` | Ready-to-use files, generated by the build |

**Suggestions.** The items offered on the first run are in [`src/data/seed.js`](src/data/seed.js): `DEFAULT_CONFIG_ITEMS` and `SUGGESTED_ITEMS` are the list, `STARTER_IDS` the ones already on, `GROUPS` the headings.

**Automatic values.** Sleep, screen time and numbers can be filled in by the code, through `queueAutoValues` in [`src/ui/storage-adapter.js`](src/ui/storage-adapter.js). [`src/core/auto.js`](src/core/auto.js) decides, the same in the page and in `Code.gs`: a field follows the automatic value only while it is empty or still equal to the previous automatic value, so a typed value, or an automatic one you emptied, stays. Phone and PC screen time are added up; sleep is rounded to a quarter of an hour. The last automatic value of each source is kept, as JSON, in the `auto` column of `Daily_Core`, with the list of the fields changed by hand (`typed`). Such values show an `auto` pill in **Today**, and a day with only automatic values does not count as logged. The Online Time Diary import (`parseTimeDiaryBackup` in [`src/core/analytics.js`](src/core/analytics.js)) queues PC screen time this way, and so do the values of the Android app (`parsePhoneValues`).

**Your own initial list.** Create `personal/items.json` in the same format as `DEFAULT_CONFIG_ITEMS`. `npm run build` will also create `local_preview.html` and `gas/` with your items. All of them are ignored by git.

## License

[MIT](LICENSE)
