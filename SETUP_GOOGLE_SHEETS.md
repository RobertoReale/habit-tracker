# Set up the tracker on Google Sheets

You will end up with a private web page, the same on phone and PC, that saves to a Google Sheet of yours. It takes about ten minutes, **on a computer**.

The files to copy are in `dist/gas/`. If you built a version with your own items, use the ones in `gas/` instead.

## 1. Create the sheet

1. Go to [sheets.google.com](https://sheets.google.com) and create an empty sheet, for example `Habit Tracker`.
2. Open **Extensions → Apps Script**.

## 2. Copy the files

1. Open `Code.gs`, delete everything and paste the content of `Code.gs`.
2. Press **+** next to *Files*, choose **HTML** and name it `index` (without `.html`). Delete everything and paste the content of `index.html`.
3. In **Project Settings** (gear icon) turn on **Show "appsscript.json" manifest file in editor**. Go back to the editor and replace the content of `appsscript.json` with the one from the project. Set `timeZone` to yours, for example `America/New_York`.
4. Save with `Ctrl+S`.

## 3. Publish it for yourself only

1. Top right: **Deploy → New deployment**.
2. Type: **Web app**. Execute as: **Me**. Who has access: **Only myself**.
3. Confirm and authorize. Google warns that the app is not verified: that is expected, because you have just created it. Choose **Advanced → Go to…**. Google also asks to see your email address: the page uses it to check that whoever opens it is you.
4. In the last window copy the **URL** under **Web app** (it ends with `/exec`) and open it. You can always find it in **Deploy → Manage deployments**. The `Config_Items`, `Daily_Core` and `Daily_Log` tabs are created automatically.

> **Who has access** must be **Only myself**. The page also checks that whoever opens it is you, but do not rely on that alone.

## 4. Put it on your phone

Open the same URL on your phone, with the same Google account.

- **Android (Chrome):** **⋮ → Add to Home screen**.
- **iPhone (Safari):** **Share → Add to Home Screen**.

It is a link to the page: depending on the phone it may open inside the browser. If you have several Google accounts and get an access error, open the page in a browser profile that uses only the right account.

On Android, the app below does more: a daily reminder, and values that fill themselves in. On an iPhone, set a daily alarm or calendar event.

## The Android app (optional)

A small app (Android 14 or later) that:

- sends a **daily reminder**;
- fills in **Screen time** with the hours spent in the apps you choose;
- fills in **sleep** and **steps** from Health Connect, where the app of your watch or band saves them (Google Health does, for Fitbit);
- opens your page from its icon.

It has no internet access and needs no password or key. Each time you open the tracker from its icon or from the reminder, it opens your page in the browser and adds the daily totals of the last 14 days to the address, after the `#`. That part of an address stays in the browser: your page reads it, removes it and saves the values. So open the tracker from the app, not from an old link.

### Get it

Download `habit-tracker.apk` from the latest [release](https://github.com/RobertoReale/habit-tracker/releases/latest), or build it yourself. On a computer with Node.js, a JDK (17 or later) and the Android SDK (platform `android-36`, build tools `36.0.0`), with `JAVA_HOME` and `ANDROID_HOME` set:

```bash
npm run build:apk
```

The app is `android/build/habit-tracker.apk`. An app you built cannot update one from the releases, because the signing key is different: uninstall the other first. The first time, your key is created in `personal/`: **keep a copy of `android.keystore` and `android-key-password.txt`**. Without them an update cannot install over the old version.

### Install it

1. On the phone, turn on **Developer options → USB debugging**, connect the cable and run `adb install -r habit-tracker.apk`. Or copy the file to the phone and open it.
2. Open **Habit Tracker** and follow the five steps: paste the address of your page (the one that ends with `/exec`), choose the time of the reminder and allow what you want filled in. Every permission is optional.
3. If the switch for usage access is grey, open the phone's **Settings → Apps → Habit Tracker → ⋮ → Allow restricted settings** and try again.
4. For sleep and steps from a Fitbit, turn on Health Connect in the Google Health app too.

If sleep arrives but steps don't, open **Health Connect → Data sources and priority → Activity** and add the app of your watch or band: Health Connect counts steps only from the apps in that list.

Steps are saved only if the **Steps** item is on in **Items**, in thousands. To change the settings later, hold the app's icon and choose **Settings**.

### What to know

- A value you typed, or an automatic one you emptied, stays as it is. Values filled in by the app show **auto**.
- Android remembers which apps you used for only a few days. The app saves the totals twice a day on the phone, so opening the tracker every now and then is enough: up to 14 days are filled in.
- The browser may keep the address, with those totals, in its history, which may be synced with your account.
- After you change the apps to count, the last few days are counted again with the new list.
- Today's values are partial, and are updated the next time you open the tracker from the app.
- Naps are not counted as sleep.
- Hours imported from Online Time Diary are added to the hours in apps. If you import them, leave Chrome out of the apps to count, or the same time may count twice.

## Move data from the PC to Google

In the local version: **Items → Download backup**. In the Google version: **Items → Restore backup**. Restoring replaces everything that is there.

## Import sleep from Fitbit

**Items → Import Fitbit sleep** accepts:

- the `sleep-….json` files from [Google Takeout](https://takeout.google.com), several at once if you like;
- a CSV with a date column and one with minutes or hours of sleep.

Before importing, the app shows how many nights it found and how many would replace an existing value.

## Import screen time from Online Time Diary

In the Online Time Diary browser extension, export a backup (a `.json` file). Then, in **Items → Backup and
export**, choose what counts as screen time (**Social media only**, **YouTube only** or **All online time**) and
press **Import Online Time Diary**.

- Only the daily totals are read: no sites, page titles or searches.
- The hours go into **Screen time** as time on the PC, added to any phone time filled in automatically.
- A value you typed, or an automatic one you emptied, stays as it is. Before importing, the app shows how many days it
  found, how many will change and how many keep your value.
- The day of the export is imported too; importing a later backup updates it.
- The **Screen time** item must be visible: if it is hidden, show it again in **Items** first.

## Update to a new version

1. Download a backup.
2. Paste the new `Code.gs` and `index.html` over the old ones and save. Always update both.
3. **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The URL stays the same.

When you update from a version that did not check who opens the page, Google asks once more for authorization, this time to see your email address: accept as in step 3 of the setup. It uses the address only to check that whoever opens the page is you.

## If something goes wrong

- **"Not synced" at the top:** tap it to see why and retry. Changes stay on the device and are sent as soon as possible.
- **You edited the sheet by hand:** do not rename the headers and do not change the `item_id` column. In the sheet, **📓 Habit Tracker → Initialize / check sheet structure** recreates what is missing.
