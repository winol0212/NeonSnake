'use strict';
/* Neon Snake logic tests — run: node --test tests/logic.test.js  (from the game folder) */
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../game.js');

function baseState(over) {
  return Object.assign({
    snake: [{x:10,y:10},{x:9,y:10},{x:8,y:10}], dir: {x:1,y:0},
    food: {x:15,y:15}, bonus: null, bonusUntil: 0, powerup: null, power: {},
    score: 0, eaten: 0, coinsEarned: 0, tick: 0,
    walls: false, map: 'classic', now: 1000, rng: () => 0.5
  }, over || {});
}
function freshSave() {
  return {
    best: 0, coins: 0, totalCoinsEarned: 0, highestUnlocked: 1, completed: [],
    owned: G.SHOP.filter(i => i.cost === 0).map(i => i.id),
    equipped: { skin: 'cyan', trail: 'none', theme: 'midnight' },
    stats: { games:0, foods:0, powerups:0, shieldSaves:0, bestLength:3,
             bestLevel:1, longestTime:0, totalTime:0, dailies:0,
             bestStreak:0, purchases:0 },
    achievements: {}, daily: { lastCompleted: '', streak: 0 }
  };
}

/* ---- Levels ---- */
test('20 levels with rising targets and rewards', () => {
  assert.equal(G.LEVELS.length, 20);
  for (let i = 1; i < 20; i++) {
    assert.ok(G.LEVELS[i].food > G.LEVELS[i-1].food);
    assert.ok(G.LEVELS[i].score > G.LEVELS[i-1].score);
    assert.ok(G.LEVELS[i].coins > G.LEVELS[i-1].coins);
  }
  assert.equal(G.levelDef(1).map, 'classic');
  assert.equal(G.levelDef(5).map, 'maze');
  assert.equal(G.levelDef(10).map, 'arena');
});

test('level unlock: locked levels stay locked, completing unlocks next', () => {
  let progress = { completed: [], highestUnlocked: 1 };
  assert.equal(G.isLevelUnlocked(1, progress.highestUnlocked), true);
  assert.equal(G.isLevelUnlocked(2, progress.highestUnlocked), false);
  progress = G.completeLevel(progress, 1);
  assert.equal(progress.highestUnlocked, 2);
  assert.deepEqual(progress.completed, [1]);
  assert.equal(G.isLevelUnlocked(2, progress.highestUnlocked), true);
  assert.equal(G.isLevelUnlocked(3, progress.highestUnlocked), false);
  // Replaying an old level never re-locks or duplicates
  progress = G.completeLevel(progress, 1);
  assert.equal(progress.highestUnlocked, 2);
  assert.deepEqual(progress.completed, [1]);
  // Final level caps at 20
  progress = G.completeLevel({ completed: [], highestUnlocked: 20 }, 20);
  assert.equal(progress.highestUnlocked, 20);
});

test('mission completes on food target OR score target', () => {
  const def = G.levelDef(1);
  assert.equal(G.missionComplete(def, def.food, 0), true);
  assert.equal(G.missionComplete(def, 0, def.score), true);
  assert.equal(G.missionComplete(def, def.food - 1, def.score - 1), false);
});

test('maps unlock at levels 5 (maze) and 10 (arena)', () => {
  assert.equal(G.isMapUnlocked('classic', 1), true);
  assert.equal(G.isMapUnlocked('maze', 4), false);
  assert.equal(G.isMapUnlocked('maze', 5), true);
  assert.equal(G.isMapUnlocked('arena', 9), false);
  assert.equal(G.isMapUnlocked('arena', 10), true);
});

/* ---- Coins & shop ---- */
test('coins: earn, buy, equip, insufficient funds', () => {
  const save = freshSave();
  G.earnCoins(save, 60);
  assert.equal(save.coins, 60);
  assert.equal(save.totalCoinsEarned, 60);
  // Too expensive
  assert.deepEqual(G.buyItem(save, 'skin:galaxy'),
    { ok: false, reason: 'not-enough-coins' });
  assert.equal(save.coins, 60);
  // Buy violet skin (50) -> deducted, owned, auto-equipped
  assert.equal(G.buyItem(save, 'skin:violet').ok, true);
  assert.equal(save.coins, 10);
  assert.ok(save.owned.includes('skin:violet'));
  assert.equal(save.equipped.skin, 'violet');
  // Buying again is free and re-equips
  save.equipped.skin = 'cyan';
  assert.equal(G.buyItem(save, 'skin:violet').reason, 'already-owned');
  assert.equal(save.coins, 10);
  assert.equal(save.equipped.skin, 'violet');
  // Cannot equip what you do not own; unknown item rejected
  assert.equal(G.equipItem(save, 'trail:stars'), false);
  assert.equal(G.buyItem(save, 'nope').ok, false);
  // Original five skins are free/owned
  for (const s of ['cyan','lime','pink','gold','rainbow'])
    assert.ok(save.owned.includes('skin:' + s));
});

test('food and bonus award coins and score (double points doubles score)', () => {
  let s = baseState({ food: {x:11,y:10} });
  assert.equal(G.stepState(s), 'food');
  assert.equal(s.score, 10); assert.equal(s.coinsEarned, 1); assert.equal(s.eaten, 1);

  s = baseState({ food: {x:0,y:0}, bonus: {x:11,y:10} });
  assert.equal(G.stepState(s), 'bonus');
  assert.equal(s.score, 50); assert.equal(s.coinsEarned, 5);

  s = baseState({ food: {x:11,y:10} });
  G.applyPowerup(s, 'double', s.now);
  assert.equal(G.stepState(s), 'food');
  assert.equal(s.score, 20);
});

/* ---- Daily challenge determinism & streak ---- */
test('daily challenge is deterministic for a date and varies by date', () => {
  const a = G.dailyChallenge('2026-12-22');
  const b = G.dailyChallenge('2026-12-22');
  assert.deepEqual(a, b);                       // same day -> identical
  const c = G.dailyChallenge('2026-12-23');
  assert.notDeepEqual(
    { map:a.map, food:a.food, speed:a.speed, walls:a.walls },
    { map:c.map, food:c.food, speed:c.speed, walls:c.walls });
  for (const key of ['2026-01-01','2026-06-15','2027-12-31']) {
    const d = G.dailyChallenge(key);
    assert.ok(['classic','maze','arena'].includes(d.map));
    assert.ok(d.food >= 8 && d.food <= 15);
    assert.equal(d.score, d.food * 12);
    assert.equal(d.coins, 50);
  }
  // Seed helpers are stable too
  assert.equal(G.hashSeed('neon'), G.hashSeed('neon'));
  const r1 = G.seededRng(42), r2 = G.seededRng(42);
  assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
});

test('daily streak: consecutive days grow, gaps reset, same day is stable', () => {
  assert.equal(G.nextStreak({ lastCompleted:'', streak:0 }, '2026-12-22'), 1);
  assert.equal(G.nextStreak({ lastCompleted:'2026-12-21', streak:3 }, '2026-12-22'), 4);
  assert.equal(G.nextStreak({ lastCompleted:'2026-12-22', streak:4 }, '2026-12-22'), 4);
  assert.equal(G.nextStreak({ lastCompleted:'2026-12-19', streak:9 }, '2026-12-22'), 1);
  // Month boundary
  assert.equal(G.nextStreak({ lastCompleted:'2026-12-31', streak:2 }, '2027-01-01'), 3);
  assert.equal(G.currentStreak({ lastCompleted:'2026-12-20', streak:5 }, '2026-12-22'), 0);
  assert.equal(G.currentStreak({ lastCompleted:'2026-12-21', streak:5 }, '2026-12-22'), 5);
});

/* ---- Power-ups ---- */
test('power-up pickup applies a timed effect with HUD remaining time', () => {
  const s = baseState({ powerup: { x:11, y:10, type:'slow', expiresAt: 99999 } });
  assert.equal(G.stepState(s), 'powerup');
  assert.equal(s.powerup, null);
  assert.equal(G.powerActive(s, 'slow', s.now), true);
  const hud = G.activePowerups(s, s.now + 3000);
  assert.equal(hud.length, 1);
  assert.equal(hud[0].id, 'slow');
  assert.equal(hud[0].remainingMs, G.POWERUPS.slow.duration - 3000);
  // Expired after its duration
  assert.equal(G.powerActive(s, 'slow', s.now + G.POWERUPS.slow.duration + 1), false);
  assert.equal(G.activePowerups(s, s.now + G.POWERUPS.slow.duration + 1).length, 0);
  for (const id of ['shield','slow','double','magnet','ghost'])
    assert.ok(G.POWERUPS[id].duration > 0 && G.POWERUPS[id].icon);
});

test('shield survives one crash, then the next crash is fatal', () => {
  const s = baseState({
    snake: [{x:19,y:10},{x:18,y:10},{x:17,y:10}], dir: {x:1,y:0}, walls: true
  });
  G.applyPowerup(s, 'shield', s.now);
  assert.equal(G.stepState(s), 'shield');       // wall crash survived
  assert.equal(s.shieldSaves, 1);
  assert.equal(G.powerActive(s, 'shield', s.now), false); // consumed
  assert.equal(s.snake[0].x, 19);               // did not move into the wall
  // Snake was turned to a safe direction: next step must not die
  assert.notEqual(G.stepState(s), 'dead');
  // Without a shield the same crash kills
  const s2 = baseState({
    snake: [{x:19,y:10},{x:18,y:10},{x:17,y:10}], dir: {x:1,y:0}, walls: true
  });
  assert.equal(G.stepState(s2), 'dead');
});

test('ghost passes through walls and obstacles; without it they kill', () => {
  const s = baseState({
    snake: [{x:19,y:10},{x:18,y:10},{x:17,y:10}], dir: {x:1,y:0}, walls: true
  });
  G.applyPowerup(s, 'ghost', s.now);
  assert.equal(G.stepState(s), 'move');
  assert.equal(s.snake[0].x, 0);                // wrapped through the wall
  // Maze obstacle: head runs into the maze column at x=4
  const m = baseState({
    snake: [{x:3,y:4},{x:2,y:4},{x:1,y:4}], dir: {x:1,y:0}, map: 'maze'
  });
  assert.equal(G.stepState(m), 'dead');
  const m2 = baseState({
    snake: [{x:3,y:4},{x:2,y:4},{x:1,y:4}], dir: {x:1,y:0}, map: 'maze'
  });
  G.applyPowerup(m2, 'ghost', m2.now);
  assert.equal(G.stepState(m2), 'move');
});

test('magnet pulls food closer and auto-collects adjacent food', () => {
  const s = baseState({ food: {x:14,y:10} });  // 4 cells ahead of head
  assert.equal(G.magnetStep(s), null);          // inactive without power-up
  G.applyPowerup(s, 'magnet', s.now);
  assert.equal(G.magnetStep(s), 'pulled');
  assert.equal(s.food.x, 13);
  s.food = { x:11, y:10 };                      // adjacent
  const before = s.snake.length;
  assert.equal(G.magnetStep(s), 'food');
  assert.equal(s.eaten, 1);
  assert.equal(s.score, 10);
  assert.equal(s.coinsEarned, 1);
  assert.equal(s.snake.length, before + 1);     // grew
  // Out of range: untouched
  const far = baseState({ food: {x:10,y:2} });
  G.applyPowerup(far, 'magnet', far.now);
  assert.equal(G.magnetStep(far), null);
  assert.deepEqual(far.food, {x:10,y:2});
});

/* ---- Boards ---- */
test('obstacles per map; arena blocks move deterministically', () => {
  assert.deepEqual(G.obstaclesFor('classic', 0, false), []);
  assert.deepEqual(G.obstaclesFor('classic', 0, true), G.OBSTACLES);
  assert.ok(G.obstaclesFor('maze', 0, false).length > G.OBSTACLES.length);
  const a0 = G.obstaclesFor('arena', 0, false);
  const a5 = G.obstaclesFor('arena', 5, false);
  assert.equal(a0.length, 6);
  assert.notDeepEqual(a0, a5);                  // they move
  assert.deepEqual(G.arenaObstacles(5), a5);    // deterministic per tick
  for (const o of a0.concat(a5)) {
    assert.ok(o.x >= 0 && o.x < G.GRID && o.y >= 0 && o.y < G.GRID);
  }
  // Maze keeps the spawn row clear
  assert.ok(!G.MAZE_OBSTACLES.some(o => o.y === 10));
});

/* ---- Leaderboard & achievements ---- */
test('leaderboard keeps top 10 sorted; qualification works', () => {
  let list = [];
  for (let i = 1; i <= 12; i++)
    list = G.addLeaderboard(list, { name: 'P' + i, score: i * 10, level: 1 });
  assert.equal(list.length, 10);
  assert.equal(list[0].score, 120);
  assert.equal(list[9].score, 30);
  assert.equal(G.qualifiesForLeaderboard(list, 31), true);
  assert.equal(G.qualifiesForLeaderboard(list, 30), false);
  assert.equal(G.qualifiesForLeaderboard([], 10), true);
  assert.equal(G.qualifiesForLeaderboard([], 0), false);
  const named = G.addLeaderboard([], { name: 'x'.repeat(40), score: 5 });
  assert.equal(named[0].name.length, 16);
});

test('achievements unlock once based on stats', () => {
  const save = freshSave();
  assert.deepEqual(G.checkAchievements(save, '2026-12-22'), []);
  save.stats.foods = 1; save.best = 120; save.highestUnlocked = 5;
  const fresh = G.checkAchievements(save, '2026-12-22').map(a => a.id);
  assert.ok(fresh.includes('first-bite'));
  assert.ok(fresh.includes('score-100'));
  assert.ok(fresh.includes('level-5'));
  assert.equal(save.achievements['first-bite'], '2026-12-22');
  assert.deepEqual(G.checkAchievements(save, '2026-12-23'), []); // no repeats
});

/* ---- Preserved original behaviour ---- */
test('classic wrap-around and self-collision still work', () => {
  const s = baseState({
    snake: [{x:19,y:10},{x:18,y:10},{x:17,y:10}], dir: {x:1,y:0}, walls: false
  });
  assert.equal(G.stepState(s), 'move');
  assert.equal(s.snake[0].x, 0);
  const loop = baseState({
    snake: [{x:10,y:10},{x:10,y:11},{x:9,y:11},{x:9,y:10},{x:9,y:9}],
    dir: {x:0,y:1}
  });
  assert.equal(G.stepState(loop), 'dead');      // into own body
});

/* ---- Demo / sample data (labelled, never the player's progress) ---- */
test('demo leaderboard: 12 labelled sample players, varied levels/maps', () => {
  assert.equal(G.DEMO_LEADERBOARD.length, 12);
  assert.ok(G.DEMO_LEADERBOARD.every(e => e.demo === true && /\(Demo\)$/.test(e.name)));
  assert.ok(new Set(G.DEMO_LEADERBOARD.map(e => e.level)).size >= 10);
  const modes = G.DEMO_LEADERBOARD.map(e => e.mode).join(' ');
  for (const m of ['Classic', 'Maze', 'Arena', 'Daily', 'Level']) assert.ok(modes.includes(m), m);
  const scores = G.DEMO_LEADERBOARD.map(e => e.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.ok(scores[scores.length - 1] <= 100); // lowest rival is beatable early
});

test('merged leaderboard: player scores merge in and can beat demo rivals', () => {
  const mine = [{ name: 'Winol', score: 500, level: 8, mode: 'Classic', date: '2026-12-24' }];
  const board = G.mergedLeaderboard(mine, true, 15);
  assert.equal(board.length, 13);
  assert.equal(board.filter(e => e.demo).length, 12);
  const me = board.find(e => e.name === 'Winol');
  assert.equal(me.demo, false);
  assert.ok(board.indexOf(me) < board.findIndex(e => e.score === 430)); // overtakes Luna (Demo)
  assert.equal(G.mergedLeaderboard(mine, false).length, 1); // demo hidden
  assert.equal(G.mergedLeaderboard([], true)[0].name, 'Nova (Demo)');
  // A big player score takes rank 1; saved list is not mutated
  assert.equal(G.demoRankForScore(2000, mine), 1);
  assert.equal(G.demoRankForScore(95, []), 12);
  assert.deepEqual(mine, [{ name: 'Winol', score: 500, level: 8, mode: 'Classic', date: '2026-12-24' }]);
});

test('migration preserves player progress and is idempotent', () => {
  const old = freshSave(); // pre-demo save shape
  old.coins = 321; old.totalCoinsEarned = 900; old.best = 640;
  old.highestUnlocked = 11; old.completed = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  old.owned.push('skin:galaxy'); old.equipped.skin = 'galaxy';
  old.achievements = { 'first-bite': '2026-12-22' };
  old.stats.games = 40; old.daily = { lastCompleted: '2026-12-23', streak: 4 };
  old.leaderboard = [
    { name: 'Winol', score: 640, level: 10, mode: 'Arena', date: '2026-12-23' },
    { name: 'Nova (Demo)', score: 1240, level: 18, mode: 'Arena', date: '', demo: true }
  ];
  assert.equal(G.migrateSave(old), true);
  assert.equal(old.demoDataVersion, G.DEMO_DATA_VERSION);
  assert.equal(old.settings.showDemoData, true);
  // Nothing of the player's was wiped or faked
  assert.equal(old.coins, 321); assert.equal(old.best, 640);
  assert.equal(old.highestUnlocked, 11); assert.equal(old.completed.length, 10);
  assert.ok(old.owned.includes('skin:galaxy')); assert.equal(old.equipped.skin, 'galaxy');
  assert.deepEqual(old.achievements, { 'first-bite': '2026-12-22' });
  assert.equal(old.stats.games, 40); assert.equal(old.daily.streak, 4);
  assert.deepEqual(old.leaderboard.map(e => e.name), ['Winol']); // demo stripped from own list
  assert.equal(G.migrateSave(old), false); // idempotent
  // A player who hid demo data keeps that choice
  old.settings.showDemoData = false;
  assert.equal(G.migrateSave(old), false);
  assert.equal(old.settings.showDemoData, false);
});

test('demo rivals per map and per level are labelled and beatable', () => {
  for (const map of ['classic', 'maze', 'arena']) {
    assert.equal(G.DEMO_RIVALS_BY_MAP[map].length, 3);
    assert.ok(G.DEMO_RIVALS_BY_MAP[map].every(r => r.demo && /\(Demo\)$/.test(r.name) && r.map === map));
  }
  assert.equal(G.DEMO_LEVEL_RIVALS.length, 20);
  for (let n = 1; n <= 20; n++) {
    const r = G.rivalForLevel(n);
    assert.equal(r.level, n); assert.ok(/\(Demo\)$/.test(r.name));
    assert.ok(Math.abs(r.score - G.levelDef(n).score) <= 20, 'level ' + n);
  }
});

test('daily history examples are the real past seeded missions', () => {
  const hist = G.dailyHistoryExamples('2026-12-24', 7);
  assert.equal(hist.length, 7);
  assert.equal(hist[0].date, '2026-12-23');
  assert.equal(hist[6].date, '2026-12-17');
  assert.deepEqual(hist[0], G.dailyChallenge('2026-12-23'));
  assert.equal(G.DEMO_DAILY_EXAMPLES.length, 5);
  assert.ok(G.DEMO_DAILY_EXAMPLES.every(e => e.demo && /\(Demo\)$/.test(e.name)));
});

test('sample activity, badge showcase, stats and shop catalogue are labelled/full', () => {
  assert.equal(G.DEMO_ACTIVITY.length, 8);
  assert.ok(G.DEMO_ACTIVITY.every(a => /\(Demo\)/.test(a.text) && /sample/.test(a.text)));
  assert.equal(G.DEMO_BADGE_SHOWCASE.length, 4);
  assert.ok(G.DEMO_BADGE_SHOWCASE.every(e => e.demo && e.badges <= G.ACHIEVEMENTS.length));
  assert.equal(G.DEMO_STATS_EXAMPLE.demo, true);
  assert.match(G.DEMO_STATS_EXAMPLE.label, /not yours/);
  assert.equal(G.SHOP.length, 19); // full catalogue: 9 skins + 5 trails + 5 themes
  assert.equal(G.SHOP.filter(i => i.type === 'skin').length, 9);
  assert.equal(G.SHOP.filter(i => i.type === 'trail').length, 5);
  assert.equal(G.SHOP.filter(i => i.type === 'theme').length, 5);
});
