# Neon Snake 🐍

An original neon snake arcade game by **Winol Fernandes**. HTML5 Canvas + vanilla JavaScript — no libraries, no copyrighted assets, no external files, works offline as a PWA. **No data is collected**: all progress (levels, coins, scores, settings) is stored only in your browser's local storage on your own device.

## Play
**Play live: https://winol0212.github.io/NeonSnake/**

Or open `index.html` in a browser, or serve the folder:
```bash
python3 -m http.server 8000
# http://localhost:8000
```
- **Phone:** swipe on the board or tap the arrow pad (D-pad side — left/centre/right — is adjustable in Settings)
- **Laptop:** Arrow keys / WASD · Space = pause · Enter = restart
- A how-to-play tutorial appears the first time; reopen it any time with the **?** button.

## Features
- **Classic endless mode** — eat pink food (+10). Golden bonus ★ (+50) appears every 5 foods for 6 seconds. Speed: Easy / Normal / Hard, rising as you eat. Walls + obstacles toggle, high score saved on device.
- **Levels & missions 1–20** (🗺️ Levels menu) — each level has a food *and* score target; reaching either completes the mission, pays a coin reward and unlocks the next level. Locked levels are disabled in the level-select grid; progress is saved.
- **Power-ups** spawn periodically as glowing icons and show in the HUD with remaining seconds:
  - 🛡️ **Shield** — survive one crash (30s or until used)
  - 🐌 **Slow-motion** — snake slows down (8s)
  - ✖️2 **Double points** — double score from food and bonuses (12s)
  - 🧲 **Magnet** — food is pulled towards you and auto-collected when close (10s)
  - 👻 **Ghost** — pass through walls and obstacles (8s)
- **Boards / maps** — Classic (open), **Maze** (static walls, unlocks at Level 5) and **Arena** (moving obstacle blocks, unlocks at Level 10). Pick from the Map selector; locked maps show their unlock level.
- **Coins & shop** (🛒) — earn 🪙 from food (+1), golden bonuses (+5), level missions and the daily challenge (+50). Spend coins on extra snake skins (the original Cyan/Lime/Pink/Gold/Rainbow stay free), glow trails (Spark/Comet/Bubbles/Stars) and board themes (Ocean/Forest/Sunset/Void). Purchases and equipped items are saved.
- **Daily challenge** (📅) — a mission seeded deterministically from the calendar date (`YYYY-MM-DD`), so everyone gets the same map, target, speed and walls setting that day. Completing it builds your 🔥 play streak.
- **Achievements / badges** (🏅) — 16 badges for scores, levels, coins, power-ups, streaks and more, with unlock dates.
- **Local leaderboard** (🏆) — your top 10 scores on this device; enter your name when a run qualifies. Stats include best score/level/length, games played, longest game and total play time.
- **Demo rivals & sample data** (🤖) — so the game never opens empty, Scores/Levels/Daily/Badges include clearly labelled **demo/sample players** (e.g. "Nova (Demo)"): 12 demo leaderboard rivals across Classic/Maze/Arena/Daily and levels 2–18, demo rival targets for every map (3 each) and every level 1–20, the past 7 days' daily missions as examples, 5 sample daily results, 4 sample badge collections, an 8-item sample activity feed and labelled example stats. They are **not real people and never count as your progress** — they don't unlock levels, coins or badges for you. Your own saved scores merge into the leaderboard (marked YOU) and can overtake the demo rivals (marked DEMO); existing saves are migrated in place without wiping coins, unlocks or scores. Hide all demo/sample data any time in ⚙️ Settings. Everything still works offline and no data is collected.
- **Graphics** — animated glowing background, glow-trail snake, pulsing food, screen shake on death/bonus/shield-save, and confetti celebrations on level-up. Respects `prefers-reduced-motion`.
- **Sound & music** — richer generated sound effects plus a WebAudio music loop (no audio files). Music only starts after you interact with the game; sound and music have separate toggles in Settings, plus the 🔊 header button.
- **Settings** (⚙️) — sound effects, music, vibration (`navigator.vibrate` on supported phones), D-pad side and the demo rivals & sample data toggle, all saved. Fully responsive with no horizontal scrolling on mobile; installable/offline PWA via `manifest.webmanifest` + `sw.js`.

## How the new modes work
- **Level mission:** open 🗺️ Levels, tap an unlocked level, then Play. The mission bar above the board tracks food/score progress. Completing it unlocks the next level (and Maze at Level 5 / Arena at Level 10) and offers **Next level** right away. Higher levels suggest faster speeds and harder maps automatically — you can still change speed/map/walls before playing.
- **Daily challenge:** open 📅 Daily to see today's map/target, then play it. The daily map is playable even if you haven't unlocked it in levels yet. Finish on consecutive days to grow your streak; missing a day resets it.
- **Shop:** coins are shown in the HUD. In 🛒 Shop, tap a price to buy (it equips automatically) or **Equip** on anything you own. Owned skins also appear in the Skin selector on the main screen.

## Tests
Pure game logic (levels, unlocks, coins/shop, daily seed, power-ups, leaderboard, demo/sample data + save migration, achievements) is exported from `game.js` and covered by Node tests:
```bash
node --check game.js
node --test tests/logic.test.js
```

## Files
`index.html` · `style.css` · `game.js` · `tests/logic.test.js` · `manifest.webmanifest` · `sw.js` (offline) · `neonsnake-icons/icons/`

## Play Store roadmap (next steps)
1. **Wrap as Android app with Capacitor** (keeps this exact web code):
   ```bash
   npm init -y && npm i @capacitor/core @capacitor/cli @capacitor/android
   npx cap init "Neon Snake" com.winolfernandes.neonsnake --web-dir .
   npx cap add android && npx cap sync
   ```
2. **Android Studio:** open the `android/` folder, set app icon/splash, test on a real phone/emulator, then **Build → Generate Signed App Bundle (.aab)** with your own keystore (keep the keystore file + passwords safe forever — losing them blocks updates).
3. **Google Play Console:** create a developer account — **one-time US$25 fee**, paid by Winol personally, plus identity verification. Muse cannot create the account or pay.
4. **Store listing assets needed:** app icon 512×512 (included), feature graphic 1024×500, at least 2 phone screenshots, short + full description, privacy policy URL (a simple page saying no data is collected — this game stores only high score locally), content rating questionnaire, target audience, data-safety form (no data collected/shared).
5. **Testing:** new personal developer accounts must run a **closed test with at least 12 testers for 14 days** before production release (verify current rule in Play Console). Recruit friends/family as testers early.
6. **Release:** upload the signed `.aab`, complete declarations, submit for review (usually a few days), then publish.

The Play Store release is in preparation; the game is not yet published on Google Play.

## Author
Built by **Winol Fernandes** — MCA student, Mangaluru, interested in data analytics and full-stack development, currently seeking an internship.

- Portfolio: https://winol0212.github.io/
- GitHub: https://github.com/winol0212
- LinkedIn: https://www.linkedin.com/in/winol-fernandes-803591349
