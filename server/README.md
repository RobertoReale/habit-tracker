# The access to Google in the browser

The page in the browser syncs without this folder too: every hour it asks Google again for the access, in a way that works only while the user is signed in to Google in that browser, and that [Google advises against](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow). The recommended way needs a secret, and a page that everybody can read has nowhere to keep one. This function keeps it.

It stores nothing and never sees the days: they go straight from the browser to the user's Google Drive. The lasting permission of Google is locked with the secret and stays in the user's browser, where it is of no use without this function. The Android app does not need it.

## Put it online, with the page, on Cloudflare Workers

The page and the function are at the same address, which nothing else shares: a browser keeps the days by address. The free plan is enough: the files of the page [do not count](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), and the function has [100,000 requests a day](https://developers.cloudflare.com/workers/platform/limits/), and each browser makes about one for every hour of use.

1. In [Google Cloud](https://console.cloud.google.com) → **Google Auth Platform** → **Clients** → the **Web application** client:
   - **Authorized redirect URIs** must have the address of `google.html` of the page;
   - under **Client secrets** copy the secret. If it is no longer shown, press **Add secret** and copy the new one.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create application** → **GitHub**, choose this repository, leave everything as proposed and press **Save and Deploy**. For a Worker that is already there: **Settings** → **Build** → **Connect**. Then, in **Settings** → **Build** → **Branch control**, choose the branch `published`: GitHub writes it only after the tests have passed. The name of the project must be the `name` in [`wrangler.jsonc`](../wrangler.jsonc): `habit-tracker`.
3. Open the new Worker → **Settings** → **Variables and Secrets** → **Add**: type **Secret**, name `GOOGLE_CLIENT_SECRET`, value the secret of step 1. Press **Deploy**.
4. Write the address of the Worker, `https://habit-tracker.<your name>.workers.dev/`, in `homepage` of [`package.json`](../package.json), and the same with `access` at the end in `accessServer`. Then `npm run build` and push.
5. Open the address: it must show the tracker, and with `/access` at the end `{"error":"method"}`.

`oldHomepage` is where the page was before: the files of `site-old/`, on GitHub Pages, bring the days from there. They change only once the new address answers.

For your own copy of the tracker, change `CLIENT_ID` and `PAGE` at the top of [`worker.mjs`](worker.mjs) too: a test checks that they match `package.json`.

If the function does not answer, the page goes back to the other way by itself. The function uses nothing that is only of Cloudflare, so it can move elsewhere.

## Optional in-app feedback (`/feedback`)

The same Worker also handles `POST /feedback` for voluntary user ideas, bug reports and periodic check-ins from both the web page and the Android app. Nothing is stored in a database: each message is forwarded immediately to whichever channel(s) you configure in **Settings → Variables and Secrets** on Cloudflare:

- **Telegram bot (recommended, free)**: set `FEEDBACK_TELEGRAM_TOKEN` and `FEEDBACK_TELEGRAM_CHAT_ID`.
- **Email via Resend**: set `FEEDBACK_RESEND_KEY` and `FEEDBACK_TO_EMAIL` (and optionally `FEEDBACK_FROM_EMAIL`).
- **Discord / generic webhook**: set `FEEDBACK_WEBHOOK_URL`.

You can also add a Cloudflare WAF rate-limiting rule on `/feedback` (in addition to the built-in per-isolate rate limiter and honeypot field).

## Optional anonymous active-user count (`/ping`, `/stats` & Cron report)

To count active users across Web, iOS and Android without storing personal data or IP addresses:

1. In the Cloudflare dashboard → **Storage & Databases** → **Workers KV** → **Create a namespace** (e.g. `habit-tracker-stats`).
2. Open the **`habit-tracker`** Worker → **Settings** → **Bindings** → **Add** → **KV namespace**:
   - **Variable name:** `STATS_KV`
   - **KV namespace:** `habit-tracker-stats`
3. In **Settings → Variables and Secrets → Add**, add a **Secret** named `STATS_SECRET` (any long random password you choose) so you can view stats on demand at:
   - `https://<your-worker>/stats?key=<STATS_SECRET>&format=text` (human-readable report)
   - `https://<your-worker>/stats?key=<STATS_SECRET>&notify=1` (also sends the report to your configured Telegram/Email/Webhook channel)
4. *(Optional, recommended)* In **Settings → Trigger Events → Cron Triggers → Add**, add a schedule such as `0 20 * * 0` (every Sunday at 20:00 UTC) or `0 20 * * *` (every evening) to receive the DAU/WAU/MAU & 7-day retention summary automatically on Telegram.

Each device sends at most one anonymous ping per UTC day (`anonId`, `platform`, `version`, `lang`, `daysBucket`) which auto-expires from KV after 65 days. Users can turn it off any time in **Settings → Help improve it → Anonymous usage count**.
