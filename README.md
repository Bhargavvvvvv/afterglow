<h1 align="center">Afterglow</h1>
<p align="center"><em>Letters that reveal themselves in sunlight or moonlight.</em></p>
<p align="center"><a href="https://dearafterglow.pages.dev/">Open a letter</a></p>

<p align="center">
  <img src="docs/moonmail.jpg" width="49%" alt="Mira’s Moonmail envelope with a silver wax seal and a sprig of lavender">
  <img src="docs/sunmail.jpg" width="49%" alt="Sunlight revealing a handwritten reply to Mira">
</p>

Choose **Sunmail** or **Moonmail**, write a letter and select **Create link**. Share it with someone you trust. Each link lasts 30 days.

Tap the wax seal to unfold a blank sheet. Allow location and compass access on your phone. Hold the screen toward the light for four seconds to bring out the ink. Turn away and the words fade. It works indoors and through clouds.

- **Sunmail** opens when the sun is up. Keep your back to the sun.
- **Moonmail** opens after sunset while the moon is above your horizon.
- **Bhargav’s welcome letter** matches your local sky. At night, if the moon is below the horizon, turn toward its compass direction with your phone upright.
- **Personal links and draft previews** always use the chosen light and its usual visibility rules. Previewing a draft keeps its text on your device.

## Run locally

With Node.js 24 and npm installed, run

```sh
npm ci
npm test
npm run dev
```

Open [localhost:8788](http://localhost:8788/). Wrangler uses local D1 storage. For phone testing, use HTTPS and a browser with an absolute compass reading.

## How it works

The Pages Function uses server time and [SunCalc](https://github.com/mourner/suncalc) to check the sky against rounded coordinates. It releases the message within 15° of alignment. Turning away clears personal text after the fade. Turning back triggers a fresh check. Location and direction stay out of the database.

D1 stores encrypted letters. **Anyone with the full link can try to read the letter.** The sender’s name appears on the envelope. Location and phone readings can be simulated, so use a private channel to send the link.

New links carry the key after `#`, keeping it out of the initial page request. The app sends it to the API in a POST body. The server handles the plaintext, so this is not end-to-end encryption. Older links still work and include the key in their first request. Expired links stop working immediately. New writes clean up expired records.

Pushes to `main` run tests and deploy to Cloudflare Pages through [GitHub Actions](.github/workflows/deploy.yml).
