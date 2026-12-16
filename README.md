# Family Dashboard

A 4K portrait family dashboard built with Electron, designed for a vertical Raspberry Pi display (`2160 x 3840`).

## Features

- **Live Clock & Date**: 24-hour clock and formatted date updated every second.
- **Current Weather & 5-Day Forecast**: Powered by the [Open-Meteo](https://open-meteo.com/) API, refreshed every 15 minutes.
- **Responsive Portrait Layout**: Uses viewport-width (`1vw`) scaling so the UI scales cleanly from the 540×960 development window to a 4K portrait display.
- **Calendar Section**: Bottom 34% reserved for upcoming calendar integration.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure your location by copying `.env.example` to `.env` and setting your coordinates:
   ```bash
   cp .env.example .env
   ```
   ```env
   LATITUDE=40.712776
   LONGITUDE=-74.005974
   ```

3. Run the app:
   ```bash
   npm start
   ```

## Scripts

- `npm start` — Launch the Electron app (`electron main.js`).
- `npm run start:windowed` — Launch with Electron debug logging enabled.
- `npm run build` — Package an unpacked build into `dist/` using `electron-builder --dir`.

## Requirements

- Node.js (v18+)
- Electron 28+

## Building for Raspberry Pi

After building with `npm run build`, copy the `dist/` output to your Raspberry Pi. For production kiosk use, update the `BrowserWindow` options in `main.js` (e.g., `fullscreen: true`, `frame: false`, and remove `openDevTools`).
