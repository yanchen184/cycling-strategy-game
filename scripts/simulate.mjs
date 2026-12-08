/**
 * 無頭自對打：用共用規則引擎跑大量比賽，輸出局長、強弱勝率、座位公平、決策多樣性與車手勝率。
 * 用法：node scripts/simulate.mjs [每組局數，預設 2000] [--json 輸出檔]
 */
import { writeFileSync } from 'node:fs';
import { CHARACTER_TYPES, PLAYER_ACTIONS, TRACK_TYPES } from '../src/utils/constants.js';
import { canAfford, chooseAiAction, effectsFor } from '../src/utils/raceRules.js';
import { createRng, resolveAction, rollCourse } from '../src/utils/raceEngine.js';

const ACTIONS = Object.values(PLAYER_ACTIONS);
const CHARACTERS = Object.keys(CHARACTER_TYPES);
const TRACKS = Object.keys(TRACK_TYPES);
const MAX_TURNS = 200;

/** 弱：隨機選一個付得起的行動。 */
const randomBot = (rng) => (me, race) => {
  const options = ACTIONS.filter((a) => canAfford(a, me, race.track, race.weather, race.players));
  return options[Math.floor(rng() * options.length)];
};

/** 中：遊戲內建 AI。 */
const greedyBot = () => (me, race) => chooseAiAction(me, race.track, race.weather, race.players);

/**
 * 強：動態規劃算「自己最少幾個行動到終點」，同樣行動數時選剩餘能量多者。
 * 規劃時假設路上沒有其他人（借力用沒人可跟的數值），所以只是近似最佳。
 * 同一場比賽、同一車手共用一張表；表以位置 0.05、能量 1 為格。
 */
const plannerTables = new WeakMap();
const solverFor = (race, character) => {
  let byCharacter = plannerTables.get(race.track);
  if (!byCharacter) { byCharacter = new Map(); plannerTables.set(race.track, byCharacter); }
  const cacheKey = `${character.id}:${race.weather.name}`;
  if (byCharacter.has(cacheKey)) return byCharacter.get(cacheKey);
  const length = race.track.length;
  const memo = new Map();
  const probe = { id: 0, character, position: 0, energy: 0 };
  const step = (position, energy, action) => {
    probe.position = position; probe.energy = energy;
    const { moveDistance, energyChange } = effectsFor(action, probe, race.track, race.weather, [probe]);
    if (energy + energyChange < 0) return null;
    return [Math.min(position + moveDistance, length), Math.min(100, energy + energyChange)];
  };
  const solve = (position, energy) => {
    if (position >= length) return [0, energy];
    const k = Math.round(position * 20) * 1000 + Math.round(energy);
    const hit = memo.get(k);
    if (hit) return hit;
    // 先占位，回到同一格的路徑（例如滿能量時恢復）視為走不到終點。
    memo.set(k, [Infinity, 0]);
    let best = [Infinity, -1];
    for (const action of ACTIONS) {
      const next = step(position, energy, action);
      if (!next) continue;
      const [turns, left] = solve(next[0], next[1]);
      if (turns + 1 < best[0] || (turns + 1 === best[0] && left > best[1])) best = [turns + 1, left];
    }
    memo.set(k, best);
    return best;
  };
  // 快取格是近似狀態，所以當前這一步在精確狀態下逐一比較，保證選到的行動付得起。
  const decide = (position, energy) => {
    let best = { turns: Infinity, left: -1, action: PLAYER_ACTIONS.RECOVER };
    for (const action of ACTIONS) {
      const next = step(position, energy, action);
      if (!next) continue;
      const [turns, left] = solve(next[0], next[1]);
      if (turns + 1 < best.turns || (turns + 1 === best.turns && left > best.left)) best = { turns: turns + 1, left, action };
    }
    return best.action;
  };
  byCharacter.set(cacheKey, decide);
  return decide;
};

const plannerBot = () => (me, race) => {
  const action = solverFor(race, me.character)(me.position, me.energy);
  // 有人可跟時借力比規劃假設更好：前進更多且付得起時，用借力取代保存體力。
  if (action === PLAYER_ACTIONS.CONSERVE) {
    const draft = effectsFor(PLAYER_ACTIONS.DRAFT, me, race.track, race.weather, race.players);
    const conserve = effectsFor(PLAYER_ACTIONS.CONSERVE, me, race.track, race.weather, race.players);
    if (draft.moveDistance > conserve.moveDistance && me.energy + draft.energyChange >= 0 && draft.energyChange >= conserve.energyChange - 5) return PLAYER_ACTIONS.DRAFT;
  }
  return action;
};

const BOTS = { random: randomBot, greedy: greedyBot, planner: plannerBot };

/** 強 bot 的單步決策，給端對端測試照畫面上的比賽選行動。 */
export const plannerAction = plannerBot();

/** 跑一場：seats 是 [{bot, character}]，第一位先行動。 */
export function playRace({ seed, trackType, seats }) {
  const rng = createRng(seed);
  const { track, weather } = rollCourse(trackType, rng);
  const brains = seats.map((s) => BOTS[s.bot](rng));
  let race = {
    track, weather, turn: 1, activePlayerId: 1, finished: false,
    players: seats.map((s, i) => ({ id: i + 1, character: CHARACTER_TYPES[s.character], position: 0, energy: 100, isAI: true })),
  };
  const actions = [];
  while (!race.finished && race.turn <= MAX_TURNS) {
    const seat = race.players.findIndex((p) => p.id === race.activePlayerId);
    const me = race.players[seat];
    const action = brains[seat](me, race);
    if (!canAfford(action, me, race.track, race.weather, race.players)) throw new Error(`bot ${seats[seat].bot} 選了付不起的行動`);
    actions.push({ seat, action });
    race = resolveAction(race, action).state;
  }
  return { winnerSeat: race.finished ? race.players.findIndex((p) => p.id === race.winnerId) : -1, turns: race.turn, actions, weather: weather.name };
}

const pct = (n, d) => Math.round((n / d) * 1000) / 10;
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
const entropy = (counts) => {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return Object.values(counts).reduce((h, c) => (c ? h - (c / total) * Math.log2(c / total) : h), 0);
};

/** 從 items 取 n 個的所有排列；每個車手在每個座位出現次數相同。 */
const permutations = (items, n) => (n === 0 ? [[]] : items.flatMap((x, i) => permutations(items.filter((_, j) => j !== i), n - 1).map((rest) => [x, ...rest])));

/** 兩方對打，各坐先手一半，回傳 a 的勝率。 */
function headToHead(a, b, games, seedBase, trackType = null, charA = null, charB = null) {
  let aWins = 0;
  for (let g = 0; g < games; g += 1) {
    const track = trackType ?? TRACKS[g % TRACKS.length];
    const ca = charA ?? CHARACTERS[g % CHARACTERS.length];
    const cb = charB ?? CHARACTERS[Math.floor(g / 4) % CHARACTERS.length];
    const aFirst = g % 2 === 0;
    const seats = aFirst ? [{ bot: a, character: ca }, { bot: b, character: cb }] : [{ bot: b, character: cb }, { bot: a, character: ca }];
    const r = playRace({ seed: seedBase + Math.floor(g / 2), trackType: track, seats });
    if (r.winnerSeat === (aFirst ? 0 : 1)) aWins += 1;
  }
  return pct(aWins, games);
}

/** 強 bot 每場要建規劃表（約 30ms／車手），它參與的組別用較少局數。 */
const PLANNER_GAMES_CAP = 400;

export function runReport(games = 2000) {
  const sized = (bot) => (bot === 'planner' ? Math.min(games, PLANNER_GAMES_CAP) : games);
  const report = { games, plannerGames: Math.min(games, PLANNER_GAMES_CAP), length: {}, seatFairness: {}, skill: {}, diversity: {}, characters: {} };

  for (const trackType of TRACKS) {
    const turns = [];
    for (let g = 0; g < games; g += 1) {
      const seats = [0, 1, 2, 3].map((i) => ({ bot: 'greedy', character: CHARACTERS[(g + i) % 4] }));
      turns.push(playRace({ seed: 10_000 + g, trackType, seats }).turns);
    }
    turns.sort((x, y) => x - y);
    report.length[trackType] = { min: turns[0], p10: quantile(turns, 0.1), median: quantile(turns, 0.5), p90: quantile(turns, 0.9), max: turns[turns.length - 1] };
  }

  for (const bot of ['greedy', 'planner']) {
    for (const n of [2, 4]) {
      const orders = permutations(CHARACTERS, n);
      const wins = Array(n).fill(0);
      const total = sized(bot);
      for (let g = 0; g < total; g += 1) {
        const order = orders[g % orders.length];
        const r = playRace({ seed: 20_000 + Math.floor(g / orders.length), trackType: TRACKS[g % 3], seats: order.map((character) => ({ bot, character })) });
        if (r.winnerSeat >= 0) wins[r.winnerSeat] += 1;
      }
      report.seatFairness[`${bot}-${n}人`] = wins.map((w) => pct(w, total));
    }
  }

  report.skill['planner 對 random'] = headToHead('planner', 'random', sized('planner'), 30_000);
  report.skill['greedy 對 random'] = headToHead('greedy', 'random', games, 40_000);
  report.skill['planner 對 greedy'] = headToHead('planner', 'greedy', sized('planner'), 50_000);

  for (const bot of ['greedy', 'planner']) {
    const counts = Object.fromEntries(ACTIONS.map((a) => [a, 0]));
    for (let g = 0; g < sized(bot); g += 1) {
      const seats = [0, 1, 2].map((i) => ({ bot, character: CHARACTERS[(g + i) % 4] }));
      for (const { action } of playRace({ seed: 60_000 + g, trackType: TRACKS[g % 3], seats }).actions) counts[action] += 1;
    }
    const total = Object.values(counts).reduce((x, y) => x + y, 0);
    report.diversity[bot] = { share: Object.fromEntries(ACTIONS.map((a) => [a, pct(counts[a], total)])), entropyBits: Math.round(entropy(counts) * 100) / 100 };
  }

  for (const bot of ['greedy', 'planner']) {
    const wins = Object.fromEntries(CHARACTERS.map((c) => [c, 0]));
    let total = 0;
    for (let g = 0; g < sized(bot); g += 1) {
      const order = [0, 1, 2, 3].map((i) => CHARACTERS[(g + i) % 4]);
      const r = playRace({ seed: 70_000 + g, trackType: TRACKS[Math.floor(g / 4) % 3], seats: order.map((character) => ({ bot, character })) });
      if (r.winnerSeat >= 0) { wins[order[r.winnerSeat]] += 1; total += 1; }
    }
    report.characters[bot] = Object.fromEntries(CHARACTERS.map((c) => [c, pct(wins[c], total)]));
    if (bot === 'planner') continue;
    for (const trackType of TRACKS) {
      const tw = Object.fromEntries(CHARACTERS.map((c) => [c, 0]));
      for (let g = 0; g < games; g += 1) {
        const order = [0, 1, 2, 3].map((i) => CHARACTERS[(g + i) % 4]);
        const r = playRace({ seed: 80_000 + g, trackType, seats: order.map((character) => ({ bot, character })) });
        if (r.winnerSeat >= 0) tw[order[r.winnerSeat]] += 1;
      }
      report.characters[`${bot}-${trackType}`] = Object.fromEntries(CHARACTERS.map((c) => [c, pct(tw[c], games)]));
    }
  }
  return report;
}

if (process.argv[1] && process.argv[1].endsWith('simulate.mjs')) {
  const games = Number(process.argv[2]) || 2000;
  const started = Date.now();
  const report = runReport(games);
  report.elapsedMs = Date.now() - started;
  const out = process.argv.indexOf('--json');
  if (out > 0) writeFileSync(process.argv[out + 1], `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}
