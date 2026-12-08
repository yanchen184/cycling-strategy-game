/**
 * 一場比賽的推進規則，本機模式（GameBoard）與大廳模式（server/src/race.js）共用。
 * 全部是純函式：同樣的狀態與行動一定得到同樣的結果；亂數只從呼叫端傳入。
 */
import { PLAYER_ACTIONS, WEATHER_CONDITIONS } from './constants.js';
import { generateTrack } from './trackUtils.js';
import { effectsFor } from './raceRules.js';

export const ACTION_NAMES = {
  [PLAYER_ACTIONS.SPRINT]: '短衝',
  [PLAYER_ACTIONS.CONSERVE]: '保存體力',
  [PLAYER_ACTIONS.DRAFT]: '借力',
  [PLAYER_ACTIONS.ATTACK]: '攻擊',
  [PLAYER_ACTIONS.RECOVER]: '恢復',
};

export const MAX_ENERGY = 100;

/** mulberry32：32 位元種子的亂數產生器，回傳 [0, 1) 的數。 */
export function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 依賽道類型產生賽道與天氣；先產生賽道再抽天氣。 */
export function rollCourse(trackType, random = Math.random) {
  const track = generateTrack(trackType, random);
  const weathers = Object.values(WEATHER_CONDITIONS);
  const weather = weathers[Math.floor(random() * weathers.length)];
  return { track, weather };
}

const hasFinished = (player, track) => player.position >= track.length;

/**
 * 名次：過線者在前，依越過終點的距離（finishMargin）排；未過線者依位置排。
 * 再依剩餘能量，最後依座位。
 */
export const rankPlayers = (players) =>
  players
    .map((player, seat) => ({ player, seat }))
    .sort((a, b) =>
      (b.player.finishMargin ?? -Infinity) - (a.player.finishMargin ?? -Infinity)
      || b.player.position - a.player.position
      || b.player.energy - a.player.energy
      || a.seat - b.seat)
    .map(({ player }) => player);

/**
 * 目前輪到的玩家執行一個行動，回傳新的比賽狀態與這次行動的事件。
 * state 需要 players、track、weather、activePlayerId、turn。
 * 有人過線後，這一輪還沒行動的人照常行動，輪完才結束比賽；已過線的人不再行動。
 * 所有人輪過一次後回合加一。
 */
export function resolveAction(state, action) {
  const { players, track, weather } = state;
  const seat = players.findIndex((p) => p.id === state.activePlayerId);
  const player = players[seat];
  const { moveDistance, energyChange } = effectsFor(action, player, track, weather, players);
  const reached = player.position + moveDistance;
  const position = Math.min(reached, track.length);
  const energy = Math.max(0, Math.min(MAX_ENERGY, player.energy + energyChange));
  const crossed = reached >= track.length;
  const moved = { ...player, position, energy, ...(crossed ? { finishMargin: reached - track.length } : {}) };
  const nextPlayers = players.map((p) => (p.id === player.id ? moved : p));
  const event = { playerId: player.id, action, moveDistance, energyChange, finished: crossed };

  const laterSeat = nextPlayers.findIndex((p, i) => i > seat && !hasFinished(p, track));
  if (laterSeat >= 0) {
    return { state: { ...state, players: nextPlayers, activePlayerId: nextPlayers[laterSeat].id }, event };
  }
  if (nextPlayers.some((p) => hasFinished(p, track))) {
    const results = rankPlayers(nextPlayers);
    return { state: { ...state, players: nextPlayers, finished: true, results, winnerId: results[0].id }, event };
  }
  return { state: { ...state, players: nextPlayers, activePlayerId: nextPlayers[0].id, turn: state.turn + 1 }, event };
}

/** 一個事件的比賽紀錄文字。 */
export function describeEvent(label, event) {
  const sign = event.energyChange > 0 ? '+' : '';
  const lines = [`${label} 使用了 ${ACTION_NAMES[event.action]}，移動了 ${event.moveDistance.toFixed(1)} 格，耐力變化 ${sign}${event.energyChange.toFixed(0)}%`];
  if (event.finished) lines.push(`${label} 到達了終點！`);
  return lines;
}
