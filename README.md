# Onward for K-Hub

Onward opens K-Hub on your next piece of work instead of the course list, with hand-in built in, and restyles the other K-Hub pages so they're easier to read on a phone or laptop. It runs only in your own browser, on your own K-Hub login. Nothing gets sent anywhere else.

## Install (about 2 minutes)

1. **Get Tampermonkey** for your browser:
   - Chrome / Edge / Brave: [Chrome Web Store](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
   - Firefox: [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/tampermonkey/)
   - Safari (Mac / iPhone): Tampermonkey from the App Store
2. **Chrome and Edge only:** turn on userscripts.
   - Go to `chrome://extensions` (or `edge://extensions`), switch on **Developer mode** (top right).
   - Newer Chrome: open Tampermonkey's **Details** and switch on **Allow User Scripts**.
3. **Click this link:** [Install Onward](https://raw.githubusercontent.com/AllMites/onward-khub/main/onward.user.js)
   Tampermonkey opens a page showing the script. Press **Install**.
4. Open [K-Hub](https://khub.mc.pshs.edu.ph/) and sign in as usual. Onward takes over the dashboard.

## Using it

- **Dashboard** shows your next task first. Tap a task to open it on K-Hub.
- **Dock** at the bottom of every K-Hub page: **‹ Onward** goes back, **Next** jumps to the next item in that task, **Plain look** turns the restyle off (press **Glass look** to bring it back).
- **Need the normal K-Hub dashboard?** Add `?classic=1` to the address, like `https://khub.mc.pshs.edu.ph/my/?classic=1`.
- **Offline warning:** if your connection drops, a red bar tells you. Pressing Submit while offline is held back, so your answers stay on the page. Press it again once you're back online.
- **Stays signed in** while the tab is open and in use, so a long quiz or essay doesn't log you out.
- **AI briefs (optional):** Onward can write short task briefs if you paste in your own Anthropic API key. The key stays in your browser. Skip this if you don't have one. Everything else works without it.

## Updates

Automatic. Tampermonkey checks for a new version about once a day and installs it. To get one right away: Tampermonkey icon → **Dashboard** → tick Onward → **Check for updates** (or **Utilities → Check for userscript updates**).

## Something wrong?

- **Nothing changed on K-Hub:** check that the Tampermonkey icon shows a red **1** on K-Hub pages. If it doesn't, redo step 2 and make sure Onward is switched on in the Tampermonkey dashboard.
- **Dashboard blank or stuck:** Onward falls back to the normal dashboard by itself after a few seconds. If it keeps doing that, tell whoever sent you this.
- **Want it gone:** Tampermonkey Dashboard → Onward → trash icon. K-Hub goes back to normal.

---

For the maintainer: edit `index.html` / `skin.css`, run `python -c "import dev; dev.build()"`, commit and push. The version number goes up on its own, so everyone's Tampermonkey picks the update up.
