# Family Dashboard

A 4K portrait family dashboard built with Electron, designed for a vertical Raspberry Pi display (`2160 x 3840`).

## Features

- **Live Clock & Date**: 24-hour clock and formatted date updated every second.
- **Current Weather & 5-Day Forecast**: Powered by the [Open-Meteo](https://open-meteo.com/) API, refreshed every 15 minutes.
- **Responsive Portrait Layout**: Uses viewport-width (`1vw`) scaling so the UI scales cleanly from the 540×960 development window to a 4K portrait display.
- **Google Photos Background Slideshow**: Cycles through photos from a shared Google Photos album link in `.env` (cropped to fit the window with a smooth crossfade, falling back to the local forest image).
- **Calendar**: Two-week view (Monday–Sunday, this week and next) powered by local `.ics` files in `calendars/` and/or private iCal feed URLs in `.env`, refreshed every 15 minutes.
- **Night Mode & Art Gallery**: Dims overall screen brightness between `NIGHT_MODE_START` and `NIGHT_MODE_END` (24-hour `HH:MM`) and optionally replaces the calendar with an art gallery slideshow from `NIGHT_GALLERY_ALBUM_URL` (displaying 1 landscape photo or 2 portrait photos side-by-side).

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure your location (and optional iCal feed URLs) by copying `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   ```env
   LATITUDE=40.712776
   LONGITUDE=-74.005974
   # Optional: Google Calendar "Secret address in iCal format" URLs
   CALENDAR_1=Personal|https://calendar.google.com/calendar/ical/.../basic.ics
   CALENDAR_2=Work|https://calendar.google.com/calendar/ical/.../basic.ics
   # Optional: Google Photos shared album link & slideshow interval (seconds)
   GOOGLE_PHOTOS_ALBUM_URL=https://photos.app.goo.gl/...
   PHOTO_INTERVAL=30
   # Optional: Night Mode (24h HH:MM) & Art Gallery album
   NIGHT_MODE_START=21:00
   NIGHT_MODE_END=07:00
   NIGHT_GALLERY_ALBUM_URL=https://photos.app.goo.gl/...
   NIGHT_GALLERY_INTERVAL=60
   # Optional: Enable 1.5s fade transitions (defaults to false)
   FADE_TRANSITIONS=false
   ```

3. Optional: Drop any `.ics` files into the `calendars/` directory (gitignored). Both local `.ics` files and `.env` iCal URLs are merged automatically with distinct colors.

4. Run the app:
   ```bash
   npm start
   ```

## Scripts

- `npm start` — Launch in a 540×960 portrait debug window with DevTools.
- `npm run start:kiosk` — Launch in fullscreen kiosk mode (for the 4K portrait TV).
- `npm run start:windowed` — Launch in debug mode with Electron debug logging enabled.
- `npm run build` — Package an unpacked build into `dist/` using `electron-builder --dir` (packaged builds default to kiosk mode; pass `--dev` to force debug window).
- Pass `--night-mode` (e.g. `npm start -- --night-mode`) or set `FORCE_NIGHT_MODE=true` to force Night Mode on startup for testing.
- Pass `--weather-effect=rain`, `--weather-effect=snow`, or `--weather-effect=fog` (e.g. `npm start -- --weather-effect=snow`) or set `FORCE_WEATHER_EFFECT` to preview ambient weather effects. Lightweight mode (fewer particles, static mist for fog) is enabled by default (`WEATHER_EFFECTS_LIGHTWEIGHT=true`); set `WEATHER_EFFECTS=false` in `.env` to disable effects completely.

## Requirements

- Node.js (v18+)
- Electron 28+

## Building for Raspberry Pi

After building with `npm run build`, copy the `dist/` output to your Raspberry Pi. Packaged builds automatically launch in fullscreen kiosk mode, or you can run `npm run start:kiosk` directly from source.
