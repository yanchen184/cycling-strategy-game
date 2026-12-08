import { CHARACTER_TYPES, PLAYER_ACTIONS, SEGMENT_TYPES, WEATHER_CONDITIONS } from '../utils/constants';
import { calculateActionEffects, canAfford } from '../utils/raceRules';
import { MAX_ENERGY, createRng, resolveAction, rollCourse } from '../utils/raceEngine';
import { getSegmentEffects } from '../utils/trackUtils';

const CHARACTERS = Object.keys(CHARACTER_TYPES);
const SEGMENTS = Object.values(SEGMENT_TYPES);
const WEATHERS = Object.values(WEATHER_CONDITIONS);
const ACTIONS = Object.values(PLAYER_ACTIONS);
const TRACKS = ['standard', 'mountain', 'city'];

const rider = (characterId) => ({ id: 1, character: CHARACTER_TYPES[characterId], position: 0, energy: 100 });
const matrix = CHARACTERS.flatMap((c) => SEGMENTS.flatMap((s) => WEATHERS.flatMap((w) => ACTIONS.map((a) => [c, s, w, a]))));

test('[RM-01] 4 車手 × 5 路段 × 4 天氣 × 5 行動：前進為正，只有恢復加能量', () => {
  expect(matrix).toHaveLength(400);
  for (const [c, s, w, a] of matrix) {
    const { moveDistance, energyChange } = calculateActionEffects(a, rider(c), { type: s }, w, []);
    expect(Number.isFinite(moveDistance) && moveDistance > 0).toBe(true);
    expect(Number.isFinite(energyChange)).toBe(true);
    expect(energyChange > 0).toBe(a === PLAYER_ACTIONS.RECOVER);
    expect(energyChange).toBeGreaterThanOrEqual(-MAX_ENERGY);
  }
});

test('[RM-02] 恢復的能量不受路段與天氣影響', () => {
  for (const c of CHARACTERS) {
    const gains = SEGMENTS.flatMap((s) => WEATHERS.map((w) =>
      calculateActionEffects(PLAYER_ACTIONS.RECOVER, rider(c), { type: s }, w, []).energyChange));
    expect(new Set(gains).size).toBe(1);
  }
});

test('[RM-03] 前進距離 = 基本距離 × 路段速度 × 天氣速度（爬坡型上坡除外）', () => {
  for (const [c, s, w, a] of matrix) {
    if (c === 'CLIMBER' && s === SEGMENT_TYPES.UPHILL) continue;
    const here = calculateActionEffects(a, rider(c), { type: s }, w, []).moveDistance;
    const flatSunny = calculateActionEffects(a, rider(c), { type: SEGMENT_TYPES.FLAT }, WEATHER_CONDITIONS.SUNNY, []).moveDistance;
    const burstOnlyOnFlat = c === 'SPRINTER' && a === PLAYER_ACTIONS.SPRINT && s !== SEGMENT_TYPES.FLAT && s !== SEGMENT_TYPES.SPRINT;
    const attackTerrain = a === PLAYER_ACTIONS.ATTACK && (s === SEGMENT_TYPES.UPHILL || s === SEGMENT_TYPES.DOWNHILL);
    if (burstOnlyOnFlat || attackTerrain) continue;
    expect(here).toBeCloseTo(flatSunny * getSegmentEffects(s).speedModifier * w.speedModifier);
  }
});

/** 用固定種子讓每位車手隨機選付得起的行動，跑完一場，回傳每一步的狀態。 */
const playRandomRace = (seed, trackType, size) => {
  const rng = createRng(seed);
  const { track, weather } = rollCourse(trackType, rng);
  let state = {
    track, weather, turn: 1, activePlayerId: 1, finished: false,
    players: Array.from({ length: size }, (_, i) => ({ id: i + 1, character: CHARACTER_TYPES[CHARACTERS[(seed + i) % 4]], position: 0, energy: 100 })),
  };
  const steps = [];
  while (!state.finished && state.turn <= 200) {
    const me = state.players.find((p) => p.id === state.activePlayerId);
    const options = ACTIONS.filter((a) => canAfford(a, me, track, weather, state.players));
    const action = options[Math.floor(rng() * options.length)];
    const next = resolveAction(state, action).state;
    steps.push({ before: state, action, after: next });
    state = next;
  }
  return { steps, final: state };
};

const games = TRACKS.flatMap((t) => [2, 3, 4].flatMap((size) => Array.from({ length: 20 }, (_, g) => [t, size, g * 7 + size])));

test('[RM-04] 隨機自我對戰 180 場：能量 0–100、位置不倒退不超過終點、每場都結束', () => {
  for (const [t, size, seed] of games) {
    const { steps, final } = playRandomRace(seed, t, size);
    expect(final.finished).toBe(true);
    for (const { before, after } of steps) {
      after.players.forEach((p, i) => {
        expect(p.energy).toBeGreaterThanOrEqual(0);
        expect(p.energy).toBeLessThanOrEqual(MAX_ENERGY);
        expect(p.position).toBeGreaterThanOrEqual(before.players[i].position);
        expect(p.position).toBeLessThanOrEqual(after.track.length);
      });
    }
  }
});

test('[RM-05] 過線的人不再行動；輪到的永遠是未過線的人；回合只在輪回首位時加一', () => {
  for (const [t, size, seed] of games) {
    const { steps } = playRandomRace(seed, t, size);
    for (const { before, after } of steps) {
      const actor = before.players.find((p) => p.id === before.activePlayerId);
      expect(actor.position).toBeLessThan(before.track.length);
      if (after.finished) continue;
      const nextActor = after.players.find((p) => p.id === after.activePlayerId);
      expect(nextActor.position).toBeLessThan(after.track.length);
      const wrapped = after.players.indexOf(nextActor) <= before.players.indexOf(actor);
      expect(after.turn).toBe(before.turn + (wrapped ? 1 : 0));
    }
  }
});

test('[RM-06] 比賽在有人過線的那一輪最後一位行動後結束，名次列出所有人且第一名是冠軍', () => {
  for (const [t, size, seed] of games) {
    const { steps, final } = playRandomRace(seed, t, size);
    const firstCross = steps.findIndex(({ after }) => after.players.some((p) => p.position >= after.track.length));
    const roundOfCross = steps[firstCross].before.turn;
    expect(final.results).toHaveLength(size);
    expect(final.winnerId).toBe(final.results[0].id);
    expect(steps[steps.length - 1].before.turn).toBe(roundOfCross);
    const finishers = final.results.filter((p) => p.finishMargin !== undefined);
    expect(finishers.length).toBeGreaterThan(0);
    expect(final.results.slice(0, finishers.length)).toEqual(finishers);
    for (let i = 1; i < finishers.length; i += 1) {
      expect(finishers[i - 1].finishMargin).toBeGreaterThanOrEqual(finishers[i].finishMargin);
    }
  }
});

test('[RM-07] 同一種子重跑得到完全相同的比賽', () => {
  for (const [t, size, seed] of games.slice(0, 30)) {
    const a = playRandomRace(seed, t, size);
    const b = playRandomRace(seed, t, size);
    expect(b.steps.map((s) => s.action)).toEqual(a.steps.map((s) => s.action));
    expect(b.final.results).toEqual(a.final.results);
  }
});
