# Zombified 2031

**One camp. Eight infected. Make every shot count.**

A bite-sized daily survival run set in a post-apocalyptic refugee camp. Clear
today's infected before the countdown reaches zero. The daily encounter is
shared by date, so everyone gets the same challenge; replay to beat your best
clear time.

## Play

- **Move:** WASD or arrow keys (touch directional pad on mobile)
- **Aim:** drag on the playfield
- **Fire:** Space (hold to fire) or the on-screen Fire button
- **Goal:** hit all eight infected before the 75-second timer runs out

The inline post shows the daily challenge and opens the full Three.js game when
you select **Enter the camp**.

## Development

Use Node.js 24 or newer, matching the `engines` requirement in `package.json`.

```sh
npm install
npm run dev
npm run test:types
npm run lint
npm run build
```

`npm run dev` launches the Devvit playtest. `npm run deploy` checks types and
lint before uploading the app.
