# Family Dashboard

A 4K portrait family dashboard for your Raspberry Pi.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Build the app:
   ```bash
   npm run build
   ```

3. Run the app:
   ```bash
   npm start
   ```

## Requirements

- Node.js (v18+)
- Electron 28+

## Configuration

The app is configured for:
- 4K resolution (3840 x 2160)
- Portrait mode orientation
- Fullscreen kiosk mode

## Building for Raspberry Pi

After building with `npm run build`, copy the `dist` folder to your Raspberry Pi.
