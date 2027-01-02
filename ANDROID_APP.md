# The Android app

For Android 14 or later. It works on its own: no server receives your days, and there is no account unless you turn on the sync.

## Install it

1. On the phone, open the latest [release](https://github.com/RobertoReale/habit-tracker/releases/latest) and download `habit-tracker.apk`.
2. Open the file. Android asks once to allow installing apps from your browser: allow it, then press **Install**.
3. Open **Habit Tracker**, take the short tour or skip it, choose a starting list and you are done.

The app looks for new versions by itself, a few times a day, and tells you with a notification and a line at the top of the page: press **Update** there. The notification can be turned off in **⚙ → App**. The first time Android asks to allow installing from Habit Tracker. Then the app closes: open it again, your days are all there. Uninstalling deletes them, so download a backup first (**⚙ → Your data**).

## What the phone can fill in

All of it is optional. Open **⚙ → Filled in by itself → Choose what to fill in**.

| Value | Where it comes from |
| :--- | :--- |
| Sleep, steps, resting heart rate | Health Connect, where the app of your watch or band saves them |
| Time in apps | Android's own usage data, only for the apps you choose |

- **With a Fitbit or a Pixel Watch**, turn Health Connect on once in the Google Health app: **Connections → Partner apps → Health Connect**.
- Values arrive each time you open the app, and every ten minutes while it stays open, for the last 14 days. Today's are partial until the day is over. The way is long: the watch gives them to its app, that app to Health Connect, and Habit Tracker reads them there. They are never live.
- Until a value arrives, Today says that it fills in by itself instead of asking you for it. **Write it** is there if you do not want to wait.
- A value you typed, or an automatic one you emptied, always stays as it is.
- The items these values need (**Steps**, **Resting heart rate**, **Screen time**) are added to your list the first time. If you hide one, it stays hidden and is no longer filled in.
- Naps are not counted as sleep.

### "App was denied access"

Android blocks usage access for apps that do not come from a store, until you allow it once:

1. Open the phone's **Settings → Apps → Habit Tracker**.
2. Tap **⋮** at the top right, then **Allow restricted settings**. The entry appears only after Android has refused once.
3. Go back to the app and press **Allow usage access** again.

### If something does not arrive

**⚙ → Filled in by itself** says for each value whether it is really arriving, with the last one, its day, and what measured it: a watch, a band, or only the phone. **Check now** reads everything again and says what is missing.

| It says | It means |
| :--- | :--- |
| **It arrives** | There is a value of today or yesterday |
| **Nothing yet** | Allowed, but nothing has ever come. Normal for sleep and resting heart rate until you wear a watch or a band |
| **It does not arrive any more** | Nothing yesterday and nothing today. Today says it too |
| **Not counted** | The steps are in Health Connect, but it leaves them out of its totals: see below |
| **Not read** | Health Connect did not answer. Try again in a minute |

**To see whether a new watch works**, look at the sleep after the first night: steps may also come from the phone, and then it says so.

- **Sleep arrives but steps don't:** open **Health Connect → Manage data → Data sources and priority → Activity** and add the app of your watch or band. Health Connect counts steps only from the apps in that list.
- **Nothing arrives:** check in Health Connect that the app of your watch or band is allowed to write.
- **Time in apps is missing for older days:** Android remembers it for only a few days. The app saves the totals twice a day, so it starts from when you allowed it.

## Daily reminder

The first time, the app asks when to remind you. To change it: **⚙ → Reminder**. It does not ring on a day you have already filled in.

You can answer in the notification, without opening the app: first how you are, then one habit at a time, with **Done**, **Not done** and **Skip**. In a hurry:

- **All habits done**, next to the first questions, ticks in one tap those without an answer yet;
- **In 1 hour** puts the reminder off.

For a habit to avoid the buttons are **Avoided** and **It happened**, and the one for all of them becomes **All as planned**: done what is to do, avoided what is to avoid.

**The day after.** If something was left empty, a second notification asks about it, at 10 in the morning: "How were you yesterday?", then the habits without an answer. Tap it to open that day in the app. It follows the reminder until you decide otherwise: turn it off, or change its time, with **⚙ → Reminder → Ask about yesterday too**. It stays silent when:

- yesterday is complete, or you closed the line about its empty boxes in the app;
- you have logged nothing for two days: there is no need to fill in the days you missed;
- only the mood is missing and you have not logged one for two weeks.

Habits logged with a scale are left for the app. To correct an answer, or to add the rest, tap the notification.

With the sync on, the answers of the reminder and of the widget reach your other devices within a few minutes. Without it, they are in the app the next time you open it.

On a phone that hides private notifications on the lock screen, the names of your habits do not appear there.

## Widget on the home screen

**⚙ → Reminder → Widget on the home screen → Add**. If your home screen does not offer it from there, hold down an empty spot of it, tap **Widgets** and look for Habit Tracker.

It shows the habits of today: one tap ticks one, another tap clears it. For a habit to avoid the tap means that you avoided it; if it happened, log it in the app. The faces on top log how you are. When the day ends, at 3 in the night unless you change it in **⚙ → App**, it starts again empty. Tap the date to open the app. Habits logged with a scale are left for the app.

What you tick there does not silence the reminder of the evening, which asks only what is left. If nothing is left, it does not come.

## Lock the app

**⚙ → App → Lock the app**: from then on it opens with your fingerprint, your face or the PIN of the phone. It asks when you open it, and when you come back after more than a minute. While the lock is on, once you leave the app the list of recent apps does not show your days.

- It needs a screen lock on the phone. If you remove that one, the app opens without asking.
- The widget and the reminder stay visible: do without them if you do not want the names of your habits outside the app.
- It keeps your days from who has your phone in hand. It is not a password on the data: for a copy of the days, use a backup with a password.

## Backup with a password

**⚙ → Your data → Backup with a password** makes a file that opens only with the password you choose, on the phone or in the page. Use it for a copy in a place others can open. **If you forget the password nobody can open the file, not even the authors of the app**: write it down.

## Phone and computer

The days are saved in the app's private storage, which other apps cannot read. If Android's backup is on and the phone has a screen lock, they are also in its encrypted backup and move to a new phone with it.

To see them on a computer you can:

- **sync with Google**: press **⚙ → Sync with Google** in the app and choose the account, then do the same in [the page](https://habit-tracker.habit-tracker-application.workers.dev/) on the computer. The copy is in a private space of your Google Drive. While both are open, a change on one appears on the other within a few seconds; to look at once, pull the page down in the app;
- **move them by hand**: download a backup on the phone and restore it in the page on the computer (**⚙ → Your data**), or the other way round;
- **keep them in a spreadsheet**: set up the version that saves in your own Google Sheet, with the [setup guide](SETUP_GOOGLE_SHEETS.md).

## Take your data out

**Stats → Export**: a report, the charts as pictures, a spreadsheet or a CSV. **Save** asks where to put the file, **Send** hands it to another app, such as mail or a chat. The report opens the print window of Android: choose **Save as PDF** at the top. The small arrow under a chart does the same for that chart alone.

## Start again from zero

**⚙ → Delete and start over → Start again from zero** deletes the days and the items, then asks what to keep track of, as on the first day. The dialog also offers a backup first.

### Use the app with a Google Sheet

The days on the phone and those in the Sheet are in two separate places. Set up the page first. Then, in the app:

1. If you already have days on the phone, download a backup, restore it in the page and choose **Put them together**.
2. Open **⚙ → Choose what to fill in**, go to the end and press **I have my own page on Google**.
3. Paste the address that ends with `/exec` and press **Use this page**.

From then on the icon and the reminder open that page in the browser, where you are already signed in.

To come back: close the page with ✕ or the back gesture. The app then offers the page, its settings, or **Stop using the Google Sheet**, which goes back to the days on the phone.

What changes with a Google Sheet:

- The app adds the daily totals of the last 14 days to the address, after the `#`. That part stays in the browser: your page reads it, removes it and saves the values. So open the tracker from the app, not from an old link.
- The browser may keep the address, with those totals, in its history, which may be synced with your account.
- The reminder comes every day, because the app cannot know what you wrote on the page.
- To change the settings of the app, hold its icon and choose **Settings**, or use the button in the settings of the page.

## Build it yourself

On a computer with Node.js, a JDK (17 or later) and the Android SDK (platform `android-36`, build tools `36.0.0`), with `JAVA_HOME` and `ANDROID_HOME` set:

```bash
npm run build:apk
```

The app is `android/build/habit-tracker.apk`. An app you built cannot update one from the releases, because the signing key is different: uninstall the other first. The first time, your key is created in `personal/`: **keep a copy of `android.keystore` and `android-key-password.txt`**. Without them an update cannot install over the old version.

## The sync in your own copy

**Sync with Google** works in the releases of this project. An app or a page you publish yourself must be registered with Google once, for free:

1. In the [Google Cloud console](https://console.cloud.google.com/) create a project and enable the **Google Drive API**.
2. In **Google Auth Platform**, fill in **Branding** (name, email, home page, privacy page), choose **External** under **Audience** and press **Publish app**: while it is in testing, the access expires every seven days. Under **Data access** add only the scope `https://www.googleapis.com/auth/drive.appdata`.
3. Under **Clients** create one of type **Android**, with the package `io.github.habittracker` and the SHA-1 of your signing key, which the build prints at the end.
4. Create another one of type **Web application**, with the address of your page as **Authorized JavaScript origin** (for example `https://name.github.io`), and that of `google.html` as **Authorized redirect URI** (for example `https://name.github.io/habit-tracker/google.html`). Without the second one the sync works, but the browser asks for a click every hour.
5. Put the ID of the web client in `googleClientId` and the address of the page in `homepage`, both in `package.json`, then build again. The ID is not a secret.

If you sign the app with your own key, also change `releases` in `android/res/values/values.xml` to the page of your releases: Android refuses an update signed with another key.

The access of a browser lasts one hour. The way Google recommends to renew it needs a secret key, which a public page cannot keep: a small function does it, see [`server/`](server/README.md). Leave `accessServer` empty in `package.json` to do without it: the page then asks Google again by itself, without showing anything, as long as you are signed in to Google in that browser.

The app asks for no other access to Drive, and the file is not visible among yours. Every value carries the time it changed: when two devices differ, the last change wins, and a typed value always wins over an automatic one.
