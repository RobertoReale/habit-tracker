# The access to Google in the browser

The page in the browser syncs without this folder too: every hour it asks Google again for the access, in a way that works only while the user is signed in to Google in that browser, and that [Google advises against](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow). The recommended way needs a secret, and a page that everybody can read has nowhere to keep one. This function keeps it.

It stores nothing and never sees the days: they go straight from the browser to the user's Google Drive. The lasting permission of Google is locked with the secret and stays in the user's browser, where it is of no use without this function. The Android app does not need it.

## Put it online with Cloudflare Workers

The free plan is enough: [100,000 requests a day](https://developers.cloudflare.com/workers/platform/limits/), and each browser makes about one for every hour of use.

1. In [Google Cloud](https://console.cloud.google.com) → **Google Auth Platform** → **Clients** → the **Web application** client:
   - **Authorized redirect URIs** must have the address of `google.html` of the page;
   - under **Client secrets** copy the secret. If it is no longer shown, press **Add secret** and copy the new one.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create application** → **GitHub**, choose this repository and set:
   - the name of the project: `habit-tracker-access`, the same as in [`wrangler.jsonc`](wrangler.jsonc);
   - the root directory (among the advanced settings): `server`.

   Then press **Save and Deploy**.
3. Open the new Worker → **Settings** → **Variables and Secrets** → **Add**: type **Secret**, name `GOOGLE_CLIENT_SECRET`, value the secret of step 1. Press **Deploy**.
4. Open the address of the Worker, `https://habit-tracker-access.<your name>.workers.dev`: it must show `{"error":"method"}`.
5. Write that address in `accessServer` of [`package.json`](../package.json), then build and publish the page.

For your own copy of the tracker, change `CLIENT_ID` and `PAGE` at the top of [`worker.mjs`](worker.mjs) too: a test checks that they match `package.json`.

If the function does not answer, the page goes back to the other way by itself. The function uses nothing that is only of Cloudflare, so it can move elsewhere.
