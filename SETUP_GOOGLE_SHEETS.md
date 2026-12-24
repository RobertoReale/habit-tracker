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
3. Confirm and authorize. Google warns that the app is not verified: that is expected, because you have just created it. Choose **Advanced → Go to…**.
4. In the last window copy the **URL** under **Web app** (it ends with `/exec`) and open it. You can always find it in **Deploy → Manage deployments**. The `Config_Items`, `Daily_Core` and `Daily_Log` tabs are created automatically.

> **Who has access** must be **Only myself**. Any other choice could let others read your data.

## 4. Put it on your phone

Open the same URL on your phone, with the same Google account.

- **Android (Chrome):** **⋮ → Add to Home screen**.
- **iPhone (Safari):** **Share → Add to Home Screen**.

It is a link to the page: depending on the phone it may open inside the browser. If you have several Google accounts and get an access error, open the page in a browser profile that uses only the right account.

**Reminder:** the app sends no notifications. Set a daily alarm or calendar event at the time you want to fill it in.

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
- A value you typed, or a field you emptied, stays as it is. Before importing, the app shows how many days it
  found, how many will change and how many keep your value.
- The day of the export is imported too; importing a later backup updates it.
- The **Screen time** item must be visible: if it is hidden, show it again in **Items** first.

## Update to a new version

1. Download a backup.
2. Paste the new `Code.gs` and `index.html` over the old ones and save. Always update both.
3. **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The URL stays the same.

## If something goes wrong

- **"Not synced" at the top:** tap it to see why and retry. Changes stay on the device and are sent as soon as possible.
- **You edited the sheet by hand:** do not rename the headers and do not change the `item_id` column. In the sheet, **📓 Habit Tracker → Initialize / check sheet structure** recreates what is missing.
