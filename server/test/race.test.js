import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EMPTY_STATS, HUMAN_ID, RACE_LOG_LIMIT, RaceError, applyAction, newRace, parseRaceSetup, recordFinish } from '../src/race.js';
import { canAfford } from '../../src/utils/raceRules.js';

const SETUP = { trackType: 'standard', character: 'SPRINTER', opponents: ['CLIMBER', 'ALL_ROUNDER'] };
const ACCOUNT = { id: 'user-a', name: '阿明' };

const race = (overrides = {}) => newRace({ id: 'race-1', now: 1, setup: SETUP, account: ACCOUNT, random: () => 0, ...overrides });

/** 能衝就衝，否則恢復；恢復永遠付得起，所以一定跑得完。 */
export function nextAction(r) {
  const me = r.players.find((p) => p.id === HUMAN_ID);
  return canAfford('SPRINT', me, r.track, r.weather, r.players) ? 'SPRINT' : 'RECOVER';
}

function expectError(fn, status, message) {
  assert.throws(fn, (error) => error instanceof RaceError && error.status === status && error.message === message);
}

describe('開賽設定', () => {
  it('只接受白名單欄位，名稱等其他欄位忽略', () => {
    assert.deepEqual(parseRaceSetup({ ...SETUP, name: '冒名', track: [] }), SETUP);
  });

  it('不存在的賽道、車手與不合範圍的對手數回 400', () => {
    expectError(() => parseRaceSetup({ ...SETUP, trackType: 'moon' }), 400, '賽道類型不存在');
    expectError(() => parseRaceSetup({ ...SETUP, trackType: '__proto__' }), 400, '賽道類型不存在');
    expectError(() => parseRaceSetup({ ...SETUP, character: 'ROCKET' }), 400, '車手類型不存在');
    expectError(() => parseRaceSetup({ ...SETUP, opponents: [] }), 400, 'AI 對手要 1 到 3 位');
    expectError(() => parseRaceSetup({ ...SETUP, opponents: ['CLIMBER', 'CLIMBER', 'CLIMBER', 'CLIMBER'] }), 400, 'AI 對手要 1 到 3 位');
    expectError(() => parseRaceSetup({ ...SETUP, opponents: ['NOPE'] }), 400, '車手類型不存在');
    expectError(() => parseRaceSetup(undefined), 400, '賽道類型不存在');
  });
});

describe('新比賽', () => {
  it('玩家用帳號名稱、AI 依序編號，賽道與天氣由服務端產生', () => {
    const r = race();
    assert.equal(r.track.length, 20);
    assert.equal(r.weather.name, '晴朗');
    assert.deepEqual(r.players.map((p) => [p.id, p.name, p.isAI, p.character.id, p.position, p.energy]), [
      [1, '阿明', false, 'SPRINTER', 0, 100],
      [2, '玩家 2', true, 'CLIMBER', 0, 100],
      [3, '玩家 3', true, 'ALL_ROUNDER', 0, 100],
    ]);
    assert.deepEqual([r.activePlayerId, r.turn, r.finished, r.log], [1, 1, false, ['準備開始比賽']]);
  });
});

describe('行動', () => {
  it('玩家行動後服務端跑完 AI，輪回玩家並進入下一回合', () => {
    const next = applyAction(race(), EMPTY_STATS, 'SPRINT');
    assert.equal(next.race.activePlayerId, HUMAN_ID);
    assert.equal(next.race.turn, 2);
    assert.equal(next.race.log.length, 4);
    assert.match(next.race.log[1], /^阿明 使用了 短衝/);
    assert.match(next.race.log[2], /^玩家 2（AI） 使用了/);
    assert.ok(next.race.players.every((p) => p.position > 0));
    assert.deepEqual(next.stats, EMPTY_STATS);
  });

  it('不支援的動作、耐力不足、比賽結束、非玩家回合都被拒', () => {
    expectError(() => applyAction(race(), EMPTY_STATS, 'TELEPORT'), 400, '不支援的動作');
    expectError(() => applyAction(race(), EMPTY_STATS, 'toString'), 400, '不支援的動作');
    const tired = race();
    tired.players[0].energy = 0;
    expectError(() => applyAction(tired, EMPTY_STATS, 'SPRINT'), 400, '耐力不足，不能執行這個動作');
    expectError(() => applyAction({ ...race(), finished: true }, EMPTY_STATS, 'SPRINT'), 400, '比賽已經結束');
    expectError(() => applyAction({ ...race(), activePlayerId: 2 }, EMPTY_STATS, 'SPRINT'), 409, '還沒輪到你');
  });

  it('一路打到終點，跑完該輪才結束，名次依過線距離與位置排序，戰績記入完賽', () => {
    let r = race();
    let stats = { ...EMPTY_STATS };
    for (let i = 0; i < 200 && !r.finished; i += 1) ({ race: r, stats } = applyAction(r, stats, nextAction(r)));
    assert.equal(r.finished, true);
    assert.ok(r.log.length <= RACE_LOG_LIMIT);
    assert.ok(r.log.some((line) => /到達了終點！$/.test(line)));
    assert.equal(r.results[0].position, r.track.length);
    assert.ok(r.results[0].finishMargin >= 0);
    assert.equal(r.winnerId, r.results[0].id);
    assert.ok(r.results.every((p, i, all) => i === 0 || all[i - 1].position >= p.position));
    assert.equal(stats.finished, 1);
    assert.equal(stats.wins, r.winnerId === HUMAN_ID ? 1 : 0);
  });
});

describe('戰績', () => {
  it('勝場與最快獲勝回合只在玩家第一個到終點時更新', () => {
    const won = { finished: true, winnerId: HUMAN_ID, turn: 12 };
    const lost = { finished: true, winnerId: 2, turn: 9 };
    let stats = recordFinish(EMPTY_STATS, won);
    assert.deepEqual(stats, { races: 0, finished: 1, wins: 1, bestTurns: 12 });
    stats = recordFinish(stats, lost);
    assert.deepEqual(stats, { races: 0, finished: 2, wins: 1, bestTurns: 12 });
    stats = recordFinish(stats, { ...won, turn: 10 });
    assert.equal(stats.bestTurns, 10);
    assert.equal(recordFinish(stats, { ...won, turn: 15 }).bestTurns, 10);
    assert.equal(recordFinish(stats, { finished: false }), stats);
  });
});