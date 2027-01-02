<div align="center">

# Habit Tracker

**Tick off your day in a minute. See, over time, what your better days have in common.**

Free, with its source code public. No account, no ads. In English and Italian.

**[Get the Android app](#get-it)** · **[Open it in the browser](https://habit-tracker.habit-tracker-application.workers.dev/)** · **[Privacy](#privacy)**

<img src="docs/hero.png" alt="The mood chart, the habits and the goals of the week on the computer, today's habits on the phone" width="100%">

</div>

*Every picture uses sample data.*

- ✅ **Quick**: one tap for each habit, or **All done** for the whole day. On Android, also from the home screen or the notification, without opening the app.
- 📈 **Clear**: streaks, a year in color, monthly averages and what your better days have in common.
- 📤 **Yours to take away**: a PDF report, pictures of the charts, an Excel spreadsheet or a CSV.
- 🔄 **On phone and computer**: the same days on both, through your own Google Drive, if you want.
- ⌚ **Fills itself in**: sleep, steps and resting heart rate from your watch, time in apps from your phone.
- 🔒 **Private**: your days stay on your device unless you turn the sync on.

## A minute a day

<img src="docs/today.png" alt="Choosing a ready-made list, today's habits, and how the day went" width="100%">

Start from a ready-made list or pick single items, then change them whenever you like. **Today** shows your habits next to the last few days, with mood and sleep right below. Symptoms, numbers and a note are optional, and stay closed until you open them.

- **Your own items**: add, rename, hide or delete them, and drag them into the order you like, the same in **Today** and **Month**. Hiding keeps the days already logged, deleting removes them too.
- **Two ways to answer**: tap a box until it shows what you want, or tap the name and choose from the list.
- **No backlog**: after some days away you start again from today, with nothing to catch up on.
- **Pause**: ill or on holiday? Those days count neither for nor against, and do not break your days in a row. You can also set it afterwards, for one habit or for all.
- **Up late**: the day ends at 3 in the night, or when you choose, so what you log after midnight goes on the right day.
- **Things to avoid**: for a habit you want to leave behind, the good answer is ✗, in green. You see how many days you have gone without, or set how many days a week are still fine.
- **Goals and counts**: "three days a week" counts as well as "every day" (twice on the same day is one day), and **Today** says when the days you still need are all those left. Also, a number can have a goal for each day, such as at least 8 thousand steps or at most 2 hours of screen. Even without a goal, you see on how many days you did each item this week, in total and when it last happened.
- **Details on any item**: for a habit or symptom you can ask a short question (such as *"What?"*) or keep a reusable list of names or options (such as which friends you spoke with), then see counts and how many days it has been since each one.
- **Light or dark**, like your device or as you choose.
- **Symptoms**: a plain tick or an intensity, each with its time of day and, if you like, what it was about.

## The whole month on one page

<img src="docs/month.png" alt="A month of habits, with sleep and mood lined up with the days" width="100%">

Every habit and every day, with sleep and mood lined up below, so a bad week is easy to spot. Click any cell to correct it, set a number or edit its details.

## See what your better days have in common

<img src="docs/stats.png" alt="A year in color, what goes with better and worse days, the chart of the sleep" width="100%">

- **Your year in color**: one square for each day.
- **Habit strength**: a 0–100 score that grows each time and drops only a little when you miss a day, so a broken streak is not starting over.
- **In a row**: the days without a miss or, with a goal of some days a week, the weeks in which you kept it. This week never breaks the row before it is over, nor does a week that a pause left too short.
- **Impacts**: how your days go with and without each habit, symptom or amount of sleep. With many comparisons some would always look like a link by chance, so the bar rises with their number, and what does not pass it is kept apart.
- **Numbers**: sleep, resting heart rate, steps, screen time and your own numbers, with a chart and the averages of each month and year.
- **Weekly summary**, counts for every item even without a goal, **per-item details** (recency and frequency of each name or option), and all your **notes and text details** in one searchable list.

## Take your data anywhere

<img src="docs/export.png" alt="The export window, two pages of a report and the spreadsheet" width="100%">

Press **Export** in Stats, choose the period and what to include.

| | What you get | Good for |
| :--- | :--- | :--- |
| **Report** (PDF) | Charts, habits, numbers, symptoms and notes, laid out for paper | Printing it, or showing it to someone |
| **Picture** (PNG) | One chart, or all of them together | Sending it in a chat |
| **Spreadsheet** (Excel) | Days, items and months on separate sheets, with a guide to the numbers | Your own calculations, also in Google Sheets |
| **Raw data** (CSV) | One row for each day | Other programs |

On the phone, **Send** hands the file straight to another app. The small arrow under a chart exports only that one. To move or keep safe everything, there is a separate **backup** you can restore on any device, with a password if you like.

Data can come in too: older nights from Fitbit, **Apple Health** (`export.xml`: sleep, steps and resting heart rate), and the hours of the Online Time Diary browser extension (**⚙**).

## On Android

<img src="docs/android.png" alt="The notification to answer, the widget with the habits, and the settings with automatic values and the lock" width="100%">

- **A widget on the home screen**: today's habits and how you are, one tap each.
- **A reminder you can answer on the spot**: how you are, then one habit at a time or all of them at once, or put it off by an hour. It stays silent on days you have already filled in, and the day after it asks about what you left empty.
- **Automatic values**: sleep, steps and resting heart rate from Health Connect, and the time in the apps you choose. They never replace what you typed.
- **A lock**, if you want: the app opens with your fingerprint, your face or the PIN of the phone.
- **New versions** announce themselves, and install from inside the app.

Permissions, watches and common problems are in the [app guide](ANDROID_APP.md).

## Get it

| | How | Where your days are |
| :--- | :--- | :--- |
| **Android 14 or later** | [Download the app](https://github.com/RobertoReale/habit-tracker/releases/latest/download/habit-tracker.apk) and open the file. Android asks once to allow installing from your browser | On the phone |
| **Computer, iPhone, older Android** | Open [the page](https://habit-tracker.habit-tracker-application.workers.dev/). Nothing to install, and after the first time it opens without a network too. No widget and no automatic values, and the reminder is an event in your calendar | In that browser |
| **Your own Google Sheet** | About ten minutes, once: [setup guide](SETUP_GOOGLE_SHEETS.md) | In a Google Sheet, to read and edit them there too |

The first time, a tour of six short steps shows how it works on sample data. You can skip it, and see it again from **⚙ → Your data**. You can also start in one place and move later: download a backup in the first and restore it in the other. If both have days, they can be put together.

### The same days on phone and computer

Press **⚙ → Sync with Google** in the app and on the page, with the same account. While both are open, a change on one appears on the other within a few seconds. Language, reminder time and the other settings that make sense on both follow too. The copy is a private file in your own Google Drive. The sync is new: keep a backup during the first days.

In the browser, clearing your browsing data deletes your days too: after two weeks of days without a backup, the page reminds you. If the saved days ever become unreadable, the app says so, keeps the file aside and goes back to the copy it makes once a day.

## What you can track

On the first run you pick one or more ready-made lists (the basics, sleep and calm, study and work, home and people, things to avoid, how your body feels) or single items, and you can change everything later. Some of the built-in suggestions:

| Group | Suggestions |
| :--- | :--- |
| Health | Exercise, Drink water, Eat healthy, Go for a walk, Early bedtime, Meditate, Vitamins |
| Productivity | Read, Focused work, Practice a language, Journal, Plan the day |
| Social & leisure | See friends, Family time, Movies & TV, Gaming, Play music |
| Home | Clean, Cook, Laundry, Shopping |
| To avoid | Junk food, Phone in bed, Smoking, Alcohol, Impulse buys |
| Symptoms (optional) | Headache, Fatigue, Back pain, Stomach ache, Allergy |
| Numbers (optional) | Screen time, Coffees, Steps, Resting heart rate |

## Privacy

- No server receives your days, and the project uses no external libraries. A [small function](server/README.md) renews the access to Google in the browser, passes on the feedback you choose to send, and counts the people who use the app: once a day it receives a random identifier, the platform, the version, the language and roughly how many days you have logged. The count is on from the start, and you can turn it off in **⚙ → Help improve it**. The details are in the [privacy page](https://habit-tracker.habit-tracker-application.workers.dev/privacy.html).
- With the sync, the copy goes straight from your device to your Google Drive, in a folder that only this app can open.
- In the Google version the data goes through Google and stays in your Drive. A copy is also kept in the browser of the devices you use, so the app opens right away.
- In the Google version the page and its functions answer only to you.
- The Android app uses the internet for the sync, if you turn it on, and a few times a day to ask GitHub whether there is a new version, without sending anything about you. It also sends the daily count, unless you turn it off, and the feedback you write. A new version is told in the app and with a notification, which you can turn off. The days are in its private storage and, if you turned it on, in the encrypted backup of the phone. With a Google Sheet it hands its daily totals to your page in the browser.
- A backup can be **encrypted with a password** you choose. If you forget it, nobody can open the file. The normal backup and the data in the browser are not encrypted: anyone using your device can read them. A browser keeps the data by address, and nothing else is published at the one of this page.

## Limits

- No photos or several moods per day. The widget, the lock, automatic values and a reminder you can answer need the Android app: elsewhere **⚙ → Reminder** puts an event in your calendar, which rings also on the days already logged.
- On iPhone and iPad, add the page to the Home Screen before you start: in Safari the days could be deleted after a week without opening it.
- Not tried on a real iPhone yet, only on Apple's simulator. There, **File for the calendar** opened the event from Safari on iOS 26, but nothing appeared in one try on iOS 18, and it is untested from the Home Screen. If nothing opens, use **Google Calendar** next to it.
- The page saved and opened from a file ([`dist/tracker.html`](dist/tracker.html)) works, but without the sync.
- In the browser the sync goes on as long as you are signed in to Google there. In browsers that block Google inside other pages, the page may go to Google and back for a moment, about once an hour.
- Not a medical tool. "Impacts" show what goes together, not what causes what. Even with nothing to find, about one person in twenty sees a link that is only chance, up to one in ten when good and bad spells last for days.
- If you edit the same field of the same day on two devices, the last save wins. A value filled in automatically never wins over one you typed.

## Development

The app has no dependencies: Node.js 20 or later is enough to build it and to run its main tests. The tests in real browsers and the search for mistakes need `npm ci`, and once `npx playwright install chromium webkit`.

```bash
npm test         # stats, automatic values, translations, storage, sync and backend tests
SEEDS=2000 node --test tests/sync-chaos.test.js   # the sync in thousands of random situations
npm run build    # rebuilds dist/
npm run check    # checks that dist/ matches the sources
npm run lint     # names that do not exist, values nobody uses
npm run test:ui  # the page in real browsers: computer, Android phone, and WebKit as on an iPhone
npm run verify   # all of the above, before a commit
npm run build:apk   # Android app; needs a JDK and the Android SDK
```

| Folder | Content |
| :--- | :--- |
| `src/core/` | Calculations, file parsing and the rule for automatic values, no interface |
| `src/i18n/` | Translations |
| `src/data/` | Initial items and demo data |
| `src/ui/` | Interface (`app/`, one file for each part), SVG charts and browser storage |
| `src/gas/` | Google Apps Script backend |
| `server/` | A small function for the access to Google in the browser, the feedback and the daily count, and how the page is published ([how to put it online](server/README.md)) |
| `android/` | Android app, in Java without libraries: it shows the page of `dist/` packed inside |
| `dist/` | Ready-to-use files, generated by the build |
| `site/` | What is published next to the page: privacy, the return from Google, `sw.js`, which lets the page open without a network, and `move.html`, which receives the days from the old address |
| `site-old/` | What is left at the address of before 1.14.1: it hands the days to the new one |
| `tests/` | Tests of the calculations, the storage and the sync; in `tests/ui/`, those of the interface |

<details>
<summary><b>How it works inside, and how to change it</b></summary>

**Suggestions.** The items offered on the first run are in [`src/data/seed.js`](src/data/seed.js): `DEFAULT_CONFIG_ITEMS` and `SUGGESTED_ITEMS` are the list, `STARTER_SETS` the ready-made lists, `GROUPS` the headings they are offered under.

**Things to avoid and goals.** A habit to avoid is an item of the `habits` block with `polarity: 'negative'`. Its values mean the same as for the others (1 it happened, -1 it did not), only the good one changes: `isAvoid` and `isGood` in [`src/core/analytics.js`](src/core/analytics.js) say which, and `weekly_goal` becomes a limit. A day without an answer never counts as avoided. `daily_goal` is the goal of a number, to reach with `polarity: 'positive'`, not to go over with `'negative'`.

**In a row.** With a `weekly_goal` from 1 to 6 the row is in weeks, from Monday to Sunday, otherwise in days: `streakUnit` goes with `currentStreak` and `maxStreak` and says which. `weeksInARow` adds a week when the days done reach the goal and lets one pass when the days it could not count (on pause, or before the item was there or after it was hidden) could have made the difference. Older goals are not stored, so every week is held to the present one. By the same rule `goalDaysLeft` says when the days still needed are all those left in the week, which **Today** shows for the last three.

**Languages.** The texts are in English in the code, inside `tr()`. A translation is a file like [`src/i18n/it.js`](src/i18n/it.js), added to `LANGUAGES` in [`src/core/i18n.js`](src/core/i18n.js) and to the build, plus `android/res/values-xx/`. A test finds missing texts.

**Automatic values.** Sleep, screen time and numbers can be filled in by the code, through `queueAutoValues` in [`src/ui/storage-adapter.js`](src/ui/storage-adapter.js). [`src/core/auto.js`](src/core/auto.js) decides, the same in the page and in `Code.gs`: a field follows the automatic value only while it is empty or still equal to the previous automatic value, so a typed value, or an automatic one you emptied, stays. Phone and PC screen time are added up; sleep is rounded to a quarter of an hour. The last automatic value of each source is kept, as JSON, in the `auto` column of `Daily_Core`, with the list of the fields changed by hand (`typed`). Such values are one line in **Today**, with a button to correct them, and a day with only automatic values does not count as logged. The Online Time Diary import (`parseTimeDiaryBackup` in [`src/core/analytics.js`](src/core/analytics.js)) queues PC screen time this way, and so do the values of the Android app (`parsePhoneValues`).

**Sync.** [`src/core/sync.js`](src/core/sync.js) keeps the time of each value and puts two copies together by taking the newest of each; [`src/ui/cloud.js`](src/ui/cloud.js) decides when. [`tests/sync-chaos.test.js`](tests/sync-chaos.test.js) runs up to three devices through failing networks, lost and late answers, damaged files and wrong clocks, and checks that they end up with the same days and that nothing the user chose is lost.

**Interface.** The files of `src/ui/app/` are put together by the build, in the order of `APP_PARTS` in [`scripts/build.js`](scripts/build.js), inside one function: they see each other's names. The public page is published only after the tests have passed.

**Impacts.** `compareDays` in [`src/core/analytics.js`](src/core/analytics.js) compares the days with and without a factor with a test like Student's, in which days that look like the one before count for less; `markClear` then decides which links are clear among all those compared (Benjamini–Hochberg, 5%). A test checks how often people made of random numbers see one.

**Days and pauses.** A day ends at the hour in `setDayEnd`, and `dayOf` says which one a moment belongs to; [`Days.java`](android/java/io/github/habittracker/Days.java) does the same for the widget and the reminder. The values of the watch and the phone go by the calendar. The pauses of an item are in its `paused` field, as `2026-12-01/2026-12-10 2026-12-20/`, and `buildTrackedTest` leaves their days out of every calculation. The time an item was hidden becomes a pause when it comes back.

**Numbers.** In the log 0 is "no answer", so a zero somebody wrote is kept as -1, like a habit not done: `loggedNumber` and `numberToLog`.

**Storage.** Browsers give a page about 5 MB. [`src/core/pack.js`](src/core/pack.js) writes the days in about a fifth of the space, enough for many years, and compresses the copy in Google when it gets large. [`src/core/lock.js`](src/core/lock.js) encrypts a backup with AES-256-GCM and a key made from the password (PBKDF2, 600,000 rounds).

**Your own initial list.** Create `personal/items.json` in the same format as `DEFAULT_CONFIG_ITEMS`. `npm run build` will also create `local_preview.html` and `gas/` with your items, and `npm run build:apk -- --custom` an app that starts from them. All of them are ignored by git.

</details>

## License

[PolyForm Noncommercial 1.0.0](LICENSE): you can use, copy and change it for free for any purpose that is not commercial, and share it if you keep the license and the copyright notice. Selling it, or using it in something sold, needs permission: ask in an issue.
