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

> The deployment you open in the browser must have **Who has access: Only myself**. The only one that may be open to anyone is the one for the phone app, described below: it shows no page and works only with a secret key.

## 4. Put it on your phone

Open the same URL on your phone, with the same Google account.

- **Android (Chrome):** **⋮ → Add to Home screen**.
- **iPhone (Safari):** **Share → Add to Home Screen**.

It is a link to the page: depending on the phone it may open inside the browser. If you have several Google accounts and get an access error, open the page in a browser profile that uses only the right account.

**Reminder:** the app sends no notifications. Set a daily alarm or calendar event at the time you want to fill it in.

## Connect a phone app

A phone app cannot sign in to a page that is for you only, so it needs a second deployment of the same script, protected by a key.

1. In Apps Script: **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Copy its **URL**.
2. In the sheet: **📓 Habit Tracker → Connect phone app**. Copy the key it shows (64 characters).
3. Enter the URL and the key in the phone app.

Why it is safe:

- The new address shows no page: whoever opens it reads "This page is private.". Any request without the right key gets "Not allowed." and the sheet is not touched.
- Only a fingerprint of the key (its SHA-256) is kept with the sheet, so the key cannot be read back, not even by you. If you lose it, connect again.
- The first deployment stays **Only myself**: it is still the one to open in the browser.

Do not share the key or the address of the second deployment: with both, anyone can read and change your data.

**Connect phone app** again creates a new key and the old one stops working; it asks first. **📓 Habit Tracker → Disconnect phone app** deletes the key: from that moment the phone app gets "Not allowed.". To close the address too, archive the second deployment in **Deploy → Manage deployments**.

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
3. **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. The URL stays the same. If you connected a phone app, do the same for its deployment.

When you update from a version without the phone app, the page asks once more for authorization, this time to see your email address: accept as in step 3 of the setup. It uses the address only to check that whoever opens the page is you.

## If something goes wrong

- **"Not synced" at the top:** tap it to see why and retry. Changes stay on the device and are sent as soon as possible.
- **You edited the sheet by hand:** do not rename the headers and do not change the `item_id` column. In the sheet, **📓 Habit Tracker → Initialize / check sheet structure** recreates what is missing.
