# Support engineer guide

How the photobooth works, how to find out what is wrong, and how to fix it. For installation, see the [setup guide](SETUP.md). For everyday use, see the [admin guide](ADMIN_GUIDE.md).

## How it fits together

| Part | What it is | Where |
| --- | --- | --- |
| Tablet app | The web app inside an Android shell (Capacitor). Works without internet | `src/booth`, `android/` |
| Admin site and guest page | The same web app on Cloudflare Workers | `src/admin`, `src/download` |
| Server | Supabase: database, two private file stores, three functions | `supabase/` |
| Printer | ESC/POS receipt printer. The app builds the print data, native code only carries it | `src/shared/escpos.ts`, `ThermalPrinterPlugin.java` |

What happens in a session:

1. The guest accepts the strip. The tablet stores it **locally first**, with a random 24-character link.
2. It prints, and shows the QR code at once.
3. In the background it uploads the pictures, and adds the database row last. Until that row exists, the guest page says "on their way".

Every 15 seconds the tablet **syncs**: it reports its status, fetches settings and templates, uploads waiting photos and log lines, and runs commands from the admin site. All remote actions therefore take up to 15 seconds.

## Start here

Work through these in order. Most problems show up by step 3.

1. **Admin site > Booths.** Is the booth online? What is in red?
2. **Admin site > Log**, with "Problems only" on. Look up the code in the table below.
3. **Send Test print and Test camera.** The result appears under the booth. This tells a hardware problem from an app problem.
4. **If the booth is offline**, someone must open the staff panel on the tablet: hold the top left corner of the home page for 3 seconds, enter the PIN. It shows the exact server error and a local log, without internet.
5. **Restart the app** from the staff panel or the admin site. This is safe: waiting photos are kept.
6. Still stuck: connect a computer (see "Deeper debugging").

> **Do not** uninstall the app, clear its storage or factory reset the tablet while uploads are waiting. That is the only copy of those photos.

## Log codes

| Code | Meaning | First thing to do |
| --- | --- | --- |
| `APP_START` | The app started | Many in a row without anyone restarting: the app is crashing. Check free storage, then use adb |
| `SYNC_FAILED` | The server could not be reached. Logged once per outage | See "Booth offline" |
| `UPLOAD_FAILED` | One session could not upload. It is retried every 15 seconds | See "Photos do not arrive" |
| `TEMPLATE_DOWNLOAD` | Artwork could not be fetched, so that template is hidden on the tablet | Upload the template again |
| `TEMPLATE_SIZE` | A template is not 945 × 2835 pixels, so the tablet hides it | Upload the artwork again at the right size |
| `BACKGROUND_DOWNLOAD` | A background could not be fetched. The built-in one shows | Upload the background again |
| `BACKGROUND_UNREADABLE` | The tablet cannot show a picture or clip, so the built-in page shows | Usually a video in HEVC (iPhone) format, or an iPhone in Low Power Mode, which blocks videos. Convert it to MP4 with H.264, for example `ffmpeg -i in.mp4 -an -c:v libx264 -pix_fmt yuv420p out.mp4`, and upload it again |
| `PRINT_FAILED` | A print failed. The message says why | See "Printing" |
| `CAMERA_FAILED` | The camera did not open, or stopped | See "Camera" |
| `SAVE_FAILED` | A session could not be stored on the tablet | Almost always full storage. Free some space |
| `COMMAND` | A remote command ran, with its result | |
| `SESSION` | A guest finished a session | |
| `WRONG_PIN` | Someone tried a wrong PIN. Five tries lock the keypad for a minute | |

## Problems and fixes

### Booth offline

Open the staff panel and read the **Server** line.

| Server line | Cause | Fix |
| --- | --- | --- |
| Failed to fetch, or a timeout | No internet, a Wi-Fi login page, or the Supabase project is paused | Open a website in the tablet's browser. If that works, check the project in the Supabase dashboard and restore it if paused |
| The tablet is not signed in | Password changed, account removed, signed out, or the account lost its `booth` role | Sign in again. If it says the account has no role, run `set_role` (setup guide, part 1) |
| This is an admin account | The wrong account was used | Sign out, then use the booth account |
| Invalid API key, or JWT errors | The app was built with the wrong keys, or they were changed | Correct the GitHub variables, build and install the new APK |

If the staff panel says "(demo)" next to the version, the APK was built without server settings. Set the GitHub variables and build again.

### Printing

First press **Test print** in the staff panel.

**Nothing comes out, with an error**

| Message | Fix |
| --- | --- |
| No printer is set up / is chosen | Staff panel > Printer: choose the connection and the printer |
| The USB printer is not connected | Check power, cable and adapter. Try the printer on a computer. The tablet must support USB host (OTG) |
| Android has not allowed the app to use the USB printer | Unlock the tablet from the staff panel, unplug the printer, plug it in and tick **Always** |
| The Bluetooth printer did not answer | Another phone may be connected to it. Switch the printer off and on. If needed, remove the pairing in Android Settings and pair again |
| No printer answered at ... | See "Network printer" below |
| Local network access was refused | Android Settings > Apps > Photobooth > Permissions: allow nearby devices |
| Out of paper | As it says. If the paper is fine, clean the paper sensor |
| The printer cover is open | Only app versions up to 0.5.3 say this. Printers without a cover can report it after a good print, so later versions ignore it. Update the app |
| Printing stopped part way | Usually power. Use the printer's own power supply and charge its battery. Over Bluetooth, move it closer |

**Something comes out, but wrong**

| Result | Cause | Fix |
| --- | --- | --- |
| Blank paper | The roll is upside down (only one side reacts to heat), or it is not thermal paper | Scratch the paper with a fingernail: the side that turns dark must face the print head |
| Pages of random letters | The printer does not understand the picture command | Press **Compare print methods** in the staff panel and choose a letter that prints well. If none does, the printer does not support ESC/POS graphics and cannot be used |
| The right side is cut off, or the picture is broken into stripes | Print width set too wide for this printer | Choose a smaller width: 640, 576, 512, 420, then 384 dots. The picture is scaled down to fit |
| Slices are missing at regular distances, so faces and letters look cut and pushed together | The printer keeps only part of each picture command. App versions up to 0.5.1 sent more than some printers can hold | Update the app to 0.5.3 or later. If it still happens, choose another **Print method**: E or C, then H or G |
| One side margin is wider than the other, though the template is even | The paper does not lie in the middle of the print head | Print a strip and measure the blank margin on both sides in mm. Set Staff panel > Printer > **Centre the print** to half the difference, towards the wider side. For example, 9 mm left and 6 mm right: 1.5 mm to the left. The print gets a little smaller, so that nothing is cut off |
| Faint light lines across the strip at regular distances, with nothing missing | The printer pauses between slices of the picture | Press **Compare print methods** in the staff panel, then choose the letter with the smoothest greys and an unbroken slanted line under **Print method**. For A, tick **Send the whole strip in one piece** instead. Print a full strip to confirm: a printer that manages the sample can still lose part of a full strip. If that happens, untick the box. If every letter shows lines and the printer uses Bluetooth, use a USB cable, because Bluetooth may be too slow to keep the paper moving |
| A wide empty margin on the right | Print width set too narrow | Choose a larger width. 945 is right for 80 mm at 300 dpi |
| Faces too dark or washed out | Tone | Admin site > Settings: Darkness in steps of 10, then Contrast |
| White lines along the paper | Dirty or worn print head | Clean it with isopropyl alcohol when cool |
| Pale, and slower and slower | Weak power supply or an overheated head | Use the original power supply, let it cool, lower Darkness |
| The strip is not cut | The printer has no cutter, or the option is off | Staff panel > Printer > **Cut the paper**. Without a cutter, switch it off and tear by hand |
| The strip did not come out, and the app says it printed | The cover may be open. The app does not check it, because some printers report it wrongly | Close the cover, then **Reprint last strip** |
| Prints fine, but the booth never notices missing paper | Many low-cost printers never report their status | Nothing to fix. Check the paper by eye |

**Network printer.** From a computer on the same network:

```
ping 192.168.1.50
printf 'hello\n\n\n\n\n' | nc -w 3 192.168.1.50 9100
```

If "hello" prints, the printer is fine: check that the tablet is on the same network and that the network does not keep devices apart (guest Wi-Fi often does). If the address changed, reserve it in the router and update it in the staff panel.

**Tell the app and the printer apart.** Run the printer's self-test (usually: hold the feed button while switching it on). If that looks bad, the problem is the printer. If it looks good, the problem is the connection or the settings.

**Sizes.** Templates, prints and finished strips are all 945 × 2835 pixels: 80 × 240 mm at 300 dpi. With the print width at 945, each pixel is one printer dot. At 203 dpi the same number of dots would be 118 mm wide, so such a printer needs a smaller print width, and the app scales the picture. The sizes are set in one place, `src/shared/slots.ts`.

### Camera

| Message or symptom | Fix |
| --- | --- |
| Not allowed to use the camera | Android Settings > Apps > Photobooth > Permissions > Camera: Allow |
| Another app is using the camera | Restart the tablet |
| No camera was found | Restart the tablet. Then try the tablet's own camera app. If that fails too, it is a hardware fault |
| Test camera says "very dark" | Something covers the lens, or the room is dark. Add a light next to the tablet |
| The "Look here" arrow points away from the camera | Admin site > Settings > **Camera position on the tablet** |
| Photos are blurry | Clean the lens. Place guests about 1 metre away |
| The camera image is grey or frozen | Update **Android System WebView** and **Chrome**, then restart |

### Photos do not arrive on the guest's phone

1. **Admin site > Booths:** are uploads waiting?
   - **Yes, and the booth is offline:** fix the connection. Uploads resume by themselves.
   - **Yes, and the booth is online:** find `UPLOAD_FAILED` in the log. "Quota" or "size" means that the Supabase storage is full. "Row-level security" means the wrong role.
   - **No:** go to step 2.
2. **Admin site > Photos:** find the session and open **Guest page**. If that works, the guest scanned an old or incomplete code. Send them this link.
3. If the guest page says "Cannot reach your photos", look at **Supabase > Edge Functions > download > Logs**. A missing function means `npx supabase functions deploy download`.
4. If the QR code opens the wrong address, `VITE_PUBLIC_URL` was wrong when the APK was built.
5. "These photos are gone" means that the link expired or an admin deleted them. They cannot be recovered.

### The link to a whole event does not work

1. The admin site says that links need a server update, or the page says "Cannot reach the photos" while guest pages work: run "Update the server" in the [setup guide](SETUP.md#update-the-server).
2. "This link does not work" means that it was not copied completely, or an admin switched it off. Make a new one.
3. Photos are missing: compare the times under **Shared event** with when the photos were taken, and check in **Booths** that no uploads are waiting.
4. Still "Cannot reach the photos": look at **Supabase > Edge Functions > album > Logs**.

The page shows full-size pictures, so a link sent to many guests uses much more of the Supabase plan's monthly transfer than single QR codes. Check **Usage** in the Supabase dashboard after a large event.

### Templates or backgrounds do not change

1. The tablet must be online. Changes take up to 15 seconds.
2. A template must have **Show in the booth** ticked.
3. Compare "Templates on the tablet" in Booths with the number switched on. If it is lower, look for `TEMPLATE_DOWNLOAD` in the log.

### A button in the picture does nothing, or the wrong thing

With **The picture already has the text and buttons** ticked, the app's buttons are invisible boxes on top of the picture.

1. **Admin site > Backgrounds:** check that each blue box covers its button. Move it and click **Save changes**.
2. Confirm only works once a template is chosen, or once a photo has been taken. Retake waits for the photo too.
3. If text shows twice, that box is unticked. If a plain photo shows no buttons at all, untick it.

The default boxes are in `src/shared/pages.ts`. Changes are stored under `layouts` in the settings row.

### Blurred edges beside a page picture

The picture's shape is too far from the screen's, or a blue box lies in the part that would be cut off. Move the box inward, or export the picture in the shape of the tablet's screen. The rule is `fitPicture` in `src/shared/slots.ts`.

### The website does not show the right thing

| What you see | Cause | Fix |
| --- | --- | --- |
| "Hello world" | Cloudflare still serves its starter Worker. This repository was never deployed there | Connect the repository and run a build (setup guide, part 2) |
| "Photobooth demo" | The site was built without the Supabase values | Add them under **Build variables and secrets**, not **Variables and Secrets**, and build again |
| An older version | The latest build failed | Cloudflare > the Worker > **Deployments**: open the failed build and read the end of its log |
| The build says the name must match | The Worker has another name than `wrangler.jsonc` | Put the dashboard's name in `wrangler.jsonc` and push |

### The tablet is locked, or not locked

These points are about the full lock from part 6 of the setup guide. A tablet that uses app pinning instead is described in the [admin guide](ADMIN_GUIDE.md#keep-guests-in-the-app).

- **Unlock for a while:** staff panel > **Unlock tablet**. Restarting the app locks it again.
- **Remove the lock for good:** staff panel > **Remove lock for good**, twice. This is needed before the app can be uninstalled.
- **"Screen lock: Off" in Booths:** the device-owner step was never done, or the app was reinstalled. Do part 6 of the setup guide again.
- **`dpm` says "already some accounts on the device":** remove all accounts in Android Settings, including Google and the maker's own, and try again.
- **PIN unknown:** it is in the admin site under Settings. An offline tablet uses the last PIN it received, or 2468 if it never synced.

## Deeper debugging

### Tablet, with a USB cable

Switch on Developer options and USB debugging, then:

```
adb devices                                    # is the tablet visible?
adb logcat -s Capacitor Capacitor/Console chromium AndroidRuntime
adb shell dumpsys package app.photobooth.kiosk | grep -E 'versionName|granted=true'
adb shell dumpsys device_policy | grep -i -A3 'device owner'
adb shell df -h /data                          # free storage
adb exec-out screencap -p > screen.png
```

A **debug build** can also be inspected from Chrome on the computer at `chrome://inspect`. Under **Application > IndexedDB > photobooth-tablet** you find the waiting sessions, settings, printer configuration and local log. Release builds do not allow this.

### Server

In the Supabase SQL editor:

```sql
-- Booths and when they were last seen
select name, last_seen, status from booths order by last_seen desc;

-- Problems in the last day
select e.at, b.name, e.code, e.message, e.detail
from events e join booths b on b.id = e.booth_id
where e.level <> 'info' and e.at > now() - interval '1 day' order by e.at desc;

-- One guest's session: the token is the last part of their link
select id, created_at, expires_at, print_status, deleted_at from sessions where token = 'PASTE-IT-HERE';

-- Commands that never finished
select b.name, c.kind, c.status, c.result, c.created_at
from commands c join booths b on b.id = c.booth_id where c.status in ('queued', 'running');

-- Did the nightly cleanup run?
select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;

-- Storage used, by store
select bucket_id, count(*), pg_size_pretty(sum((metadata->>'size')::bigint)) from storage.objects group by 1;
```

A session's link opens its photos, so treat it like a password: do not paste it into tickets or chats.

### Reproduce a problem on your computer

```
npm install
npm run dev:demo      # no server; printing is simulated
npm test              # print data, dithering, window detection
npm run e2e           # full guest and admin flows in a browser

npx supabase start    # needs Docker
npm run e2e:cloud     # permissions, uploads, outage, deletion
```

The first time, `npx playwright install chromium` fetches the test browser.

In the demo, open the browser console on the booth and type `__printerFault = 'The printer is out of paper.'` to see how the booth handles a printer fault.

## Routine tasks

| Task | How |
| --- | --- |
| Release a new version | Raise `version` in `package.json` and push to `main`. When the tests pass and a signing key is set, GitHub Actions puts the APK under **Releases**. Then follow "Upgrade the tablet app" in the [admin guide](ADMIN_GUIDE.md#upgrade-the-tablet-app). Waiting photos are kept |
| "App not installed" during an update | The new APK has a different signing key. Wait for uploads to reach 0, remove the lock, uninstall and set up again. Then add a signing key (setup guide, part 3) |
| Add a tablet | Create a booth account, give it the `booth` role, install the app and sign in |
| Add or remove an admin | Create or delete the user in Supabase, and use `set_role` for a new one |
| A tablet is lost or stolen | Delete its user in Supabase at once. That also removes the booth from the admin site, but keeps its photos. Then change the staff PIN |
| Delete one guest's photos on request | Admin site > Photos > Delete. The tablet's copy goes at its next sync |

## When you escalate

Include: the booth's name, the time with time zone, the app version (Booths), the log lines around that time, the test print and test camera results, the printer's model and connection, the tablet's model and Android version, and a photo of the screen or the strip.
