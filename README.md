# Photobooth

A photobooth for an Android tablet and a receipt-style thermal printer. Guests choose a template, take 1, 2 or 3 photos, print a black-and-white strip and scan a QR code for the colour photos.

- **Booth** (`/booth`, or the Android app): guest screens and a PIN-protected staff panel
- **Admin site** (`/admin`): templates, backgrounds, photos, booth status, remote tests, log
- **Download page** (`/p/...`): what the QR code opens
- **Event page** (`/e/...`): every photo of one event, for whoever gets the link

## Try it without any account

```
npm install
npm run dev:demo
```

Open http://localhost:5173. Photos stay in the browser and printing is simulated.

## Guides

- [Admin guide](docs/ADMIN_GUIDE.md): templates, backgrounds, event day
- [Support engineer guide](docs/SUPPORT_GUIDE.md): how it works, log codes, debugging steps
- [Setup guide](docs/SETUP.md): server, website, Android app, printer, kiosk lock

## Status

The booth, admin site, server and permissions are covered by automated tests with a simulated camera and printer. The Android app compiles, but printing, camera and kiosk lock still need a test on a real tablet and printer.
