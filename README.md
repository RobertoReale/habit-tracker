# Habit Tracker

A simple habit tracker: pick what you want to follow, tick it off every day, and see how it goes. Free, no account, no ads, no tracking. In English and Italian.

**[Get the Android app](https://github.com/RobertoReale/habit-tracker/releases/latest)**: install it, pick a starting list, done. Or **[open it in the browser](https://robertoreale.github.io/habit-tracker/)**.

| Start | Today | Settings |
| :---: | :---: | :---: |
| <img src="docs/start.png" alt="First run: ready-made lists to choose from" width="260"> | <img src="docs/today.png" alt="Today view on a phone" width="260"> | <img src="docs/settings.png" alt="Settings with reminder, automatic values and language" width="260"> |

| Month | Numbers over time |
| :---: | :---: |
| <img src="docs/month.png" alt="Month grid on a PC" width="440"> | <img src="docs/numbers.png" alt="Monthly averages and charts of sleep and resting heart rate" width="440"> |

| Export | A report |
| :---: | :---: |
| <img src="docs/export.png" alt="Choosing a report, a picture, a spreadsheet or raw data" width="260"> | <img src="docs/report.png" alt="First page of a report with charts and habits" width="440"> |

*Every screenshot uses the built-in demo or sample values: no real data.*

## What you can track

On the first run you pick one or more ready-made lists (the basics, sleep and calm, study and work, home and people, how your body feels) or single items, and you can change everything later. Some of the built-in suggestions:

| Group | Suggestions |
| :--- | :--- |
| Health | Exercise, Drink water, Eat healthy, Go for a walk, Early bedtime, Meditate, Vitamins |
| Productivity | Read, Focused work, Practice a language, Journal, Plan the day |
| Social & leisure | See friends, Family time, Movies & TV, Gaming, Play music |
| Home | Clean, Cook, Laundry, Shopping |
| Symptoms (optional) | Headache, Fatigue, Back pain, Stomach ache, Allergy |
| Numbers (optional) | Screen time, Coffees, Steps, Resting heart rate |

## Features

- **Today**: a grid with your habits and the last few days. One tap marks ✓, another ✗. Mood and sleep are right below; everything else is optional and stays closed until you open it. Symptoms can be a plain tick or an intensity scale, 0–3 or 0–10, each with its time of day, and can have details, such as what it was about. Tap the name of a habit to edit, hide or delete it.
- **Month**: the whole month on one page, with sleep and mood lined up with the days.
- **Stats**: mood over time, year in color, streaks, weekly goals, what goes together, weekly reports.
- **Numbers**: sleep, resting heart rate, steps, screen time and your own numbers, with a chart and the averages of each month and year.
- **Habit strength**: a 0–100 score that grows each time and drops only a little when you miss a day, so a broken streak is not starting over.
- **Notes**: all in one list, with search.
- **Export**: a report to print or save as a PDF, any chart (or all of them) as a picture, every day in an Excel spreadsheet, or a CSV. You choose the period and whether notes and symptoms are included, and on a phone you can send the file straight to another app.
- **Items**: add, rename, reorder, hide or delete items. Hiding keeps the days already logged, deleting removes them too.
- **Settings**: language, colors, reminder, backup and restore, older nights from Fitbit, hours from the Online Time Diary browser extension.

## Choose how to use it

| | Where your days are | Set up |
| :--- | :--- | :--- |
| **Android app** | On the phone | Install the `.apk` from the latest [release](https://github.com/RobertoReale/habit-tracker/releases/latest) |
| **Browser** | In that browser | Open [the page](https://robertoreale.github.io/habit-tracker/), or download [`dist/tracker.html`](dist/tracker.html) and double-click it |
| **Your own Google Sheet** | In a Google Sheet, to read and edit them there too | About ten minutes, once: [setup guide](SETUP_GOOGLE_SHEETS.md) |

You can start with one and move later: download a backup in the first and restore it in the other. If both have days, they can be put together. To look around first, press **See an example first**. To begin again: **⚙ → Demo and reset → Start again from zero**.

### Phone and computer together

**Sync with Google** keeps the app and [the page](https://robertoreale.github.io/habit-tracker/) in the browser the same through a private file in your own Google Drive: press **⚙ → Sync with Google** on each device, with the same account. No Sheet to prepare. While both are open, a change on one appears on the other within a few seconds, and the settings that make sense on both (language, reminder time…) follow too. It is new: keep a backup during the first days. The page downloaded and opened from a file does not have it.

In the browser, clearing your browsing data deletes your days too: after two weeks of days without a backup, the page reminds you.

## Android app

For Android 14 or later. It adds a daily reminder, silent on the days you have already filled in, that you can answer without opening the app, and can fill in sleep, steps, resting heart rate and the time in the apps you choose, without ever replacing what you typed. It also works with the Google Sheet. Installation, permissions and common problems are in the [app guide](ANDROID_APP.md).

| Settings of the phone | Daily reminder |
| :---: | :---: |
| <img src="docs/android-settings.png" alt="Reminder and permissions in the app" width="260"> | <img src="docs/android-reminder.png" alt="The reminder, answered in the notification" width="260"> |

## Privacy

- No server receives your days, and the project uses no external libraries and does no tracking. In the browser, a [small function](server/README.md) only renews the access to Google. The details are in the [privacy page](https://robertoreale.github.io/habit-tracker/privacy.html).
- With the sync, the copy goes straight from your device to your Google Drive, in a folder that only this app can open.
- In the Google version the data goes through Google and stays in your Drive. A copy is also kept in the browser of the devices you use, so the app opens right away.
- In the Google version the page and its functions answer only to you.
- The Android app uses the internet for the sync, if you turn it on, and a few times a day to ask GitHub whether there is a new version, without sending anything about you. A new version is told in the app and with a notification, which you can turn off. The days are in its private storage and, if you turned it on, in the encrypted backup of the phone. With a Google Sheet it hands its daily totals to your page in the browser.
- Browser data and backup files are **not encrypted**: anyone using your device can read them.

## Limits

- No PIN lock, photos or several moods per day. Reminders and automatic values need the Android app.
- In the browser the sync goes on as long as you are signed in to Google there. In browsers that block Google inside other pages, the page may go to Google and back for a moment, about once an hour.
- Not a medical tool. "Impacts" show what goes together, not what causes what, and with few days they can be random.
- If you restore an item that was hidden for a while, those days count as "not done".
- If you edit the same field of the same day on two devices, the last save wins. A value filled in automatically never wins over one you typed.

## Development

Only Node.js 20 or later is needed; there are no dependencies to install.

```bash
npm test         # stats, automatic values, translations, storage, sync and backend tests
SEEDS=2000 node --test tests/sync-chaos.test.js   # the sync in thousands of random situations
npm run build    # rebuilds dist/
npm run check    # checks that dist/ matches the sources
npm run build:apk   # Android app; needs a JDK and the Android SDK
```

| Folder | Content |
| :--- | :--- |
| `src/core/` | Calculations, file parsing and the rule for automatic values, no interface |
| `src/i18n/` | Translations |
| `src/data/` | Initial items and demo data |
| `src/ui/` | Interface, SVG charts and browser storage |
| `src/gas/` | Google Apps Script backend |
| `server/` | Optional: one small function that renews the access to Google in the browser ([how to put it online](server/README.md)) |
| `android/` | Android app, in Java without libraries: it shows the page of `dist/` packed inside |
| `dist/` | Ready-to-use files, generated by the build |

**Suggestions.** The items offered on the first run are in [`src/data/seed.js`](src/data/seed.js): `DEFAULT_CONFIG_ITEMS` and `SUGGESTED_ITEMS` are the list, `STARTER_SETS` the ready-made lists, `GROUPS` the headings.

**Languages.** The texts are in English in the code, inside `tr()`. A translation is a file like [`src/i18n/it.js`](src/i18n/it.js), added to `LANGUAGES` in [`src/core/i18n.js`](src/core/i18n.js) and to the build, plus `android/res/values-xx/`. A test finds missing texts.

**Automatic values.** Sleep, screen time and numbers can be filled in by the code, through `queueAutoValues` in [`src/ui/storage-adapter.js`](src/ui/storage-adapter.js). [`src/core/auto.js`](src/core/auto.js) decides, the same in the page and in `Code.gs`: a field follows the automatic value only while it is empty or still equal to the previous automatic value, so a typed value, or an automatic one you emptied, stays. Phone and PC screen time are added up; sleep is rounded to a quarter of an hour. The last automatic value of each source is kept, as JSON, in the `auto` column of `Daily_Core`, with the list of the fields changed by hand (`typed`). Such values are one line in **Today**, with a button to correct them, and a day with only automatic values does not count as logged. The Online Time Diary import (`parseTimeDiaryBackup` in [`src/core/analytics.js`](src/core/analytics.js)) queues PC screen time this way, and so do the values of the Android app (`parsePhoneValues`).

**Sync.** [`src/core/sync.js`](src/core/sync.js) keeps the time of each value and puts two copies together by taking the newest of each; [`src/ui/cloud.js`](src/ui/cloud.js) decides when. [`tests/sync-chaos.test.js`](tests/sync-chaos.test.js) runs up to three devices through failing networks, lost and late answers, damaged files and wrong clocks, and checks that they end up with the same days and that nothing the user chose is lost.

**Your own initial list.** Create `personal/items.json` in the same format as `DEFAULT_CONFIG_ITEMS`. `npm run build` will also create `local_preview.html` and `gas/` with your items, and `npm run build:apk -- --custom` an app that starts from them. All of them are ignored by git.

## License

[MIT](LICENSE)
