# Setup guide

For the engineer who installs the photobooth. Do the parts in order. Allow about an hour, most of it waiting.

You need: a computer with [Node.js 24](https://nodejs.org), a [Supabase](https://supabase.com) account, a [Cloudflare](https://dash.cloudflare.com) account, access to this GitHub repository, an Android tablet (Android 8 or later) and an ESC/POS receipt printer.

## 0. Try it first, without accounts

The app runs in **demo mode** when no server is configured. Everything stays on the device, and QR links only open on that device.

- In a browser: `npm install`, `npm run dev:demo`, then open http://localhost:5173.
- On the tablet: install the APK from part 4 before doing parts 1 to 3. This is the quickest way to test your printer.

## 1. Server (Supabase)

1. Create a project at supabase.com. Pick the region closest to your events.
2. On your computer, in this repository:

   ```
   npm install
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push --remote
   npx supabase functions deploy download cleanup album
   ```

   The project ref is the part before `.supabase.co` in the project's address. `--remote` sends the database changes to that project. Without it, the command looks for a database on your own computer and stops with "connection refused". It may ask for the database password you chose when you created the project.
3. In the Supabase dashboard, open **Authentication > Sign In / Providers** and switch off **Allow new users to sign up**.
4. Open **Authentication > Users > Add user > Create new user** and create two kinds of account, with **Auto Confirm User** on:
   - one for each admin, with their own email address
   - one for each tablet, for example `booth1@yourcompany.com`, with a long password
5. Open **SQL Editor** and give each account its role:

   ```sql
   select private.set_role('you@yourcompany.com', 'admin');
   select private.set_role('booth1@yourcompany.com', 'booth');
   ```

6. Set up the daily deletion of expired photos. Choose a long random secret, then on your computer run `npx supabase secrets set CRON_SECRET=THE-SECRET`, and in the SQL editor run:

   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;
   select cron.schedule('photobooth-cleanup', '15 3 * * *', $$
     select net.http_post(
       url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/cleanup',
       headers := '{"Content-Type": "application/json", "x-cron-secret": "THE-SECRET"}'::jsonb,
       body := '{}'::jsonb
     )
   $$);
   ```

   The time is in UTC. Cleanup also runs each time an admin opens the admin site.

### Update the server

The website updates itself after every push to `main`, but the server does not. When a new version changes the server, run these in an up-to-date copy of this repository (`git pull` first). Running them again does no harm:

```
npm install
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase db push --remote
npx supabase functions deploy download cleanup album
```

Links to a whole event (**Photos > Share an event**) need this once on servers set up before 28 December 2026.

Supabase's free plan pauses a project after a week without activity. Move to the paid plan before a real event.

## 2. Website (Cloudflare Workers)

The repository contains the Cloudflare settings in `wrangler.jsonc`. Cloudflare builds and publishes the site again after every push to `main`.

1. In the Cloudflare dashboard, open **Workers & Pages** and connect this repository:
   - **No Worker yet**: choose **Create application > GitHub**, pick this repository, keep the name `photobooth` and select **Save and Deploy**.
   - **A Worker called `photobooth` exists already**: open it, then **Settings > Builds > Connect**, and pick this repository. The first build starts with the next push to `main`.
2. Keep the branch `main` and the deploy command `npx wrangler deploy`. Leave the build command and the root directory empty: the deploy command builds the app itself.
3. Open the address, `https://photobooth.YOUR-NAME.workers.dev`. Until the server is connected it shows **Photobooth demo**, with links to the booth and the admin site. In demo mode nobody signs in, and everything stays in the visitor's own browser.
4. When part 1 is done, open the Worker's **Settings > Build > Build variables and secrets** and add the values below. The first two are in Supabase under **Project Settings > API Keys** and **Data API**.

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://YOUR-PROJECT-REF.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | the publishable (or anon) key, **never** the secret or service role key |
   | `VITE_PUBLIC_URL` | the site's own address, for example `https://photobooth.YOUR-NAME.workers.dev` |

   Do not use the other page called **Variables and Secrets**. Those values arrive after the app is built, so the app never sees them.
5. Build again (retry the latest build, or push a commit), open the address and sign in with an admin account.

The Worker's name in the dashboard and `name` in `wrangler.jsonc` must be the same.

## 3. Signing key for the Android app

Android only updates an app when both versions are signed with the same key. Without one, every update means uninstalling first, which deletes photos that are still waiting to upload.

1. Create the key once and keep a safe copy of the file and its password:

   ```
   keytool -genkeypair -keystore photobooth.jks -alias photobooth -keyalg RSA -keysize 2048 -validity 10000
   ```

2. In GitHub, open **Settings > Secrets and variables > Actions**. Add these **secrets**:
   - `ANDROID_KEYSTORE_BASE64`: the output of `base64 -w0 photobooth.jks` (on a Mac: `base64 -i photobooth.jks`)
   - `ANDROID_KEYSTORE_PASSWORD`: the password
3. On the **Variables** tab, add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_PUBLIC_URL` with the values from part 2.

## 4. Android app

1. In GitHub, open **Releases** and download **photobooth.apk** from the newest one. Without a signing key there are no releases: open **Actions > Build and test** instead, choose the newest successful run on `main` and download **photobooth-apk**. Use **Run workflow** to build again after changing variables.
2. Copy `photobooth.apk` to the tablet (unzip a download from Actions first) and open it. Allow installing from this source when Android asks.
3. Open the app and allow the camera.
4. Hold the **top left corner** of the home page for 3 seconds and enter the PIN **2468**.
5. Under **Booth account**, sign in with the tablet's booth account. The booth appears in the admin site within 15 seconds.

To build it yourself instead, install Android Studio, create `.env.local` from `.env.example` and run `npm run android:apk`.

## 5. Printer

1. Connect it:
   - **USB**: plug it in, with a USB-C adapter or a powered hub. When Android asks to open Photobooth, tick **Always** and tap OK. Do this before part 6, because the locked screen can hide the question.
   - **Bluetooth**: pair it in Android Settings first. The code is usually 0000 or 1234.
   - **Network**: print the printer's self-test page to find its IP address (usually: hold the feed button while switching it on). Reserve that address in the router.
2. In the staff panel, under **Printer**, choose the connection, search for the printer or type its address, and choose the **print width**. It starts at 945 dots, which is 80 mm at 300 dpi. Check the printer's resolution: at 203 dpi, choose 576 or 640.
3. Tap **Test print**. Check that the border is complete on all four sides, the grey steps are visible and the face is clear. If not, see "Printing" in the [support guide](SUPPORT_GUIDE.md).
4. In the staff panel, press **Compare print methods** and choose the letter that prints smoothest under **Print method**. For A, tick **Send the whole strip in one piece**.
5. Tune **Darkness** and **Contrast** in the admin site under Settings, and test again.

## 6. Lock the tablet

This stops guests from leaving the app, and starts the booth by itself after a restart.

A simpler way without a computer is Android's app pinning: see "Keep guests in the app" in the [admin guide](ADMIN_GUIDE.md#keep-guests-in-the-app). It is weaker, and staff must pin the app again after every restart.

1. On the tablet, remove every account under **Settings > Accounts**, including Google. Android refuses the next step otherwise.
2. Switch on **Developer options** (tap the build number 7 times) and **USB debugging**, and connect the tablet to a computer with [adb](https://developer.android.com/tools/adb).
3. Run:

   ```
   adb shell dpm set-device-owner app.photobooth.kiosk/.AdminReceiver
   ```

4. Close and open the app. It is now locked. Staff can unlock it from the staff panel.
5. Switch USB debugging off again.

## 7. Before the first event

- [ ] Change the staff PIN in the admin site under Settings
- [ ] Take a full session, scan the QR code with a phone on mobile data, and download the photos
- [ ] Switch Wi-Fi off, take a session, switch it on and check that the photos arrive
- [ ] Switch the printer off during a session and check that the booth says the strip did not print
- [ ] Restart the tablet and check that the booth comes back by itself
- [ ] Pack spare paper, chargers and a second way online, such as a phone hotspot
