# Admin guide

For the person who runs the photobooth: choosing templates and backgrounds, looking after an event and helping guests. No technical knowledge needed.

Open the admin site in any browser and sign in. Your support engineer gives you the address and your account. Changes you save reach the tablet within about 15 seconds, as long as it is online.

## What guests see

1. They tap **Tap to start**.
2. They tap a template, which starts to glow, and then **Confirm**. Each one shows how many photos it takes.
3. The booth counts down and takes a photo. After each one they choose **Retake** or **Next photo**.
4. They see the strip as it will print. They choose how many copies they want, for example one for each person, with **−** and **+**. Then they can print it, retake one photo or retake all.
5. **Your receipt is printing** shows while the strip prints.
6. A QR code appears. Scanning it opens a page with the photos in colour.

![The guest screens](images/guest.jpg)

If nobody touches the screen for a minute, the booth starts over by itself.

## Templates

A template is the artwork around the photos. **The artwork decides how many photos are taken:** one transparent window is one photo, so artwork with 3 windows takes 3 photos.

### Make the artwork

Use any design tool that can export a PNG with transparency, such as Canva (paid plan), Photoshop or Figma.

- Make it exactly **945 × 2835 pixels**, whether it holds 1, 2 or 3 photos. That is 80 × 240 mm on paper. Artwork of the same shape is resized. Any other shape is refused, because it would be stretched or cut off.
- Leave a **fully transparent window** for each photo: 1, 2 or 3 of them.
- Use strong black shapes and large text. The strip prints in black and white, so pale colours turn into dots or vanish. The download keeps your colours.
- Export as **PNG with a transparent background**. A JPG has no transparency.

### Upload it

1. Open **Templates** and click **Upload artwork**.
2. Check the line at the top, for example **"3 photos found"**, and the numbered blue boxes. Guests take the photos in that order.
3. If something is off:
   - drag a box to move it, or drag its corner to resize it
   - use the arrows to change the order
   - use **Remove** or **Add a photo slot** to change the number of photos
4. Give it a name, keep **Show in the booth** ticked and click **Save template**.
5. Click **Test print** next to it to see it on paper with sample faces.

The finished strip that guests download has the same size, 945 × 2835 pixels, in colour. The single photos keep the camera's own size.

![Editing a template](images/editor.jpg)

### Look after your templates

- Untick **Show in the booth** to hide a template without losing it.
- The arrows set the order guests see.
- **Delete** cannot be undone. Photos already taken with it are kept.
- **Add sample templates** adds three ready-made designs with 1, 2 and 3 photos.

## Backgrounds

Six pages can each have their own picture: the **home**, **template selection**, **camera**, **print**, **printing** and **thank-you** page. A page without a picture shows the built-in design.

1. Open **Backgrounds** and click **Choose a picture** for the page you want.
2. Choose how the picture works:
   - **The picture already has the text and buttons** ticked (the normal choice for a finished design): the app hides its own text and buttons on that page. Continue with step 3.
   - Unticked, for a plain photo or pattern: the app draws its own text and buttons on top. Check both previews, because the edges are cut off to fill the screen. Go to step 4.
3. Drag each blue box over the matching part of your picture, and drag its corner to resize it. Guests do not see the boxes. They show the app where to put the camera, the strip and the QR code, and where a touch counts as Confirm or Back. They start in the right place for a standard 800 × 1280 design.
4. Click **Save background**, or **Save changes** if you only moved boxes.

Click **Use the built-in background** to go back to the original.

### The printing page can move

The printing page takes a video or a GIF as well as a still picture. It plays without sound and without any video controls, so it looks like part of the booth.

- Use an **MP4 with H.264** (best), WebM or GIF, up to 15 MB. A GIF is much larger than an MP4 of the same clip and looks rougher.
- The page stays until the strip has printed **and** the clip has played once, for up to 20 seconds. If printing takes longer, the clip starts again. A clip of 5 to 10 seconds works well, because guests wait for it every time.
- A GIF or a still picture shows for at least 5 seconds.
- If the print fails, the page ends at once and guests get their QR code with a message.
- The built-in page is the "Your Receipt Is Printing" clip, 10 seconds long. It is an animated picture, not a video, so it plays on every phone and tablet. It also shows if the device cannot play your clip. iPhones may refuse videos in Low Power Mode.
- On the camera page, the Retake and Confirm buttons in your picture light up when guests can use them.

- On the camera page, a white arrow with pulsing rings shows guests where the camera is. The arrow fades out when the countdown starts, and the rings keep pulsing until the photo is taken. They also show on top of your own picture. You can move them to another side or switch them off under **Settings**.

### Tips for designs with their own buttons


- Use the shape of the tablet's screen, for example 800 × 1280 for an upright 10-inch tablet. Twice that size, 1600 × 2560, looks sharper. The picture always fills the screen. If its shape differs, a little is cut off at the top and bottom, or at both sides, so keep text and buttons away from the edges. For an OPPO Pad 3 (7:5), 2000 × 2800 fits exactly, and an 800 × 1280 design loses about 4% at the top and 8% at the bottom. Only when that would cut off a blue box or more than a fifth of the picture does the whole picture show instead, with blurred edges.
- The camera fills its whole blue box. If the photo window of the chosen template has another shape, four corner marks show what the strip will keep. Drag the box over the full camera area of your picture, so no frame shows around it.
- **Leave the template area of the template selection page empty.** The booth draws your real templates there, with the background showing through their windows. If the picture also contains strips, they only line up while the same templates are switched on, in the same order.
- Leave plain space for the camera, the finished strip, the number of copies and the QR code.
- **On the print page the app draws the number of copies itself**, as a white shape with **−** and **+**, because the number changes. It stands to the right of the strip. Drag the blue box **Copies** to move or resize it: a tall box stacks the buttons, a wide box puts them side by side. Your picture does not need anything for it.
- The home and thank-you pages need no button box: guests can tap anywhere.
- Messages that guests must see still appear, such as "Still there?" and printer or camera problems.

![Changing a background](images/backgrounds.jpg)

## Photos

**Photos** shows every strip, newest first.

- **Guest page** opens the page the guest sees. Use it when someone lost their QR code.
- **Reprint** prints the strip again. It works for the last 50 sessions on that tablet.
- **Delete** removes the photos everywhere and closes the guest's link. Use it when a guest asks. It cannot be undone.

### Share all photos of an event

At the top of **Photos**, **Share an event** gives you every photo of an event in one go. **From** and **Until** start at your latest event. Check the number of strips below them, and change the times if it looks wrong.

**As a link**

1. Type a name, such as "Anna and Ben's wedding". People see it at the top of the page.
2. Click **Create link**, then **Copy link**, and send it to the organiser or the guests. They need no account.
3. They can look through the strips, save single ones or download everything.

Anyone with the link can see **every** guest's photos, and can pass the link on. Ask the organiser before you send it to all guests. **Switch off** closes the link and keeps the photos. A photo you delete also disappears from the link. If you make the link during the event, new photos join it until the time under **Until**.

**In Dropbox, Google Photos or another service**

1. Click **Download strips**, or **Download strips and single photos**. Use a computer and keep the page open until it says how many pictures were saved. A large event comes as several zip files. If the browser asks to allow several downloads, allow it.
2. Unzip the file: double-click it on a Mac, or right-click it and choose **Extract All** on Windows.
3. Drag the folder into Dropbox or Google Photos, and share it from there.

The link stops working when the photos are deleted, normally after 30 days. A copy in Dropbox or Google Photos stays, so make one if the organiser wants to keep everything.

### When photos are deleted

Photos are deleted automatically after 30 days. You can change that under Settings, for photos taken from then on.

## Settings

| Setting | What it does |
| --- | --- |
| Event name | Shown on the home page |
| Countdown | Seconds before each photo |
| Start over after | How long the booth waits when nobody touches it |
| Show the QR code for | How long guests have to scan it |
| Camera position on the tablet | Where the white arrow points before each photo. Choose the side that has the camera while the tablet stands in the booth. On an upright OPPO Pad 3 that is the middle of the right side, which is the default. If you turn the tablet upside down, choose the left side |
| Mirror the photos | Saves photos as in a mirror. Writing then reads backwards |
| Let guests choose how many copies | Shows **−** and **+** on the print page. Untick it to print the same number every time |
| Most copies guests can choose | The highest number on the print page, from 2 to 10. It starts at 6. Each copy uses about 25 cm of paper |
| Copies of each strip | The number guests start from. If they cannot choose, the number printed every time |
| Darkness | Higher if faces look washed out, lower if they look muddy |
| Contrast | Higher if the strip looks flat and grey |
| Also print the QR code | Adds the code below the picture. The strip then gets about 5 cm longer than 240 mm, so leave it off for pre-cut paper |
| Keep photos for | Days until photos are deleted |
| Staff PIN | Opens the staff panel on the tablet. **Change it before your first event** |

After changing darkness or contrast, wait 15 seconds and send a **Test print** from **Booths**.

## Event day

**Before guests arrive**

1. Plug in the tablet and the printer, and load a new paper roll.
2. In **Booths**, check that the booth says **Online**, the printer shows no problem and nothing is in red.
3. Click **Test print** and **Test camera**.
4. Take one full session yourself and scan the QR code.
5. Pin the app, so that guests cannot leave it: see below.

**During the event**

Look at **Booths** now and then. Anything that needs attention is in red.

**The staff panel on the tablet** works even without internet. On the home page, hold the **top left corner** for 3 seconds and enter the PIN. From there you can test the printer and camera, reprint the last strip and restart the app.

### Keep guests in the app

Android can pin one app to the screen. Guests then cannot switch to another app or open the settings. Menu names differ between tablets and Android versions. If you cannot find one, type "pin" into the search box at the top of the tablet's Settings.

**Set up once**

1. In the tablet's **Settings**, set a screen lock password or PIN. Use another number than the booth's staff PIN, and do not share it with guests.
2. In **Settings**, search for "pin" and open **App pinning** (also called **Screen pinning**). Switch it on.
3. If there is an option to ask for the PIN or password before unpinning, switch it on. Without it, anyone who knows the gesture can leave the app.
4. In the admin site under **Settings**, change the staff PIN if it is still 2468.

**Pin the app, before each event**

1. Set up the printer and camera, take a test session, and go back to the booth's home page.
2. Open the recent apps: swipe up from the bottom edge to the middle of the screen and hold. The first swipe may only bring back the navigation bar, so swipe again. With buttons at the bottom, tap the recent apps button.
3. Tap the photobooth's icon above its picture, or the menu with the dots beside it, and tap **Pin**.
4. Try to leave the app yourself, to be sure that it asks for the password.

**Unpin it**

Swipe up from the bottom edge and hold. With buttons at the bottom, hold **Back** and **Recent apps** together. Then enter the tablet's password.

**Good to know**

- **Pin the app again after every restart of the tablet.** Pinning ends when it switches off.
- Pinning does not block the power and volume buttons. Cover them with the stand if you can.
- Unpin before you install a new version of the app.
- For a stronger lock that also returns after a restart, ask your support engineer for part 6 of the setup guide. It needs a computer once.

## Upgrade the tablet app

Only the app on the tablet needs this. The admin site and the guests' download page upgrade by themselves. It takes about 5 minutes. Do it a day or more before an event, not on the day.

**Do not uninstall the old app.** The new version installs over it and keeps the booth's sign-in, the printer settings and photos that are waiting to upload.

1. On the tablet, unpin the app if it is pinned (see "Keep guests in the app"). If your tablet uses the full lock, open the staff panel and tap **Unlock tablet**.
2. In the staff panel, note the **App version**, and check that **Uploads waiting** is 0. If it is not, connect to Wi-Fi and tap **Sync now**.
3. Open the tablet's browser and go to this address. Save it as a bookmark for next time:

   **https://github.com/mgiang2015/photobooth/releases/latest/download/photobooth.apk**

4. The browser downloads **photobooth.apk**. If it warns about this type of file, choose to keep it.
5. Open the downloaded file. The first time, Android asks to allow installing apps from the browser: tap **Settings**, switch it on and go back. If Android offers to scan the app, let it.
6. Tap **Update**, wait until it is done, and tap **Open**.
7. In the staff panel, check that the **App version** has changed and the printer is still set.
8. Tap **Test print** and **Test camera**, take one full session and scan the QR code.
9. Pin the app again.

| What you see | What to do |
| --- | --- |
| "App not installed", or a message about a conflict | Stop, and **do not uninstall**. Send your support engineer a photo of the message |
| Android asks to **Install** instead of **Update** | The app is not on this tablet yet. After installing, sign in and set the printer: ask your support engineer |
| The app version is still the old one | You opened an older download. Delete the old photobooth files under Downloads, and start again at step 3 |
| Something does not work after the upgrade | Restart the tablet. If that does not help, contact support |

## When something goes wrong

| What you see | What to do |
| --- | --- |
| "The strip did not print" | Check paper, lid, power and cable, then tap **Try printing again**. The photos are safe either way |
| The strip comes out blank | The paper is in upside down. Turn the roll over |
| "Only 2 of 4 copies printed" | Load paper, then tap **Print the other 2**. The booth prints only the missing copies. If the last strip came out cut short, print one more with **Reprint last strip** in the staff panel |
| Paper ran out | Load a roll. Then use **Reprint last strip** in the staff panel, or **Reprint** in Photos |
| "The camera is not working" | Tap **Try again**. If that fails, restart the app from the staff panel |
| The guest's page says the photos are on their way | The tablet is offline. The link works by itself once the internet is back. The guest should keep it |
| The booth says **Offline** | Check the tablet's Wi-Fi. Guests can keep taking and printing photos meanwhile |
| A new template does not appear | Check that **Show in the booth** is ticked and that the booth is online |
| "No templates yet" on the tablet | Switch on at least one template |
| Guests can leave the app | It is not pinned, for example after a restart. See "Keep guests in the app" |
| You forgot the PIN | It is shown in the admin site under Settings |

**Never uninstall the app or clear its data while photos are waiting to upload.** That deletes them. The number is shown in **Booths** as "Uploads waiting".

If this does not solve it, contact support. Send them the booth's name, the time it happened, and a photo of the screen or the strip.
