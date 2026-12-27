# Set up the tracker on Google Sheets

You need this only to have the same data on phone and PC. For one device, the [Android app](ANDROID_APP.md) or [`dist/tracker.html`](dist/tracker.html) work on their own.

You will end up with a private web page that saves to a Google Sheet of yours. It takes about ten minutes, **on a computer**.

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

On Android, the [app](ANDROID_APP.md#use-the-app-with-a-google-sheet) does more: a daily reminder, and sleep, steps, resting heart rate and time in apps that fill themselves in. On an iPhone, set a daily alarm or calendar event.

## Move your days to Google

In the local version, or in the Android app: **⚙ → Your data → Download backup**. In the Google version: **⚙ → Your data → Restore backup**. If there are already days there, you choose: **Put them together**, or **Keep only the backup**, which deletes them.

## Import older nights from Fitbit

New nights arrive by themselves through the Android app. This is only for the ones before you started. **⚙ → Your data → Bring in older data → Nights from Fitbit** accepts:

- the `sleep-….json` files from [Google Takeout](https://takeout.google.com), several at once if you like;
- a CSV with a date column and one with minutes or hours of sleep.

Before importing, the app shows how many nights it found and how many would replace an existing value.

## Import screen time from Online Time Diary

In the Online Time Diary browser extension, export a backup (a `.json` file). Then, in **⚙ → Your data → Bring in older data**, choose what counts as screen time (**Social media only**, **YouTube only** or **All online time**) and pick the file.

- Only the daily totals are read: no sites, page titles or searches.
- The hours go into **Screen time** as time on the PC, added to any phone time filled in automatically.
- A value you typed, or an automatic one you emptied, stays as it is. Before importing, the app shows how many days it
  found, how many will change and how many keep your value.
- The day of the export is imported too; importing a later backup updates it.
- The hours are added to the time in apps counted by the Android app. If you import them, leave Chrome out of the apps to count, or the same time may count twice.
- The **Screen time** item must be visible: if it is hidden, show it again in **Items** first.

## Update to a new version

1. Download a backup.
2. Paste the new `Code.gs` and `index.html` over the old ones and save. Always update both.
3. **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The URL stays the same.

When you update from a version that did not check who opens the page, Google asks once more for authorization, this time to see your email address: accept as in step 3 of the setup. It uses the address only to check that whoever opens the page is you.

## If something goes wrong

- **"Not synced" at the top:** tap it to see why and retry. Changes stay on the device and are sent as soon as possible.
- **You edited the sheet by hand:** do not rename the headers and do not change the `item_id` column. In the sheet, **📓 Habit Tracker → Initialize / check sheet structure** recreates what is missing.
