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

Onward is one screen. Nothing reloads the page.

- **Course list (left):** every course opens into its sections and items. Tap anything to open it as a tab. A dot shows whether it is done.
- **Stream (home tab):** the week at a glance, one suggested next step, then all your work. Group it by date, course or type. Tap the star on work you want first; starred work leads the suggestion.
- **Tabs and split view:** open as many things as you like. Ctrl-click (or middle-click) opens a thing beside what you have open, and the split button on a tab moves it to the other side. Good for reading a lesson while you write.
- **Drag things:** drag any item, task or tab. A label follows the pointer. Hold it over a pane to open it there, over the right side to see the screen split before you let go, or along the tab bar, where the other tabs move aside. Escape cancels. Drag the bars between the list and the panes to resize them (double-click to reset).
- **Folders:** a K-Hub folder (learning guides, references) opens in the course list to its files, and also shows as a plain list in a tab. Each file opens in a tab, or beside, like anything else. Search finds files in folders you have opened.
- **Files:** PDFs, pictures and video show in the tab. Word documents (.docx) are drawn in the tab with a Download button. Other kinds (PowerPoint, Excel, old .doc) show a card with Download. Files attached to an assignment brief open the same way.
- **Rubric:** an assignment's rubric shows as a list, one row per thing you are graded on, with its points. Open a row to read every level; once graded, your level is marked and the total is shown. Assignments you already handed in open as the same task page, not K-Hub's own page.
- **Hand in:** drop files on the box or choose them, remove any one before sending, and write text answers in the field. The status K-Hub reports is shown at the top of the box.
- **Right-click** anything for its actions: open beside, mark done, pick first, mark as seen, close tabs.
- **Marks:** a circle is work you can finish (dashed when only you know if it is done). A page icon is a file or link: it is new until you open it, and never counts as unfinished. New reading sits in its own group and is not suggested as work.
- **Quick done:** tap the circle on any task in the stream. A toast lets you undo.
- **A task:** brief, steps, notes and hand-in on one page. Slide to hand in. Finishing a task never jumps you on: you get a short list to pick from, or you stop.
- **Lessons, files and quizzes** open inside a tab as K-Hub's own page, without its menus.
- **Search** (top left) finds work, courses and materials.
- **On a phone** there is one pane. The list button on the tab bar opens the course list.
- **On other K-Hub pages** the dock at the bottom has **‹ Onward** (back), **Next** and **Plain look**.
- **Need the normal K-Hub dashboard?** Add `?classic=1` to the address, like `https://khub.mc.pshs.edu.ph/my/?classic=1`, or press **Classic**.
- **Offline warning:** if your connection drops, a red bar tells you. Your ticks, notes and drafts stay on this device.
- **Stays signed in** while the tab is open and in use, so a long quiz or essay doesn't log you out.

## Building it

The app is React with the Liquid Glass components, in `app/`. `pnpm build` in `app/` makes one HTML file, and `python dev.py` wraps it with `skin.css` into `onward.user.js` and serves a sample-data copy on http://127.0.0.1:8097.

## Updates

Automatic. Tampermonkey checks for a new version about once a day and installs it. To get one right away: Tampermonkey icon → **Dashboard** → tick Onward → **Check for updates** (or **Utilities → Check for userscript updates**).

## Something wrong?

- **Nothing changed on K-Hub:** check that the Tampermonkey icon shows a red **1** on K-Hub pages. If it doesn't, redo step 2 and make sure Onward is switched on in the Tampermonkey dashboard.
- **Dashboard blank or stuck:** Onward falls back to the normal dashboard by itself after a few seconds. If it keeps doing that, tell whoever sent you this.
- **Want it gone:** Tampermonkey Dashboard → Onward → trash icon. K-Hub goes back to normal.

---

For the maintainer: edit `index.html` / `skin.css`, run `python -c "import dev; dev.build()"`, commit and push. The version number goes up on its own, so everyone's Tampermonkey picks the update up.
