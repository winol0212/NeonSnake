'use strict';
/* Neon Snake — original game by Winol Fernandes.
   Vanilla HTML5 Canvas + JavaScript. No external assets, no libraries,
   no data collection: all progress is stored only in localStorage on-device.
   The pure-logic section below is exported for Node unit tests. */

/* ================= Pure logic (no DOM) ================= */
const GRID = 20;
const SPEEDS = { easy: 170, normal: 125, hard: 88 };
const SKINS = {
  cyan: ['#22d3ee', '#0e7490'], lime: ['#a3e635', '#4d7c0f'],
  pink: ['#f472b6', '#be185d'], gold: ['#facc15', '#b45309'],
  violet: ['#c084fc', '#7e22ce'], mint: ['#6ee7b7', '#059669'],
  sunset: ['#fb923c', '#db2777'], galaxy: ['#818cf8', '#312e81'],
  rainbow: null
};
/* Classic walls+obstacles blocks (original mode, preserved). */
const OBSTACLES = [
  {x:4,y:4},{x:5,y:4},{x:14,y:4},{x:15,y:4},
  {x:4,y:15},{x:5,y:15},{x:14,y:15},{x:15,y:15},
  {x:9,y:9},{x:10,y:9}
];
/* Maze map: static walls with gaps. Centre row (y=10) stays clear for spawn. */
const MAZE_OBSTACLES = (() => {
  const o = [];
  for (let y = 2; y <= 7; y++) o.push({x:4,y});          // left column, gap below
  for (let y = 12; y <= 17; y++) o.push({x:15,y});       // right column, gap above
  for (let x = 7; x <= 12; x++) if (x !== 9) o.push({x,y:4});   // top bar, gap at x=9
  for (let x = 7; x <= 12; x++) if (x !== 10) o.push({x,y:15}); // bottom bar, gap at x=10
  o.push({x:9,y:7},{x:10,y:7},{x:9,y:12},{x:10,y:12});  // centre blocks (off spawn row)
  o.push({x:2,y:12},{x:3,y:12},{x:16,y:7},{x:17,y:7});
  return o;
})();

const MAPS = {
  classic: { id:'classic', name:'Classic', unlockLevel:1,
             desc:'Open board. Add Walls + obstacles for the original challenge.' },
  maze:    { id:'maze', name:'Maze', unlockLevel:5,
             desc:'Static neon walls with gaps. Plan your route!' },
  arena:   { id:'arena', name:'Arena', unlockLevel:10,
             desc:'Moving blocks patrol the board. Time your moves!' }
};

/* Moving arena blocks: deterministic patrol from the tick counter. */
function pingpong(t, span) { const p = ((t % (span * 2)) + span * 2) % (span * 2);
  return p <= span ? p : span * 2 - p; }
function arenaObstacles(tick) {
  const t = tick || 0;
  return [
    { x: 2 + pingpong(t, 15),        y: 4  },   // horizontal sweeper, top
    { x: 17 - pingpong(t + 8, 15),   y: 15 },   // horizontal sweeper, bottom
    { x: 4,  y: 2 + pingpong(t + 4, 15) },      // vertical sweeper, left
    { x: 15, y: 17 - pingpong(t + 12, 15) },    // vertical sweeper, right
    { x: 7 + pingpong(t + 3, 6),     y: 7  },   // short patrol, upper middle
    { x: 12 - pingpong(t + 6, 6),    y: 12 }    // short patrol, lower middle
  ];
}
/* Obstacles in play for a map. Maze/arena blocks are always solid;
   classic blocks appear only in walls+obstacles mode (original behaviour). */
function obstaclesFor(map, tick, walls) {
  if (map === 'maze') return MAZE_OBSTACLES;
  if (map === 'arena') return arenaObstacles(tick);
  return walls ? OBSTACLES : [];
}
function isMapUnlocked(mapId, highestUnlocked) {
  const m = MAPS[mapId]; return !!m && (highestUnlocked || 1) >= m.unlockLevel;
}

/* ---- Levels 1-20 ---- */
const LEVELS = Array.from({ length: 20 }, (_, i) => {
  const n = i + 1;
  const food = 4 + n;                       // L1: 5 food … L20: 24 food
  return {
    n, food,
    score: food * 12,                       // reachable with bonuses / double points
    coins: 15 + n * 5,                      // completion reward
    map: n >= 10 ? 'arena' : n >= 5 ? 'maze' : 'classic',
    speed: n >= 14 ? 'hard' : n >= 7 ? 'normal' : 'easy'
  };
});
function levelDef(n) { return LEVELS[Math.min(20, Math.max(1, n)) - 1]; }
function isLevelUnlocked(n, highestUnlocked) {
  return n >= 1 && n <= 20 && n <= (highestUnlocked || 1);
}
/* Completing a level unlocks the next. Returns a new progress object. */
function completeLevel(progress, n) {
  const completed = Array.from(new Set([].concat(progress.completed || [], [n])))
    .filter(x => x >= 1 && x <= 20).sort((a, b) => a - b);
  return {
    completed,
    highestUnlocked: Math.max(progress.highestUnlocked || 1, Math.min(20, n + 1))
  };
}
function missionComplete(def, eaten, score) {
  return !!def && (eaten >= def.food || score >= def.score);
}

/* ---- Power-ups ---- */
const POWERUPS = {
  shield: { id:'shield', icon:'🛡️', name:'Shield',       duration:30000, color:'#38bdf8',
            desc:'Survive one crash' },
  slow:   { id:'slow',   icon:'🐌', name:'Slow-motion',  duration:8000,  color:'#a3e635',
            desc:'Snake moves slower for a while' },
  double: { id:'double', icon:'✖️2', name:'Double points', duration:12000, color:'#facc15',
            desc:'Double score from food and bonuses' },
  magnet: { id:'magnet', icon:'🧲', name:'Magnet',       duration:10000, color:'#f472b6',
            desc:'Food is pulled towards you' },
  ghost:  { id:'ghost',  icon:'👻', name:'Ghost',        duration:8000,  color:'#c084fc',
            desc:'Pass through walls and obstacles' }
};
const POWERUP_IDS = Object.keys(POWERUPS);
function applyPowerup(state, type, now) {
  if (!POWERUPS[type]) return false;
  state.power = state.power || {};
  state.power[type] = (now || 0) + POWERUPS[type].duration;
  return true;
}
function powerActive(state, type, now) {
  return !!(state.power && state.power[type] && state.power[type] > (now || 0));
}
function activePowerups(state, now) {
  return POWERUP_IDS.filter(id => powerActive(state, id, now))
    .map(id => ({ id, icon: POWERUPS[id].icon, name: POWERUPS[id].name,
                  color: POWERUPS[id].color,
                  remainingMs: state.power[id] - (now || 0) }));
}
function consumeShield(state) {
  if (state.power) delete state.power.shield;
  state.shieldSaves = (state.shieldSaves || 0) + 1;
}

/* ---- Coins & shop ---- */
const SHOP = [
  // Skins — the original five are free (preserved), the rest are unlockable.
  { id:'skin:cyan',    type:'skin',  value:'cyan',    name:'Cyan skin',    cost:0 },
  { id:'skin:lime',    type:'skin',  value:'lime',    name:'Lime skin',    cost:0 },
  { id:'skin:pink',    type:'skin',  value:'pink',    name:'Pink skin',    cost:0 },
  { id:'skin:gold',    type:'skin',  value:'gold',    name:'Gold skin',    cost:0 },
  { id:'skin:rainbow', type:'skin',  value:'rainbow', name:'Rainbow skin', cost:0 },
  { id:'skin:violet',  type:'skin',  value:'violet',  name:'Violet skin',  cost:50 },
  { id:'skin:mint',    type:'skin',  value:'mint',    name:'Mint skin',    cost:75 },
  { id:'skin:sunset',  type:'skin',  value:'sunset',  name:'Sunset skin',  cost:120 },
  { id:'skin:galaxy',  type:'skin',  value:'galaxy',  name:'Galaxy skin',  cost:200 },
  // Trails
  { id:'trail:none',    type:'trail', value:'none',    name:'No trail',      cost:0 },
  { id:'trail:spark',   type:'trail', value:'spark',   name:'Spark trail',   cost:40 },
  { id:'trail:comet',   type:'trail', value:'comet',   name:'Comet trail',   cost:90 },
  { id:'trail:bubbles', type:'trail', value:'bubbles', name:'Bubble trail',  cost:140 },
  { id:'trail:stars',   type:'trail', value:'stars',   name:'Star trail',    cost:220 },
  // Board themes
  { id:'theme:midnight', type:'theme', value:'midnight', name:'Midnight theme', cost:0 },
  { id:'theme:ocean',    type:'theme', value:'ocean',    name:'Ocean theme',    cost:60 },
  { id:'theme:forest',   type:'theme', value:'forest',   name:'Forest theme',   cost:80 },
  { id:'theme:sunset',   type:'theme', value:'sunset',   name:'Sunset theme',   cost:120 },
  { id:'theme:void',     type:'theme', value:'void',     name:'Void theme',     cost:180 }
];
function shopItem(id) { return SHOP.find(i => i.id === id) || null; }
function earnCoins(save, amount) {
  const n = Math.max(0, Math.floor(amount || 0));
  save.coins = (save.coins || 0) + n;
  save.totalCoinsEarned = (save.totalCoinsEarned || 0) + n;
  return save.coins;
}
/* Buy (and auto-equip) a shop item. Returns {ok, reason}. Pure w.r.t. save arg. */
function buyItem(save, itemId) {
  const item = shopItem(itemId);
  if (!item) return { ok:false, reason:'unknown-item' };
  save.owned = save.owned || [];
  if (save.owned.includes(itemId)) { equipItem(save, itemId); return { ok:true, reason:'already-owned' }; }
  if ((save.coins || 0) < item.cost) return { ok:false, reason:'not-enough-coins' };
  save.coins -= item.cost;
  save.owned.push(itemId);
  equipItem(save, itemId);
  return { ok:true, reason:'bought' };
}
function equipItem(save, itemId) {
  const item = shopItem(itemId);
  if (!item || !(save.owned || []).includes(itemId)) return false;
  save.equipped = save.equipped || {};
  save.equipped[item.type] = item.value;
  return true;
}

/* ---- Daily challenge: deterministic from the calendar date ---- */
function hashSeed(str) { // FNV-1a
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function seededRng(seed) { // mulberry32
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function dateKey(d) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
/* Same challenge for everyone on a given YYYY-MM-DD: map, target and speed
   are all derived only from the date string. */
function dailyChallenge(key) {
  const rng = seededRng(hashSeed('neon-snake-daily:' + key));
  const maps = ['classic', 'maze', 'arena'];
  const map = maps[Math.floor(rng() * maps.length)];
  const food = 8 + Math.floor(rng() * 8);            // 8–15 food
  const speeds = ['easy', 'normal', 'normal', 'hard'];
  const speed = speeds[Math.floor(rng() * speeds.length)];
  return { date: key, map, food, score: food * 12, speed, coins: 50,
           walls: rng() < 0.5 };
}
/* Consecutive-day streak when completing today's daily. */
function nextStreak(daily, todayKey) {
  daily = daily || {};
  if (daily.lastCompleted === todayKey) return daily.streak || 1;
  const y = new Date(todayKey + 'T12:00:00'); y.setDate(y.getDate() - 1);
  return daily.lastCompleted === dateKey(y) ? (daily.streak || 0) + 1 : 1;
}
function currentStreak(daily, todayKey) {
  if (!daily || !daily.lastCompleted) return 0;
  if (daily.lastCompleted === todayKey) return daily.streak || 0;
  const y = new Date(todayKey + 'T12:00:00'); y.setDate(y.getDate() - 1);
  return daily.lastCompleted === dateKey(y) ? (daily.streak || 0) : 0;
}

/* ---- Leaderboard (local top 10) ---- */
function addLeaderboard(list, entry) {
  const next = (list || []).concat([{
    name: String(entry.name || 'Player').slice(0, 16) || 'Player',
    score: Math.max(0, Math.floor(entry.score || 0)),
    level: entry.level || 1, mode: entry.mode || 'Classic',
    date: entry.date || ''
  }]).sort((a, b) => b.score - a.score).slice(0, 10);
  return next;
}
function qualifiesForLeaderboard(list, score) {
  return score > 0 && ((list || []).length < 10 ||
    score > (list || [])[(list || []).length - 1].score);
}

/* ---- Demo / sample data (honest rivals, never the player's progress) ----
   These built-in sample players exist only so a fresh game does not open
   empty. Every entry is labelled "(Demo)" / demo:true, they are NOT real
   people, they never unlock badges/levels/coins for the player, and they
   are never written into the player's saved leaderboard — they are merged
   in only for display, so the player's own scores can overtake them. */
const DEMO_DATA_VERSION = 1;
const DEMO_LEADERBOARD = [
  { name:'Nova (Demo)',    score:1240, level:18, mode:'Arena',    date:'', demo:true },
  { name:'Pixel (Demo)',   score:980,  level:15, mode:'Level 15', date:'', demo:true },
  { name:'Comet (Demo)',   score:860,  level:13, mode:'Maze',     date:'', demo:true },
  { name:'Echo (Demo)',    score:720,  level:12, mode:'Daily',    date:'', demo:true },
  { name:'Vega (Demo)',    score:610,  level:10, mode:'Arena',    date:'', demo:true },
  { name:'Orbit (Demo)',   score:520,  level:9,  mode:'Classic',  date:'', demo:true },
  { name:'Luna (Demo)',    score:430,  level:8,  mode:'Maze',     date:'', demo:true },
  { name:'Blaze (Demo)',   score:350,  level:7,  mode:'Level 7',  date:'', demo:true },
  { name:'Drift (Demo)',   score:270,  level:5,  mode:'Classic',  date:'', demo:true },
  { name:'Milo (Demo)',    score:200,  level:4,  mode:'Daily',    date:'', demo:true },
  { name:'Ivy (Demo)',     score:140,  level:3,  mode:'Classic',  date:'', demo:true },
  { name:'Pip (Demo)',     score:90,   level:2,  mode:'Level 2',  date:'', demo:true }
];
/* Demo rival targets for each map (sample scores to beat, by map). */
const DEMO_RIVALS_BY_MAP = {
  classic: [
    { name:'Orbit (Demo)', score:520, level:9,  map:'classic', demo:true },
    { name:'Drift (Demo)', score:270, level:5,  map:'classic', demo:true },
    { name:'Ivy (Demo)',   score:140, level:3,  map:'classic', demo:true }
  ],
  maze: [
    { name:'Comet (Demo)', score:860, level:13, map:'maze', demo:true },
    { name:'Luna (Demo)',  score:430, level:8,  map:'maze', demo:true },
    { name:'Echo (Demo)',  score:310, level:6,  map:'maze', demo:true }
  ],
  arena: [
    { name:'Nova (Demo)',  score:1240, level:18, map:'arena', demo:true },
    { name:'Vega (Demo)',  score:610,  level:10, map:'arena', demo:true },
    { name:'Blaze (Demo)', score:390,  level:11, map:'arena', demo:true }
  ]
};
/* One demo rival target per level 1-20. Targets sit within +/-20 of the
   level's own score target, so they stay beatable inside the mission
   (a golden bonus or double-points overshoot can pass them). */
const DEMO_RIVAL_NAMES = ['Nova','Pixel','Comet','Echo','Vega','Orbit',
  'Luna','Blaze','Drift','Milo','Ivy','Pip'];
const DEMO_LEVEL_RIVALS = LEVELS.map(d => ({
  level: d.n, map: d.map, demo: true,
  name: DEMO_RIVAL_NAMES[(d.n - 1) % DEMO_RIVAL_NAMES.length] + ' (Demo)',
  score: Math.max(30, d.score + ((d.n * 13) % 41) - 20)
}));
function rivalForLevel(n) {
  return DEMO_LEVEL_RIVALS[Math.min(20, Math.max(1, n)) - 1];
}
/* Sample activity feed — examples of what play looks like, not real events. */
const DEMO_ACTIVITY = [
  { icon:'🏟️', text:'Nova (Demo) cleared Level 18 on Arena — sample activity' },
  { icon:'🛡️', text:'Pixel (Demo) survived a crash with a shield — sample activity' },
  { icon:'📅', text:'Echo (Demo) finished a daily challenge — sample activity' },
  { icon:'🛒', text:'Luna (Demo) unlocked the Galaxy skin in the shop — sample activity' },
  { icon:'🧲', text:'Comet (Demo) collected food with the magnet — sample activity' },
  { icon:'🔥', text:'Vega (Demo) reached a 6-day daily streak — sample activity' },
  { icon:'👻', text:'Blaze (Demo) slipped through Maze walls as a ghost — sample activity' },
  { icon:'🐌', text:'Ivy (Demo) used slow-motion to escape a corner — sample activity' }
];
/* Sample daily results (examples only — your own streak is tracked apart). */
const DEMO_DAILY_EXAMPLES = [
  { name:'Echo (Demo)',  food:14, score:230, streak:6, demo:true },
  { name:'Milo (Demo)',  food:11, score:180, streak:3, demo:true },
  { name:'Nova (Demo)',  food:15, score:260, streak:9, demo:true },
  { name:'Ivy (Demo)',   food:9,  score:130, streak:2, demo:true },
  { name:'Orbit (Demo)', food:12, score:195, streak:4, demo:true }
];
/* Sample badge collections, to show what the badge wall can look like. */
const DEMO_BADGE_SHOWCASE = [
  { name:'Nova (Demo)',  badges:14, note:'sample collection — example only', demo:true },
  { name:'Pixel (Demo)', badges:11, note:'sample collection — example only', demo:true },
  { name:'Luna (Demo)',  badges:8,  note:'sample collection — example only', demo:true },
  { name:'Pip (Demo)',   badges:3,  note:'sample collection — example only', demo:true }
];
/* Example stats for a demo player — shown labelled, never mixed with yours. */
const DEMO_STATS_EXAMPLE = {
  label:'Sample stats (Demo player example — not yours)',
  best:1240, bestLevel:18, games:86, longestTime:214, totalTime:6420,
  bestLength:34, foods:912, powerups:47, coinsEarned:1380, demo:true
};
/* Merge the player's own saved scores with the demo rivals for display.
   Player entries are copied and flagged demo:false; the saved list itself
   is never mutated and demo entries are never stored in it. */
function mergedLeaderboard(playerList, includeDemo, limit) {
  const mine = (playerList || []).filter(e => e && !e.demo)
    .map(e => ({ name:e.name, score:e.score, level:e.level,
                 mode:e.mode, date:e.date || '', demo:false }));
  const demos = includeDemo === false ? []
    : DEMO_LEADERBOARD.map(e => ({ ...e }));
  return mine.concat(demos)
    .sort((a, b) => b.score - a.score || (a.demo ? 1 : -1))
    .slice(0, limit || 15);
}
/* The rank a score would take on the merged (demo + player) board. */
function demoRankForScore(score, playerList) {
  return mergedLeaderboard(playerList, true, 1000)
    .filter(e => e.score > score).length + 1;
}
/* The previous days' daily missions (real seeded missions, shown as
   examples/history — completing them is not claimed for anyone). */
function dailyHistoryExamples(todayKey, days) {
  const out = [], n = days || 7;
  for (let i = 1; i <= n; i++) {
    const d = new Date(todayKey + 'T12:00:00');
    d.setDate(d.getDate() - i);
    out.push(dailyChallenge(dateKey(d)));
  }
  return out;
}
/* Migration for saves from before demo data existed. Preserves every bit
   of player progress (coins, unlocks, completed levels, owned items,
   achievements, stats, settings, own leaderboard scores); only adds the
   demo-data version + show-demo setting, and strips any demo-flagged
   entry that somehow landed in the player's own leaderboard. Idempotent.
   Returns true if anything changed. */
function migrateSave(save) {
  if (!save || typeof save !== 'object') return false;
  let changed = false;
  if (save.demoDataVersion !== DEMO_DATA_VERSION) {
    save.demoDataVersion = DEMO_DATA_VERSION; changed = true;
  }
  if (!Array.isArray(save.leaderboard)) { save.leaderboard = []; changed = true; }
  const own = save.leaderboard.filter(e => e && !e.demo);
  if (own.length !== save.leaderboard.length) {
    save.leaderboard = own; changed = true;
  }
  if (!Array.isArray(save.completed)) { save.completed = []; changed = true; }
  if (!Array.isArray(save.owned)) { save.owned = []; changed = true; }
  save.settings = save.settings || {};
  if (save.settings.showDemoData === undefined) {
    save.settings.showDemoData = true; changed = true;
  }
  return changed;
}

/* ---- Achievements ---- */
const ACHIEVEMENTS = [
  { id:'first-bite',  icon:'🍎', name:'First Bite',     desc:'Eat your first food',
    test: s => s.stats.foods >= 1 },
  { id:'score-100',   icon:'💯', name:'Century',        desc:'Score 100 in one game',
    test: s => s.best >= 100 },
  { id:'score-500',   icon:'🚀', name:'High Flyer',     desc:'Score 500 in one game',
    test: s => s.best >= 500 },
  { id:'score-1000',  icon:'👑', name:'Snake Royalty',  desc:'Score 1000 in one game',
    test: s => s.best >= 1000 },
  { id:'level-5',     icon:'🗺️', name:'Maze Runner',    desc:'Reach Level 5 (unlocks Maze)',
    test: s => s.highestUnlocked >= 5 },
  { id:'level-10',    icon:'🏟️', name:'Arena Star',     desc:'Reach Level 10 (unlocks Arena)',
    test: s => s.highestUnlocked >= 10 },
  { id:'level-20',    icon:'🏁', name:'Final Frontier', desc:'Complete Level 20',
    test: s => (s.completed || []).includes(20) },
  { id:'coins-100',   icon:'🪙', name:'Coin Collector', desc:'Earn 100 coins in total',
    test: s => s.totalCoinsEarned >= 100 },
  { id:'coins-500',   icon:'💰', name:'Treasure Hunter',desc:'Earn 500 coins in total',
    test: s => s.totalCoinsEarned >= 500 },
  { id:'power-10',    icon:'⚡', name:'Power Player',   desc:'Collect 10 power-ups',
    test: s => s.stats.powerups >= 10 },
  { id:'shield-save', icon:'🛡️', name:'Saved by Shield',desc:'Survive a crash with a shield',
    test: s => s.stats.shieldSaves >= 1 },
  { id:'long-20',     icon:'🐍', name:'Big Snake',      desc:'Reach length 20',
    test: s => s.stats.bestLength >= 20 },
  { id:'games-25',    icon:'🎮', name:'Regular',        desc:'Play 25 games',
    test: s => s.stats.games >= 25 },
  { id:'daily-1',     icon:'📅', name:'Daily Player',   desc:'Complete a daily challenge',
    test: s => s.stats.dailies >= 1 },
  { id:'streak-3',    icon:'🔥', name:'On Fire',        desc:'Reach a 3-day daily streak',
    test: s => s.stats.bestStreak >= 3 },
  { id:'shop-1',      icon:'🛒', name:'First Purchase', desc:'Buy something in the shop',
    test: s => s.stats.purchases >= 1 }
];
/* Unlock any newly-earned achievements; returns the newly unlocked defs. */
function checkAchievements(save, todayKey) {
  save.achievements = save.achievements || {};
  const fresh = [];
  for (const a of ACHIEVEMENTS) {
    if (!save.achievements[a.id] && a.test(save)) {
      save.achievements[a.id] = todayKey || '';
      fresh.push(a);
    }
  }
  return fresh;
}

/* ---- Board helpers ---- */
function key(p) { return p.x + ',' + p.y; }
function freeCell(snake, blocked, rng) {
  rng = rng || Math.random;
  const taken = new Set(snake.map(key));
  (blocked || []).forEach(p => { if (p) taken.add(key(p)); });
  for (let i = 0; i < 500; i++) {
    const c = { x: Math.floor(rng() * GRID), y: Math.floor(rng() * GRID) };
    if (!taken.has(key(c))) return c;
  }
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++)
    if (!taken.has(x + ',' + y)) return { x, y };
  return null;
}

/* Pick a safe turn after a shield save so the snake does not instantly die. */
function safeTurn(state, obstacles) {
  const head = state.snake[0];
  const dirs = [{x:0,y:-1},{x:1,y:0},{x:0,y:1},{x:-1,y:0}];
  const body = new Set(state.snake.slice(0, -1).map(key));
  const obs = new Set((obstacles || []).map(key));
  for (const d of dirs) {
    if (d.x === state.dir.x && d.y === state.dir.y) continue;
    let nx = head.x + d.x, ny = head.y + d.y;
    if (state.walls && (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID)) continue;
    nx = (nx + GRID) % GRID; ny = (ny + GRID) % GRID;
    if (!body.has(nx + ',' + ny) && !obs.has(nx + ',' + ny)) return d;
  }
  return { x: -state.dir.x, y: -state.dir.y };
}

/* One game step. Mutates state; returns an event string:
   'move' | 'food' | 'bonus' | 'powerup' | 'shield' | 'dead'.
   state: {snake,dir,food,bonus,score,eaten,walls,map,tick,power,powerup,
           coinsEarned,rng,now} — map/power fields optional (classic default). */
function stepState(s) {
  const now = s.now || 0;
  const ghost = powerActive(s, 'ghost', now);
  const obstacles = obstaclesFor(s.map || 'classic', s.tick || 0, s.walls);
  let head = { x: s.snake[0].x + s.dir.x, y: s.snake[0].y + s.dir.y };
  let crashed = false;
  if (head.x < 0 || head.y < 0 || head.x >= GRID || head.y >= GRID) {
    if (s.walls && !ghost) crashed = true;
    else { head.x = (head.x + GRID) % GRID; head.y = (head.y + GRID) % GRID; }
  }
  if (!crashed && !ghost &&
      obstacles.some(o => o.x === head.x && o.y === head.y)) crashed = true;

  const eating = s.food && head.x === s.food.x && head.y === s.food.y;
  const bonus = s.bonus && head.x === s.bonus.x && head.y === s.bonus.y;
  const power = s.powerup && head.x === s.powerup.x && head.y === s.powerup.y;
  if (!crashed) {
    const body = (eating || bonus) ? s.snake : s.snake.slice(0, -1);
    if (body.some(p => p.x === head.x && p.y === head.y)) crashed = true;
  }
  if (crashed) {
    if (powerActive(s, 'shield', now)) {
      consumeShield(s);
      s.dir = safeTurn(s, ghost ? [] : obstacles);
      return 'shield';
    }
    return 'dead';
  }

  const mult = powerActive(s, 'double', now) ? 2 : 1;
  s.snake.unshift(head);
  if (eating) {
    s.score += 10 * mult; s.eaten++;
    s.coinsEarned = (s.coinsEarned || 0) + 1;
    s.food = freeCell(s.snake,
      obstacles.concat(s.bonus ? [s.bonus] : [], s.powerup ? [s.powerup] : []), s.rng);
    return 'food';
  }
  if (bonus) {
    s.score += 50 * mult; s.bonus = null; s.bonusUntil = 0;
    s.coinsEarned = (s.coinsEarned || 0) + 5;
    return 'bonus';
  }
  s.snake.pop();
  if (power) {
    applyPowerup(s, s.powerup.type, now);
    s.lastPowerup = s.powerup.type;
    s.powerup = null;
    return 'powerup';
  }
  return 'move';
}

/* Magnet: pull food one cell towards the head; auto-collect when adjacent.
   Returns 'food' if collected, 'pulled' if moved, else null. */
function magnetStep(s) {
  const now = s.now || 0;
  if (!powerActive(s, 'magnet', now) || !s.food) return null;
  const head = s.snake[0];
  const dx = head.x - s.food.x, dy = head.y - s.food.y;
  const dist = Math.abs(dx) + Math.abs(dy);
  if (dist > 4) return null;
  if (dist <= 1) { // auto-collect nearby food
    const mult = powerActive(s, 'double', now) ? 2 : 1;
    s.score += 10 * mult; s.eaten++;
    s.coinsEarned = (s.coinsEarned || 0) + 1;
    s.snake.push({ ...s.snake[s.snake.length - 1] }); // grow
    const obstacles = obstaclesFor(s.map || 'classic', s.tick || 0, s.walls);
    s.food = freeCell(s.snake,
      obstacles.concat(s.bonus ? [s.bonus] : [], s.powerup ? [s.powerup] : []), s.rng);
    return 'food';
  }
  const obstacles = obstaclesFor(s.map || 'classic', s.tick || 0, s.walls);
  const blocked = new Set(s.snake.map(key).concat(obstacles.map(key)));
  const tries = Math.abs(dx) >= Math.abs(dy)
    ? [{x:Math.sign(dx),y:0},{x:0,y:Math.sign(dy)}]
    : [{x:0,y:Math.sign(dy)},{x:Math.sign(dx),y:0}];
  for (const t of tries) {
    if (!t.x && !t.y) continue;
    const nx = s.food.x + t.x, ny = s.food.y + t.y;
    if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
    if (blocked.has(nx + ',' + ny)) continue;
    s.food = { x: nx, y: ny };
    return 'pulled';
  }
  return null;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GRID, SPEEDS, SKINS, OBSTACLES, MAZE_OBSTACLES, MAPS, LEVELS, POWERUPS,
    POWERUP_IDS, SHOP, ACHIEVEMENTS,
    obstaclesFor, arenaObstacles, isMapUnlocked, levelDef, isLevelUnlocked,
    completeLevel, missionComplete, applyPowerup, powerActive, activePowerups,
    shopItem, earnCoins, buyItem, equipItem, hashSeed, seededRng, dateKey,
    dailyChallenge, nextStreak, currentStreak, addLeaderboard,
    qualifiesForLeaderboard, checkAchievements, freeCell, stepState, magnetStep,
    DEMO_DATA_VERSION, DEMO_LEADERBOARD, DEMO_RIVALS_BY_MAP, DEMO_LEVEL_RIVALS,
    DEMO_ACTIVITY, DEMO_DAILY_EXAMPLES, DEMO_BADGE_SHOWCASE, DEMO_STATS_EXAMPLE,
    mergedLeaderboard, demoRankForScore, rivalForLevel, dailyHistoryExamples,
    migrateSave
  };
}

/* ================= Browser game ================= */
if (typeof document !== 'undefined') {
const $ = id => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---- Persistent save (localStorage only, no data leaves the device) ---- */
const SAVE_KEY = 'neonSnakeSaveV2';
function defaultSave() {
  return {
    best: +(localStorage.getItem('neonSnakeBest') || 0),
    coins: 0, totalCoinsEarned: 0,
    highestUnlocked: 1, completed: [],
    owned: SHOP.filter(i => i.cost === 0).map(i => i.id),
    equipped: { skin: 'cyan', trail: 'none', theme: 'midnight' },
    settings: {
      sound: localStorage.getItem('neonSnakeMuted') !== '1',
      music: true, vibration: true, dpadSide: 'center', showDemoData: true
    },
    leaderboard: [], playerName: '',
    stats: { games: 0, foods: 0, powerups: 0, shieldSaves: 0, bestLength: 3,
             bestLevel: 1, longestTime: 0, totalTime: 0, dailies: 0,
             bestStreak: 0, purchases: 0 },
    achievements: {},
    daily: { lastCompleted: '', streak: 0 },
    demoDataVersion: DEMO_DATA_VERSION,
    tutorialSeen: false
  };
}
let save = defaultSave();
let saveMigrated = false;
try {
  const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  if (raw) {
    const d = defaultSave();
    save = Object.assign(d, raw);
    save.settings = Object.assign(d.settings, raw.settings || {});
    save.stats = Object.assign(d.stats, raw.stats || {});
    save.equipped = Object.assign(d.equipped, raw.equipped || {});
    save.daily = Object.assign(d.daily, raw.daily || {});
    // Always own the free items (original skins etc.)
    SHOP.filter(i => i.cost === 0).forEach(i => {
      if (!save.owned.includes(i.id)) save.owned.push(i.id);
    });
    // Add demo rivals without touching player progress/coins/unlocks.
    saveMigrated = migrateSave(save);
  }
} catch (e) { /* corrupted save -> defaults */ }
function persist() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    localStorage.setItem('neonSnakeBest', String(save.best)); // keep legacy key in sync
  } catch (e) { /* storage unavailable (private mode) — game still plays */ }
}
if (saveMigrated) persist();
function showDemo() { return save.settings.showDemoData !== false; }

/* ---- Runtime state ---- */
let state = null, running = false, paused = false, over = false;
let timer = null, particles = [], trailGhosts = [], dirQueue = [];
let shake = 0, runStartedAt = 0, pausedAt = 0, pausedTotal = 0;
let nextPowerAt = 0, coinsAwardedThisRun = 0, pendingScore = null;
let overlayAction = null, secondaryAction = null;
let mode = { type: 'classic' };   // {type:'classic'} | {type:'level',level} | {type:'daily',def}
const THEME_CANVAS = {
  midnight: { bg:'#081026', grid:'rgba(56,120,200,.13)', orb1:'#123a6b', orb2:'#3b1054' },
  ocean:    { bg:'#04222e', grid:'rgba(56,189,248,.14)', orb1:'#075985', orb2:'#134e4a' },
  forest:   { bg:'#062012', grid:'rgba(74,222,128,.13)', orb1:'#14532d', orb2:'#365314' },
  sunset:   { bg:'#220a1c', grid:'rgba(251,146,60,.14)', orb1:'#7c2d12', orb2:'#831843' },
  void:     { bg:'#0b0518', grid:'rgba(192,132,252,.15)', orb1:'#3b0764', orb2:'#1e1b4b' }
};

function missionDef() {
  if (mode.type === 'level') return levelDef(mode.level);
  if (mode.type === 'daily') return mode.def;
  return null;
}
function speedLevel() { return 1 + Math.floor((state ? state.eaten : 0) / 5); }
function interval() {
  let ms = Math.max(55, SPEEDS[state.speed] - (speedLevel() - 1) * 9);
  if (powerActive(state, 'slow', Date.now())) ms = Math.round(ms * 1.65);
  return ms;
}
function vibrate(pattern) {
  if (save.settings.vibration && navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch (e) {}
  }
}

/* ---- Audio: generated SFX + music loop (WebAudio, no audio files) ---- */
let audio = null, musicTimer = null, musicStep = 0;
function ensureAudio() {
  if (!audio) {
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); }
    catch (e) { audio = null; }
  }
  if (audio && audio.state === 'suspended') audio.resume().catch(() => {});
  return audio;
}
function tone(freq, dur, type, vol, delay, slideTo) {
  if (!save.settings.sound || !ensureAudio()) return;
  const t0 = audio.currentTime + (delay || 0);
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol || 0.11, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(audio.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
const sfx = {
  click:  () => tone(700, .06, 'triangle', .06),
  start:  () => { tone(523,.1,'triangle'); tone(784,.12,'triangle',.11,.08); },
  food:   () => { tone(880,.09); tone(1318,.1,'sine',.08,.05); },
  bonus:  () => [1046,1318,1568,2093].forEach((f,i)=>tone(f,.14,'triangle',.11,i*.06)),
  power:  () => { tone(440,.22,'sawtooth',.05,0,1320); tone(1320,.16,'triangle',.1,.14); },
  shield: () => { tone(220,.2,'square',.07); tone(330,.24,'triangle',.11,.08); },
  coin:   () => { tone(1568,.08,'square',.05); tone(2093,.16,'square',.05,.06); },
  levelup:() => [523,659,784,1046,1318].forEach((f,i)=>tone(f,.2,'triangle',.12,i*.09)),
  death:  () => { tone(392,.5,'sawtooth',.09,0,98); tone(196,.6,'triangle',.1,.1,65); },
  unlock: () => [784,988,1175,1568].forEach((f,i)=>tone(f,.18,'triangle',.11,i*.08))
};
/* Gentle synthwave-ish loop: bass pulse + sparse pentatonic arp. */
const BASS = [130.8,130.8,196,130.8, 146.8,146.8,220,146.8,
              110,110,164.8,110, 98,98,146.8,196];
const LEAD = [523.3,0,659.3,0,784,0,659.3,0, 587.3,0,739.99,0,880,0,739.99,0,
              440,0,523.3,0,659.3,0,523.3,0, 392,0,493.9,0,587.3,0,0,0];
function musicNote(freq, dur, type, vol) {
  const t0 = audio.currentTime;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(audio.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function startMusic() {
  if (!save.settings.music || musicTimer || !ensureAudio()) return;
  musicTimer = setInterval(() => {
    if (!save.settings.music) return stopMusic();
    const i = musicStep % 32;
    if (i % 2 === 0) musicNote(BASS[(i / 2) % 16], .34, 'triangle', .055);
    if (LEAD[i]) musicNote(LEAD[i], .3, 'sine', .035);
    musicStep++;
  }, 215);
}
function stopMusic() { clearInterval(musicTimer); musicTimer = null; }

/* ---- Toasts & achievements ---- */
let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}
function awardAchievements() {
  const fresh = checkAchievements(save, dateKey(new Date()));
  if (fresh.length) {
    persist();
    fresh.forEach((a, i) => setTimeout(
      () => toast('🏅 Achievement unlocked: ' + a.icon + ' ' + a.name), i * 3400));
    sfx.unlock();
  }
}
function awardCoins(amount, why) {
  if (amount <= 0) return;
  earnCoins(save, amount);
  persist(); hud();
  if (why) toast('🪙 +' + amount + ' coins — ' + why);
}

/* ---- HUD / mode label ---- */
function hud() {
  $('score').textContent = state ? state.score : 0;
  $('best').textContent = Math.max(save.best, state ? state.score : 0);
  $('coins').textContent = '🪙 ' + save.coins;
  $('levelLabel').textContent = mode.type === 'level' ? 'Mission'
    : mode.type === 'daily' ? 'Daily' : 'Level';
  $('level').textContent = mode.type === 'level' ? mode.level
    : mode.type === 'daily' ? '📅' : speedLevel();
  $('length').textContent = state ? state.snake.length : 3;
  const def = missionDef();
  $('missionBar').classList.toggle('hidden', !def);
  if (def && state) {
    $('missionText').textContent = '🎯 ' + state.eaten + '/' + def.food +
      ' food · ' + state.score + '/' + def.score + ' pts';
    const pct = Math.min(100, Math.max(state.eaten / def.food,
                                       state.score / def.score) * 100);
    $('missionFill').style.width = pct + '%';
  }
  const left = state && state.bonus
    ? Math.max(0, Math.ceil((state.bonusUntil - Date.now()) / 1000)) : 0;
  $('bonusTimer').classList.toggle('hidden', !(state && state.bonus));
  $('bonusSecs').textContent = left;
  const act = state ? activePowerups(state, Date.now()) : [];
  $('powerHud').classList.toggle('hidden', act.length === 0);
  $('powerHud').innerHTML = act.map(p =>
    '<span class="chip">' + p.icon + ' ' + p.name + ' ' +
    Math.ceil(p.remainingMs / 1000) + 's</span>').join('');
}
function updateModeLabel() {
  const el = $('modeLabel');
  if (mode.type === 'level') {
    const d = levelDef(mode.level);
    el.innerHTML = 'Mode: <b>Level ' + d.n + ' mission</b> — eat ' + d.food +
      ' food or score ' + d.score + ' · reward 🪙' + d.coins;
  } else if (mode.type === 'daily') {
    const d = mode.def;
    el.innerHTML = 'Mode: <b>Daily challenge ' + d.date + '</b> — ' +
      MAPS[d.map].name + ' map, eat ' + d.food + ' food or score ' + d.score +
      ' · reward 🪙' + d.coins;
  } else {
    el.innerHTML = 'Mode: <b>Classic endless</b> — pick a level or the daily ' +
      'challenge from the menus above';
  }
}

/* ---- Drawing ---- */
function round(x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
}
function orb(p, color, scale) {
  const cell = canvas.width / GRID, cx = (p.x + .5) * cell, cy = (p.y + .5) * cell;
  const pulse = reduced ? 1 : 1 + Math.sin(Date.now() / 180) * .13;
  ctx.save();
  if (!reduced) { // expanding pulse ring
    const ring = ((Date.now() / 900) % 1);
    ctx.globalAlpha = (1 - ring) * .5; ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, cell * (.35 + ring * .45) * scale, 0, 7); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.shadowColor = color; ctx.shadowBlur = 20; ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(cx, cy, cell * .32 * scale * pulse, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.beginPath(); ctx.arc(cx - 3, cy - 3, 3, 0, 7); ctx.fill();
  ctx.restore();
}
function burst(x, y, color, count, power) {
  if (reduced) return;
  const cell = canvas.width / GRID;
  for (let i = 0; i < (count || 16); i++) {
    const a = Math.random() * Math.PI * 2, v = (Math.random() * .8 + .3) * (power || 3);
    particles.push({ x:(x+.5)*cell, y:(y+.5)*cell, vx:Math.cos(a)*v, vy:Math.sin(a)*v,
      life:1, decay:.03 + Math.random()*.03, color, size:2 + Math.random()*2.5, grav:0 });
  }
}
function celebrate() { // level-up confetti
  if (reduced) return;
  const colors = ['#22d3ee','#22c55e','#facc15','#f472b6','#c084fc','#fb923c'];
  for (let i = 0; i < 110; i++) {
    particles.push({
      x: Math.random() * canvas.width, y: -10 - Math.random() * 80,
      vx: (Math.random() - .5) * 2.4, vy: 1.6 + Math.random() * 2.6,
      life: 1, decay: .006 + Math.random() * .008,
      color: colors[i % colors.length], size: 2.5 + Math.random() * 3, grav: .045
    });
  }
}
function spawnTrail() {
  const trail = save.equipped.trail;
  if (reduced || trail === 'none' || !state) return;
  const cell = canvas.width / GRID, head = state.snake[0],
        tail = state.snake[state.snake.length - 1];
  const skin = save.equipped.skin;
  const base = skin === 'rainbow'
    ? 'hsl(' + (Date.now() / 12 % 360) + ' 95% 62%)' : SKINS[skin][0];
  if (trail === 'comet') {
    trailGhosts.push({ x: head.x, y: head.y, life: 1, color: base });
    if (trailGhosts.length > 26) trailGhosts.shift();
  } else if (trail === 'spark') {
    particles.push({ x:(tail.x+.5)*cell, y:(tail.y+.5)*cell,
      vx:(Math.random()-.5)*1.6, vy:(Math.random()-.5)*1.6,
      life:1, decay:.07, color:'#facc15', size:2, grav:0 });
  } else if (trail === 'bubbles') {
    particles.push({ x:(tail.x+.5)*cell+(Math.random()-.5)*10, y:(tail.y+.5)*cell,
      vx:(Math.random()-.5)*.5, vy:-.9-Math.random()*.7,
      life:1, decay:.025, color:'rgba(125,211,252,.8)', size:3+Math.random()*3, grav:0, ring:true });
  } else if (trail === 'stars') {
    particles.push({ x:(tail.x+.5)*cell, y:(tail.y+.5)*cell,
      vx:(Math.random()-.5)*.8, vy:(Math.random()-.5)*.8,
      life:1, decay:.04, color:'#fde68a', size:3.2, grav:0, star:true });
  }
}
function draw() {
  if (!state) return;
  const cell = canvas.width / GRID, now = Date.now();
  const theme = THEME_CANVAS[save.equipped.theme] || THEME_CANVAS.midnight;
  ctx.save();
  if (shake > .2 && !reduced) {
    ctx.translate((Math.random()-.5)*shake, (Math.random()-.5)*shake);
    shake *= .86;
  } else shake = 0;
  // Animated background: base + two slowly drifting glow orbs
  ctx.fillStyle = theme.bg; ctx.fillRect(-14, -14, canvas.width + 28, canvas.height + 28);
  if (!reduced) {
    const t = now / 4200;
    [[theme.orb1, .3 + .22*Math.sin(t), .25 + .18*Math.cos(t*.8)],
     [theme.orb2, .72 + .2*Math.cos(t*.7), .78 + .16*Math.sin(t*.9)]].forEach(([c,fx,fy]) => {
      const g = ctx.createRadialGradient(fx*canvas.width, fy*canvas.height, 0,
                                         fx*canvas.width, fy*canvas.height, 210);
      g.addColorStop(0, c + 'aa'); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
    });
  }
  ctx.strokeStyle = theme.grid; ctx.lineWidth = 1;
  for (let i = 1; i < GRID; i++) {
    ctx.beginPath(); ctx.moveTo(i*cell, 0); ctx.lineTo(i*cell, canvas.height); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i*cell); ctx.lineTo(canvas.width, i*cell); ctx.stroke();
  }
  // Obstacles / walls
  const obstacles = obstaclesFor(state.map, state.tick, state.walls);
  obstacles.forEach(o => {
    ctx.save();
    ctx.shadowColor = state.map === 'arena' ? '#f43f5e' : '#64748b';
    ctx.shadowBlur = 9;
    ctx.fillStyle = state.map === 'arena' ? '#881337' : '#334155';
    round(o.x*cell+2, o.y*cell+2, cell-4, cell-4, 5); ctx.fill();
    ctx.strokeStyle = state.map === 'arena' ? '#fb7185' : '#94a3b8';
    ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  });
  if (state.walls) {
    ctx.strokeStyle = powerActive(state,'ghost',now) ? '#c084fc' : '#f43f5e';
    ctx.lineWidth = 5; ctx.strokeRect(2, 2, canvas.width-4, canvas.height-4);
  }
  // Comet trail ghosts (under the snake)
  trailGhosts = trailGhosts.filter(g => g.life > 0);
  trailGhosts.forEach(g => {
    g.life -= .045;
    ctx.save(); ctx.globalAlpha = Math.max(0, g.life) * .4;
    ctx.fillStyle = g.color; ctx.shadowColor = g.color; ctx.shadowBlur = 14;
    const pad = 3 + (1 - g.life) * 6;
    round(g.x*cell+pad, g.y*cell+pad, cell-pad*2, cell-pad*2, 7); ctx.fill();
    ctx.restore();
  });
  if (state.food) orb(state.food, '#fb7185', 1);
  if (state.bonus) orb(state.bonus, '#facc15', 1.3);
  if (state.powerup) {
    const def = POWERUPS[state.powerup.type], p = state.powerup;
    const cx = (p.x+.5)*cell, cy = (p.y+.5)*cell;
    const pulse = reduced ? 1 : 1 + Math.sin(now/150) * .1;
    ctx.save();
    ctx.shadowColor = def.color; ctx.shadowBlur = 22;
    ctx.fillStyle = 'rgba(10,18,40,.92)';
    ctx.beginPath(); ctx.arc(cx, cy, cell*.46*pulse, 0, 7); ctx.fill();
    ctx.strokeStyle = def.color; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.shadowBlur = 0; ctx.font = Math.round(cell*.62) + 'px system-ui';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(def.icon, cx, cy + 1);
    ctx.restore();
  }
  // Magnet radius hint
  if (powerActive(state, 'magnet', now)) {
    const h = state.snake[0];
    ctx.save(); ctx.globalAlpha = .16; ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.arc((h.x+.5)*cell, (h.y+.5)*cell, cell*4, 0, 7); ctx.stroke();
    ctx.restore();
  }
  // Snake (glow trail body)
  const skin = save.equipped.skin, ghost = powerActive(state, 'ghost', now);
  state.snake.forEach((p, i) => {
    let c;
    if (skin === 'rainbow') c = 'hsl(' + ((i*18 + now/12) % 360) + ' 95% 62%)';
    else c = i === 0 ? SKINS[skin][0] : SKINS[skin][1];
    ctx.save();
    if (ghost) ctx.globalAlpha = .55;
    ctx.shadowColor = c; ctx.shadowBlur = i === 0 ? 18 : 9; ctx.fillStyle = c;
    const pad = i === 0 ? 1.5 : 2.5;
    round(p.x*cell+pad, p.y*cell+pad, cell-pad*2, cell-pad*2, 7); ctx.fill();
    ctx.restore();
    if (i === 0) {
      if (powerActive(state, 'shield', now)) { // shield bubble around head
        ctx.save(); ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.5;
        ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 14;
        ctx.globalAlpha = .65 + (reduced ? 0 : Math.sin(now/200) * .25);
        ctx.beginPath(); ctx.arc((p.x+.5)*cell, (p.y+.5)*cell, cell*.72, 0, 7);
        ctx.stroke(); ctx.restore();
      }
      ctx.fillStyle = '#04121a';
      const ex = p.x*cell + cell/2 + state.dir.x*4,
            ey = p.y*cell + cell/2 + state.dir.y*4,
            px = state.dir.y, py = state.dir.x;
      [-4.5, 4.5].forEach(o => {
        ctx.beginPath(); ctx.arc(ex + px*o, ey + py*o, 2.4, 0, 7); ctx.fill();
      });
    }
  });
  // Particles
  particles = particles.filter(p => p.life > 0);
  particles.forEach(p => {
    p.x += p.vx; p.y += p.vy; p.vy += p.grav || 0; p.life -= p.decay || .04;
    ctx.save(); ctx.globalAlpha = Math.max(0, p.life);
    if (p.ring) {
      ctx.strokeStyle = p.color; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.stroke();
    } else if (p.star) {
      ctx.fillStyle = p.color; ctx.font = (p.size*3.4) + 'px system-ui';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', p.x, p.y);
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
    }
    ctx.restore();
  });
  ctx.restore();
}
function frame() { draw(); requestAnimationFrame(frame); }

/* ---- Game flow ---- */
function newState() {
  return {
    snake: [{x:10,y:10},{x:9,y:10},{x:8,y:10}], dir: {x:1,y:0},
    food: null, bonus: null, bonusUntil: 0, powerup: null, power: {},
    score: 0, eaten: 0, coinsEarned: 0, shieldSaves: 0, tick: 0,
    walls: $('walls').checked, speed: $('speed').value, map: $('map').value,
    now: Date.now()
  };
}
function blockedCells(extra) {
  return obstaclesFor(state.map, state.tick, state.walls)
    .concat(extra || []);
}
function showOverlay(title, html, btn, action, secondary) {
  $('ovTitle').textContent = title;
  $('ovText').innerHTML = html;
  $('startBtn').textContent = btn;
  overlayAction = action || (() => start());
  const sec = $('secondaryBtn');
  if (secondary) {
    sec.textContent = secondary.label;
    secondaryAction = secondary.action;
    sec.classList.remove('hidden');
  } else { secondaryAction = null; sec.classList.add('hidden'); }
  $('nameRow').classList.add('hidden');
  $('overlay').classList.remove('hidden');
}
function hideOverlay() { $('overlay').classList.add('hidden'); }
function readyOverlay() {
  const def = missionDef();
  if (mode.type === 'level') {
    showOverlay('Level ' + def.n,
      '🎯 Eat <b>' + def.food + ' food</b> or score <b>' + def.score +
      ' points</b>.<br>Map: ' + MAPS[$('map').value].name +
      ' · Reward 🪙' + def.coins +
      '<br>Swipe or use arrow keys / WASD. Grab power-ups!',
      '▶ Play Level ' + def.n);
  } else if (mode.type === 'daily') {
    showOverlay('Daily Challenge',
      '📅 ' + def.date + ' · ' + MAPS[def.map].name + ' map<br>🎯 Eat <b>' +
      def.food + ' food</b> or score <b>' + def.score + ' points</b>.' +
      '<br>Reward 🪙' + def.coins + ' · Streak 🔥 ' +
      currentStreak(save.daily, dateKey(new Date())) + ' day(s)',
      '▶ Play Daily');
  } else {
    showOverlay('Ready?',
      'Swipe or use arrow keys / WASD.<br>Eat glowing food (+10, +1 🪙). ' +
      'Golden bonus = +50, hurry!<br>Grab power-ups: 🛡️ 🐌 ✖️2 🧲 👻<br>' +
      "Don't hit yourself.",
      '▶ Play');
  }
}
function resetPreview() {
  state = newState();
  state.food = freeCell(state.snake, blockedCells());
  particles = []; trailGhosts = []; dirQueue = [];
  hud(); updateModeLabel();
}
function start() {
  ensureAudio(); startMusic(); // music only ever starts after user interaction
  state = newState();
  state.food = freeCell(state.snake, blockedCells());
  particles = []; trailGhosts = []; dirQueue = [];
  running = true; paused = false; over = false; pendingScore = null;
  coinsAwardedThisRun = 0;
  runStartedAt = Date.now(); pausedTotal = 0;
  nextPowerAt = Date.now() + 7000 + Math.random() * 4000;
  save.stats.games++; persist(); awardAchievements();
  $('pauseBtn').textContent = '⏸'; $('centerBtn').textContent = '⏸';
  hideOverlay(); hud(); sfx.start(); loop();
}
function loop() {
  clearTimeout(timer);
  if (!running || paused || over) return;
  timer = setTimeout(tick, interval());
}
function syncCoins() { // award coins earned inside stepState/magnetStep
  const delta = state.coinsEarned - coinsAwardedThisRun;
  if (delta > 0) { coinsAwardedThisRun = state.coinsEarned; earnCoins(save, delta); }
}
function onFoodEaten() {
  sfx.food(); vibrate(18);
  burst(state.snake[0].x, state.snake[0].y, '#fb7185');
  save.stats.foods++;
  save.stats.bestLength = Math.max(save.stats.bestLength, state.snake.length);
  if (state.eaten % 5 === 0) { // in-run speed level-up celebration
    celebrate(); sfx.levelup();
    if (!state.bonus) {
      state.bonus = freeCell(state.snake.concat([state.food]),
        blockedCells(state.powerup ? [state.powerup] : []));
      state.bonusUntil = Date.now() + 6000;
    }
  }
  persist(); awardAchievements();
}
function maybeSpawnPowerup(now) {
  if (state.powerup && now > state.powerup.expiresAt) {
    state.powerup = null;
    nextPowerAt = now + 9000 + Math.random() * 7000;
  }
  if (!state.powerup && now >= nextPowerAt) {
    const type = POWERUP_IDS[Math.floor(Math.random() * POWERUP_IDS.length)];
    const cell = freeCell(state.snake,
      blockedCells([state.food, state.bonus].filter(Boolean)));
    if (cell) state.powerup = { ...cell, type, expiresAt: now + 9000 };
    nextPowerAt = now + 14000 + Math.random() * 8000;
  }
}
function tick() {
  if (!running || paused || over) return;
  const now = Date.now();
  state.now = now; state.tick++;
  if (dirQueue.length) {
    const d = dirQueue.shift();
    if (!(d.x === -state.dir.x && d.y === -state.dir.y)) state.dir = d;
  }
  if (state.bonus && now > state.bonusUntil) state.bonus = null;
  maybeSpawnPowerup(now);
  // Arena blocks must never sit on food/bonus/power-up
  const obs = obstaclesFor(state.map, state.tick, state.walls);
  const covered = p => p && obs.some(o => o.x === p.x && o.y === p.y);
  if (covered(state.food))
    state.food = freeCell(state.snake, blockedCells([state.bonus, state.powerup].filter(Boolean)));
  if (covered(state.bonus)) state.bonus = null;
  if (covered(state.powerup)) state.powerup = null;

  const ev = stepState(state);
  syncCoins();
  if (ev === 'dead') return gameOver();
  if (ev === 'shield') {
    sfx.shield(); vibrate([60, 40, 60]); shake = 7;
    burst(state.snake[0].x, state.snake[0].y, '#38bdf8', 22, 3.6);
    toast('🛡️ Shield saved you!');
    save.stats.shieldSaves++; persist(); awardAchievements();
  } else if (ev === 'food') {
    onFoodEaten();
  } else if (ev === 'bonus') {
    sfx.bonus(); sfx.coin(); vibrate(35); shake = Math.max(shake, 4);
    burst(state.snake[0].x, state.snake[0].y, '#facc15', 26, 4);
    toast('★ Bonus +50 · 🪙+5');
    persist(); awardAchievements();
  } else if (ev === 'powerup') {
    const def = POWERUPS[state.lastPowerup];
    sfx.power(); vibrate(30);
    burst(state.snake[0].x, state.snake[0].y, def.color, 24, 3.8);
    toast(def.icon + ' ' + def.name + ' — ' + def.desc);
    save.stats.powerups++; persist(); awardAchievements();
  }
  // Magnet pulls / auto-collects food after the move
  if (magnetStep(state) === 'food') { syncCoins(); onFoodEaten(); }
  spawnTrail();
  hud();
  if (checkMission()) return;
  loop();
}
function runSeconds() {
  return Math.max(0, Math.round((Date.now() - runStartedAt - pausedTotal) / 1000));
}
function finishRunStats() {
  const secs = runSeconds();
  save.stats.totalTime += secs;
  save.stats.longestTime = Math.max(save.stats.longestTime, secs);
  save.stats.bestLength = Math.max(save.stats.bestLength, state.snake.length);
  const lvl = mode.type === 'level' ? mode.level : speedLevel();
  save.stats.bestLevel = Math.max(save.stats.bestLevel, lvl);
  if (state.score > save.best) save.best = state.score;
  persist();
  return secs;
}
function offerLeaderboard(modeName) {
  if (!qualifiesForLeaderboard(save.leaderboard, state.score)) return;
  pendingScore = { score: state.score,
    level: mode.type === 'level' ? mode.level : speedLevel(),
    mode: modeName, date: dateKey(new Date()) };
  $('playerName').value = save.playerName || '';
  $('saveScoreBtn').disabled = false;
  $('saveScoreBtn').textContent = 'Save score';
  $('nameRow').classList.remove('hidden');
}
function checkMission() {
  const def = missionDef();
  if (!def || !missionComplete(def, state.eaten, state.score)) return false;
  over = true; running = false; clearTimeout(timer);
  const secs = finishRunStats();
  celebrate(); shake = Math.max(shake, 3); sfx.levelup(); vibrate([50, 50, 120]);
  if (mode.type === 'level') {
    const wasDone = save.completed.includes(mode.level);
    const prog = completeLevel(
      { completed: save.completed, highestUnlocked: save.highestUnlocked }, mode.level);
    save.completed = prog.completed; save.highestUnlocked = prog.highestUnlocked;
    awardCoins(def.coins, 'Level ' + def.n + ' complete');
    persist(); awardAchievements(); refreshMapOptions();
    const next = def.n < 20 ? def.n + 1 : null;
    const unlockNote = def.n + 1 === 5 ? '<br>🗺️ <b>Maze map unlocked!</b>'
      : def.n + 1 === 10 ? '<br>🏟️ <b>Arena map unlocked!</b>' : '';
    showOverlay('🎉 Level ' + def.n + ' Complete!',
      'Score <b>' + state.score + '</b> · ' + state.eaten + ' food · ' + secs + 's' +
      '<br>Reward 🪙' + def.coins + (wasDone ? ' (replay)' : '') + unlockNote +
      (next ? '<br>Level ' + next + ' is now unlocked.' : '<br>You beat all 20 levels! 👑'),
      next ? '▶ Next: Level ' + next : '↻ Play again',
      next ? () => selectLevel(next, true) : () => start(),
      { label: '🗺️ Levels', action: () => openPanel('levels') });
  } else { // daily
    const today = dateKey(new Date());
    const firstToday = save.daily.lastCompleted !== today;
    if (firstToday) {
      save.daily.streak = nextStreak(save.daily, today);
      save.daily.lastCompleted = today;
      save.stats.dailies++;
      save.stats.bestStreak = Math.max(save.stats.bestStreak, save.daily.streak);
      awardCoins(def.coins, 'Daily challenge complete');
    }
    persist(); awardAchievements();
    showOverlay('📅 Daily Complete!',
      'Score <b>' + state.score + '</b> · ' + state.eaten + ' food · ' + secs + 's' +
      '<br>Streak 🔥 <b>' + save.daily.streak + ' day(s)</b>' +
      (firstToday ? '<br>Reward 🪙' + def.coins : '<br>(already completed today)'),
      '↻ Play again', () => start(),
      { label: '🏆 Scores', action: () => openPanel('scores') });
  }
  offerLeaderboard(mode.type === 'level' ? 'Level ' + mode.level : 'Daily');
  hud();
  return true;
}
function gameOver() {
  over = true; running = false; clearTimeout(timer);
  sfx.death(); vibrate([90, 50, 140]); shake = 11;
  burst(state.snake[0].x, state.snake[0].y, '#f43f5e', 30, 4.4);
  const isBest = state.score > save.best;
  const secs = finishRunStats();
  awardAchievements();
  const def = missionDef();
  const progress = def
    ? '<br>🎯 ' + state.eaten + '/' + def.food + ' food · ' +
      state.score + '/' + def.score + ' pts — so close!'
    : '<br>Level ' + speedLevel() + ' · ' + secs + 's';
  showOverlay('Game Over',
    'Score <b>' + state.score + '</b>' + progress +
    '<br>' + (isBest ? '🏆 New high score!' : 'Best: ' + save.best) +
    ' · 🪙' + state.coinsEarned + ' earned',
    '↻ Play again', () => start(),
    { label: '🗺️ Menu', action: () => openPanel('levels') });
  offerLeaderboard(mode.type === 'level' ? 'Level ' + mode.level
    : mode.type === 'daily' ? 'Daily' : 'Classic');
  hud();
}
function togglePause() {
  if (over || !running) { if (over) start(); return; }
  paused = !paused;
  $('pauseBtn').textContent = paused ? '▶' : '⏸';
  $('centerBtn').textContent = paused ? '▶' : '⏸';
  if (paused) {
    pausedAt = Date.now(); clearTimeout(timer);
    showOverlay('Paused', 'Take a breath. Your snake is waiting.',
      '▶ Resume', () => togglePause());
  } else {
    pausedTotal += Date.now() - pausedAt;
    hideOverlay(); loop();
  }
}
function setDir(x, y) {
  if (!$('panel').classList.contains('hidden') ||
      !$('tutorial').classList.contains('hidden')) return;
  const last = dirQueue[dirQueue.length - 1] || (state && state.dir);
  if (!last || (last.x === x && last.y === y)) return;
  if (dirQueue.length < 3) dirQueue.push({ x, y });
  if (!running && !over && !paused) start();
}

/* ---- Mode selection ---- */
function selectClassic() {
  mode = { type: 'classic' };
  if (!isMapUnlocked($('map').value, save.highestUnlocked)) $('map').value = 'classic';
  closePanel(); resetPreview(); readyOverlay();
}
function selectLevel(n, autoStart) {
  if (!isLevelUnlocked(n, save.highestUnlocked)) {
    toast('🔒 Complete Level ' + (n - 1) + ' to unlock Level ' + n);
    return;
  }
  mode = { type: 'level', level: n };
  const def = levelDef(n);
  if (isMapUnlocked(def.map, save.highestUnlocked)) $('map').value = def.map;
  $('speed').value = def.speed;
  closePanel(); resetPreview();
  if (autoStart) start(); else readyOverlay();
}
function selectDaily(autoStart) {
  const def = dailyChallenge(dateKey(new Date()));
  mode = { type: 'daily', def };
  $('map').value = def.map;          // daily map is playable even if locked
  $('speed').value = def.speed;
  $('walls').checked = def.walls;
  closePanel(); resetPreview();
  if (autoStart) start(); else readyOverlay();
}

/* ---- Menu panels ---- */
let currentTab = 'levels';
function openPanel(tab) {
  if (running && !paused) togglePause();
  currentTab = tab || currentTab;
  $('panel').classList.remove('hidden');
  renderPanel();
}
function closePanel() { $('panel').classList.add('hidden'); }
function fmtTime(secs) {
  secs = Math.round(secs || 0);
  return Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
}
function esc(s) {
  return String(s).replace(/[&<>"']/g,
    c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function renderPanel() {
  document.querySelectorAll('[data-tab]').forEach(b =>
    b.classList.toggle('active', b.dataset.tab === currentTab));
  document.querySelectorAll('[data-pane]').forEach(p =>
    p.classList.toggle('hidden', p.dataset.pane !== currentTab));
  ({ levels: renderLevels, shop: renderShop, daily: renderDaily,
     badges: renderBadges, scores: renderScores,
     settings: renderSettings })[currentTab]();
}
function pane(name) { return document.querySelector('[data-pane="' + name + '"]'); }

function renderLevels() {
  const el = pane('levels');
  el.innerHTML =
    '<h3>🗺️ Levels 1–20</h3>' +
    '<p class="sub">Reach the food <b>or</b> score target to complete a mission ' +
    'and unlock the next level. Maze unlocks at Level 5, Arena at Level 10. ' +
    'Progress: <b>' + save.completed.length + '/20</b> complete.</p>' +
    '<button class="wide-btn" id="classicBtn">▶ Classic endless mode</button>' +
    '<div class="level-grid">' +
    LEVELS.map(d => {
      const unlocked = isLevelUnlocked(d.n, save.highestUnlocked);
      const done = save.completed.includes(d.n);
      const cls = 'level-btn' + (done ? ' done' : '') +
        (unlocked && !done && d.n === save.highestUnlocked ? ' current' : '');
      return '<button class="' + cls + '" data-level="' + d.n + '"' +
        (unlocked ? '' : ' disabled') + '>' +
        '<b>' + (unlocked ? d.n : '🔒') + '</b>' +
        (done ? '✅ done' : '🎯 ' + d.food + '🍎/' + d.score) +
        '<br>' + MAPS[d.map].name + ' · 🪙' + d.coins + '</button>';
    }).join('') + '</div>';
  if (showDemo()) {
    el.innerHTML +=
      '<h3>🤖 Demo rivals to beat (sample players)</h3>' +
      '<p class="sub">Built-in demo/sample rivals — not real people and not ' +
      'your progress. Beat their target score on each map and level.</p>' +
      Object.values(MAPS).map(m =>
        '<p class="sub"><b>' + m.name + ':</b> ' +
        DEMO_RIVALS_BY_MAP[m.id].map(r =>
          esc(r.name) + ' ' + r.score + ' pts (Lv' + r.level + ')').join(' · ') +
        '</p>').join('') +
      '<div class="rival-grid">' +
      DEMO_LEVEL_RIVALS.map(r =>
        '<div>Lv' + r.level + ' · ' + MAPS[r.map].name + '<b>' +
        esc(r.name) + ' — beat ' + r.score + '</b></div>').join('') +
      '</div>';
  }
  $('classicBtn').onclick = () => { sfx.click(); selectClassic(); };
  el.querySelectorAll('[data-level]').forEach(b => {
    b.onclick = () => { sfx.click(); selectLevel(+b.dataset.level, false); };
  });
}
const SHOP_GROUPS = [
  { type:'skin', title:'🐍 Snake skins' },
  { type:'trail', title:'✨ Trails' },
  { type:'theme', title:'🎨 Board themes' }
];
function swatchStyle(item) {
  if (item.type === 'skin') {
    if (item.value === 'rainbow')
      return 'background:conic-gradient(#f43f5e,#facc15,#22c55e,#22d3ee,#c084fc,#f43f5e)';
    return 'background:linear-gradient(135deg,' + SKINS[item.value][0] +
           ',' + SKINS[item.value][1] + ')';
  }
  if (item.type === 'theme') {
    const t = THEME_CANVAS[item.value];
    return 'background:radial-gradient(circle at 35% 35%,' + t.orb1 + ',' + t.bg + ')';
  }
  return 'background:#172554';
}
function swatchIcon(item) {
  if (item.type !== 'trail') return '';
  return { none:'🚫', spark:'✨', comet:'☄️', bubbles:'🫧', stars:'⭐' }[item.value] || '';
}
function renderShop() {
  const el = pane('shop');
  el.innerHTML =
    '<h3>🛒 Shop</h3>' +
    '<p>Balance: <span class="coin-balance">🪙 ' + save.coins + '</span></p>' +
    '<p class="sub">Earn coins from food (+1), golden bonuses (+5), level ' +
    'missions and the daily challenge (+50). Full catalogue: <b>' +
    SHOP.length + ' items</b> (' +
    SHOP_GROUPS.map(g => SHOP.filter(i => i.type === g.type).length + ' ' +
      g.type + 's').join(', ') + ') · you own <b>' +
    SHOP.filter(i => save.owned.includes(i.id)).length + '/' + SHOP.length +
    '</b>. Prices are in-game coins only — no real money.</p>' +
    SHOP_GROUPS.map(g =>
      '<h3>' + g.title + '</h3>' +
      SHOP.filter(i => i.type === g.type).map(item => {
        const owned = save.owned.includes(item.id);
        const equipped = save.equipped[item.type] === item.value;
        const afford = save.coins >= item.cost;
        const label = equipped ? 'Equipped ✓'
          : owned ? 'Equip' : '🪙 ' + item.cost;
        return '<div class="shop-item">' +
          '<div class="swatch" style="' + swatchStyle(item) +
          ';display:flex;align-items:center;justify-content:center;font-size:17px">' +
          swatchIcon(item) + '</div>' +
          '<div class="info"><b>' + item.name + '</b><span>' +
          (item.cost === 0 ? 'Free' : owned ? 'Owned' : 'Unlock for 🪙' + item.cost) +
          '</span></div>' +
          '<button class="buy-btn' + (equipped ? ' equipped' : '') +
          '" data-buy="' + item.id + '"' +
          (equipped || (!owned && !afford) ? ' disabled' : '') + '>' +
          label + '</button></div>';
      }).join('')
    ).join('');
  el.querySelectorAll('[data-buy]').forEach(b => {
    b.onclick = () => {
      const item = shopItem(b.dataset.buy);
      const wasOwned = save.owned.includes(item.id);
      const res = buyItem(save, item.id);
      if (!res.ok) { toast('🪙 Not enough coins for ' + item.name); return; }
      if (!wasOwned) { save.stats.purchases++; sfx.coin(); toast('🎉 Unlocked ' + item.name + '!'); }
      else { sfx.click(); toast('Equipped ' + item.name); }
      persist(); applySettings(); refreshSkinOptions(); hud();
      awardAchievements(); renderShop();
    };
  });
}
function renderDaily() {
  const el = pane('daily');
  const today = dateKey(new Date());
  const def = dailyChallenge(today);
  const doneToday = save.daily.lastCompleted === today;
  const streak = currentStreak(save.daily, today);
  el.innerHTML =
    '<h3>📅 Daily Challenge</h3>' +
    '<p class="sub">A new mission every day, seeded by the date — the same ' +
    'challenge for everyone today (' + today + ').</p>' +
    '<div class="stats-grid">' +
      '<div>Map<b>' + MAPS[def.map].name + '</b></div>' +
      '<div>Target<b>' + def.food + '🍎 / ' + def.score + '</b></div>' +
      '<div>Speed<b>' + def.speed + '</b></div>' +
      '<div>Walls<b>' + (def.walls ? 'On' : 'Off') + '</b></div>' +
      '<div>Reward<b>🪙' + def.coins + '</b></div>' +
      '<div>Streak<b>🔥 ' + streak + '</b></div>' +
    '</div>' +
    '<p>' + (doneToday
      ? '✅ Completed today — great job! Come back tomorrow to keep your 🔥 streak going. You can still replay for score.'
      : 'Finish today’s challenge to earn 🪙' + def.coins +
        ' and grow your daily streak 🔥.') + '</p>' +
    '<button class="wide-btn primary" id="dailyBtn">▶ Play today’s challenge</button>' +
    '<p class="sub">Your daily history: ' +
    (save.daily.lastCompleted
      ? 'last completed <b>' + save.daily.lastCompleted + '</b>, streak 🔥 ' +
        streak + ', total completed ' + save.stats.dailies + '.'
      : 'not completed yet — today can be your first!') + '</p>' +
    (showDemo()
      ? '<h3>🗓️ Past daily missions (examples)</h3>' +
        '<p class="sub">The seeded missions from the last 7 days, shown as ' +
        'examples of what daily challenges look like. Nobody is claimed to ' +
        'have completed them.</p>' +
        dailyHistoryExamples(today, 7).map(d =>
          '<div class="score-row"><span class="who"><b>' + d.date + '</b> ' +
          '<span class="meta">' + MAPS[d.map].name + ' · ' + d.speed +
          ' · walls ' + (d.walls ? 'on' : 'off') + '</span></span>' +
          '<span class="pts">' + d.food + '🍎 / ' + d.score + '</span></div>'
        ).join('') +
        '<h3>🤖 Sample daily results (Demo)</h3>' +
        DEMO_DAILY_EXAMPLES.map(e =>
          '<div class="score-row"><span class="who"><b>' + esc(e.name) +
          '</b> <span class="meta">sample result · 🔥' + e.streak +
          ' streak example</span></span><span class="pts">' + e.food +
          '🍎 · ' + e.score + ' pts</span></div>').join('')
      : '');
  $('dailyBtn').onclick = () => { sfx.click(); selectDaily(false); };
}
function renderBadges() {
  const el = pane('badges');
  const got = ACHIEVEMENTS.filter(a => save.achievements[a.id]).length;
  el.innerHTML =
    '<h3>🏅 Achievements (' + got + '/' + ACHIEVEMENTS.length + ')</h3>' +
    '<p class="sub">✅ Unlocked badges are yours, earned by your own play. ' +
    '🔒 Locked badges show exactly how to earn them. Demo/sample players ' +
    'never unlock badges for you.</p>' +
    ACHIEVEMENTS.map(a => {
      const unlocked = !!save.achievements[a.id];
      return '<div class="badge-item' + (unlocked ? '' : ' locked') + '">' +
        '<div class="icon">' + (unlocked ? a.icon : '🔒') + '</div>' +
        '<div class="info"><b>' + a.name + '</b><span>' +
        (unlocked
          ? '✅ Unlocked — ' + a.desc +
            (save.achievements[a.id] ? ' · earned ' + save.achievements[a.id] : '')
          : '🔒 Locked — how to earn: ' + a.desc) +
        '</span></div></div>';
    }).join('') +
    (showDemo()
      ? '<h3>🤖 Sample badge collections (Demo)</h3>' +
        DEMO_BADGE_SHOWCASE.map(e =>
          '<div class="score-row"><span class="who"><b>' + esc(e.name) +
          '</b> <span class="meta">' + e.note + '</span></span>' +
          '<span class="pts">🏅 ' + e.badges + '/' + ACHIEVEMENTS.length +
          '</span></div>').join('')
      : '');
}
function renderScores() {
  const el = pane('scores');
  const s = save.stats;
  const board = mergedLeaderboard(save.leaderboard, showDemo(), 15);
  const d = DEMO_STATS_EXAMPLE;
  el.innerHTML =
    '<h3>🏆 Leaderboard — you vs demo rivals</h3>' +
    (showDemo()
      ? '<p class="sub">🤖 <b>Demo/sample players</b> are built-in rivals to ' +
        'beat — not real people, and not your scores. Your own saved scores ' +
        'merge into this list and can overtake them. Lowest demo rival: ' +
        DEMO_LEADERBOARD[DEMO_LEADERBOARD.length - 1].score +
        ' pts; top demo rival: ' + DEMO_LEADERBOARD[0].score + ' pts.</p>'
      : '<p class="sub">Demo rivals are hidden (Settings). Showing only ' +
        'your own saved scores.</p>') +
    (board.length
      ? board.map((e, i) =>
          '<div class="score-row' + (e.demo ? ' demo-row' : '') +
          '"><span class="rank">' +
          (['🥇','🥈','🥉'][i] || '#' + (i + 1)) + '</span>' +
          '<span class="who"><b>' + esc(e.name) + '</b> ' +
          (e.demo ? '<span class="chip chip-demo">DEMO</span> '
                  : '<span class="chip chip-you">YOU</span> ') +
          '<span class="meta">' + esc(e.mode) + ' · Lv' + e.level +
          (e.date ? ' · ' + e.date : e.demo ? ' · sample player' : '') +
          '</span></span>' +
          '<span class="pts">' + e.score + '</span></div>').join('')
      : '<p class="sub">No scores yet — finish a game and save your name!</p>') +
    '<h3>📊 Your stats</h3>' +
    '<div class="stats-grid">' +
      '<div>Best score<b>' + save.best + '</b></div>' +
      '<div>Best level<b>' + s.bestLevel + '</b></div>' +
      '<div>Games played<b>' + s.games + '</b></div>' +
      '<div>Longest game<b>' + fmtTime(s.longestTime) + '</b></div>' +
      '<div>Total play time<b>' + fmtTime(s.totalTime) + '</b></div>' +
      '<div>Best length<b>' + s.bestLength + '</b></div>' +
      '<div>Food eaten<b>' + s.foods + '</b></div>' +
      '<div>Power-ups<b>' + s.powerups + '</b></div>' +
      '<div>Coins earned<b>🪙' + save.totalCoinsEarned + '</b></div>' +
    '</div>' +
    (showDemo()
      ? '<h3>🤖 ' + d.label + '</h3>' +
        '<div class="stats-grid demo-stats">' +
          '<div>Best score<b>' + d.best + '</b></div>' +
          '<div>Best level<b>' + d.bestLevel + '</b></div>' +
          '<div>Games played<b>' + d.games + '</b></div>' +
          '<div>Longest game<b>' + fmtTime(d.longestTime) + '</b></div>' +
          '<div>Total play time<b>' + fmtTime(d.totalTime) + '</b></div>' +
          '<div>Best length<b>' + d.bestLength + '</b></div>' +
          '<div>Food eaten<b>' + d.foods + '</b></div>' +
          '<div>Power-ups<b>' + d.powerups + '</b></div>' +
          '<div>Coins earned<b>🪙' + d.coinsEarned + '</b></div>' +
        '</div>' +
        '<h3>📰 Sample activity feed (Demo)</h3>' +
        DEMO_ACTIVITY.map(a =>
          '<div class="score-row demo-row"><span class="rank">' + a.icon +
          '</span><span class="who">' + esc(a.text) + '</span></div>').join('')
      : '') +
    '<p class="sub">Your scores and stats are stored only on this device. ' +
    'Demo/sample data is built into the game, works offline, and no data ' +
    'is collected.</p>';
}
function settingRow(id, title, desc, checked) {
  return '<div class="setting-row"><div>' + title + '<small>' + desc +
    '</small></div><label class="switch"><input type="checkbox" id="' + id +
    '"' + (checked ? ' checked' : '') + '><span class="track"></span></label></div>';
}
function renderSettings() {
  const el = pane('settings');
  const st = save.settings;
  el.innerHTML =
    '<h3>⚙️ Settings</h3>' +
    settingRow('setSound', '🔊 Sound effects', 'Eating, bonuses, power-ups and more', st.sound) +
    settingRow('setMusic', '🎵 Music', 'Generated neon loop (starts after you tap Play)', st.music) +
    settingRow('setVibration', '📳 Vibration', 'Haptic feedback on supported phones', st.vibration) +
    settingRow('setDemo', '🤖 Demo rivals & sample data', 'Show labelled demo/sample players, rival targets and examples (never your progress)', st.showDemoData !== false) +
    '<div class="setting-row"><div>🕹️ D-pad position<small>Which side the arrow pad sits on (phones)</small></div>' +
    '<div class="seg" id="dpadSeg">' +
      ['left','center','right'].map(side =>
        '<button data-side="' + side + '"' +
        (st.dpadSide === side ? ' class="active"' : '') + '>' +
        side[0].toUpperCase() + side.slice(1) + '</button>').join('') +
    '</div></div>' +
    '<button class="wide-btn" id="howToBtn">❓ How to play</button>' +
    '<p class="sub" style="text-align:center;margin-top:14px">' +
    'Neon Snake · Built by Winol Fernandes<br>No data is collected — ' +
    'progress lives only on this device.</p>';
  $('setSound').onchange = e => {
    save.settings.sound = e.target.checked; persist(); applySettings();
    if (e.target.checked) sfx.click();
  };
  $('setMusic').onchange = e => {
    save.settings.music = e.target.checked; persist();
    if (e.target.checked) { ensureAudio(); startMusic(); } else stopMusic();
  };
  $('setDemo').onchange = e => {
    save.settings.showDemoData = e.target.checked; persist();
    sfx.click(); renderSettings();
  };
  $('setVibration').onchange = e => {
    save.settings.vibration = e.target.checked; persist();
    if (e.target.checked) vibrate(40);
  };
  el.querySelectorAll('#dpadSeg button').forEach(b => {
    b.onclick = () => {
      save.settings.dpadSide = b.dataset.side; persist(); applySettings();
      sfx.click(); renderSettings();
    };
  });
  $('howToBtn').onclick = () => { closePanel(); showTutorial(); };
}
function applySettings() {
  document.body.dataset.theme = save.equipped.theme;
  document.body.dataset.dpad = save.settings.dpadSide;
  $('muteBtn').textContent = save.settings.sound ? '🔊' : '🔇';
}

/* ---- Selects (maps / skins reflect unlocks & ownership) ---- */
function refreshMapOptions() {
  const sel = $('map'), current = sel.value;
  sel.innerHTML = Object.values(MAPS).map(m => {
    const unlocked = isMapUnlocked(m.id, save.highestUnlocked);
    return '<option value="' + m.id + '"' + (unlocked ? '' : ' disabled') + '>' +
      m.name + (unlocked ? '' : ' 🔒 Lv' + m.unlockLevel) + '</option>';
  }).join('');
  sel.value = MAPS[current] ? current : 'classic';
  if (sel.selectedIndex < 0) sel.value = 'classic';
}
function refreshSkinOptions() {
  const sel = $('skin');
  const ownedSkins = SHOP.filter(i => i.type === 'skin' && save.owned.includes(i.id));
  sel.innerHTML = ownedSkins.map(i =>
    '<option value="' + i.value + '">' +
    i.value[0].toUpperCase() + i.value.slice(1) + '</option>').join('');
  sel.value = save.equipped.skin;
  if (sel.selectedIndex < 0) { sel.value = 'cyan'; save.equipped.skin = 'cyan'; }
}

/* ---- Tutorial ---- */
function showTutorial() {
  $('tutorialDontShow').checked = true;
  $('tutorial').classList.remove('hidden');
}
function hideTutorial() {
  $('tutorial').classList.add('hidden');
  if ($('tutorialDontShow').checked) { save.tutorialSeen = true; persist(); }
}

/* ---- Input ---- */
const DIRS = { up:[0,-1], down:[0,1], left:[-1,0], right:[1,0] };
document.querySelectorAll('[data-dir]').forEach(b =>
  b.addEventListener('pointerdown', e => {
    e.preventDefault(); ensureAudio();
    const d = DIRS[b.dataset.dir]; setDir(d[0], d[1]);
  }));
addEventListener('keydown', e => {
  const tag = (document.activeElement || {}).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
    if (e.key === 'Enter' && document.activeElement === $('playerName')) {
      e.preventDefault(); $('saveScoreBtn').click();
    }
    return;
  }
  if (e.key === 'Escape') { closePanel(); hideTutorial(); return; }
  const k = e.key.toLowerCase();
  const map = { arrowup:'up', w:'up', arrowdown:'down', s:'down',
                arrowleft:'left', a:'left', arrowright:'right', d:'right' };
  if (map[k]) { e.preventDefault(); const d = DIRS[map[k]]; setDir(d[0], d[1]); }
  else if (k === ' ') {
    e.preventDefault();
    if (!$('panel').classList.contains('hidden') ||
        !$('tutorial').classList.contains('hidden')) return;
    running || over ? togglePause() : start();
  }
  else if (k === 'enter' && (over || !running)) start();
});
let tx = 0, ty = 0;
canvas.addEventListener('touchstart', e => {
  tx = e.touches[0].clientX; ty = e.touches[0].clientY;
}, { passive: true });
canvas.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
canvas.addEventListener('touchend', e => {
  const dx = e.changedTouches[0].clientX - tx,
        dy = e.changedTouches[0].clientY - ty;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  ensureAudio();
  if (Math.abs(dx) > Math.abs(dy)) setDir(dx > 0 ? 1 : -1, 0);
  else setDir(0, dy > 0 ? 1 : -1);
});
$('startBtn').onclick = () => { ensureAudio(); (overlayAction || start)(); };
$('secondaryBtn').onclick = () => { ensureAudio(); if (secondaryAction) secondaryAction(); };
$('pauseBtn').onclick = togglePause;
$('centerBtn').onclick = togglePause;
$('muteBtn').onclick = () => {
  save.settings.sound = !save.settings.sound; persist(); applySettings();
  if (save.settings.sound) { ensureAudio(); sfx.click(); }
};
$('helpBtn').onclick = () => { ensureAudio(); sfx.click(); showTutorial(); };
$('tutorialClose').onclick = () => { ensureAudio(); sfx.click(); hideTutorial(); startMusic(); };
document.querySelectorAll('[data-panel]').forEach(b => {
  b.onclick = () => { ensureAudio(); sfx.click(); openPanel(b.dataset.panel); };
});
document.querySelectorAll('[data-tab]').forEach(b => {
  b.onclick = () => { sfx.click(); currentTab = b.dataset.tab; renderPanel(); };
});
$('panelClose').onclick = () => { sfx.click(); closePanel(); };
$('panel').addEventListener('click', e => { if (e.target === $('panel')) closePanel(); });
$('saveScoreBtn').onclick = () => {
  if (!pendingScore) return;
  const name = $('playerName').value.trim() || 'Player';
  save.playerName = name;
  const savedScore = pendingScore.score;
  save.leaderboard = addLeaderboard(save.leaderboard, { ...pendingScore, name });
  pendingScore = null; persist(); sfx.coin();
  $('saveScoreBtn').disabled = true;
  $('saveScoreBtn').textContent = 'Saved ✓';
  toast('🏆 Score saved! Rank #' + demoRankForScore(savedScore, save.leaderboard) + ' vs demo rivals');
};
['speed', 'walls'].forEach(id => $(id).addEventListener('change', () => {
  if (!running) { resetPreview(); readyOverlay(); }
}));
$('map').addEventListener('change', () => {
  if (mode.type !== 'daily' && !isMapUnlocked($('map').value, save.highestUnlocked)) {
    toast('🔒 ' + MAPS[$('map').value].name + ' unlocks at Level ' +
          MAPS[$('map').value].unlockLevel);
    $('map').value = 'classic';
  }
  if (!running) { resetPreview(); readyOverlay(); }
});
$('skin').addEventListener('change', () => {
  save.equipped.skin = $('skin').value; persist();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running && !paused) togglePause();
});

/* ---- Init ---- */
applySettings();
refreshMapOptions();
refreshSkinOptions();
resetPreview();
readyOverlay();
requestAnimationFrame(frame);
setInterval(() => { if (running && !paused) hud(); }, 250);
if (!save.tutorialSeen) showTutorial();
if ('serviceWorker' in navigator && location.protocol.startsWith('http'))
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
