/**
 * 大廳帳號的一場比賽：賽道、天氣與 AI 行動都由服務端決定，玩家只送行動名稱。
 * 行動效果與 AI 選擇直接用前端同一份 raceRules，本機模式與大廳模式的規則一致。
 */
import { CHARACTER_TYPES, PLAYER_ACTIONS, TRACK_TYPES, WEATHER_CONDITIONS } from '../../src/utils/constants.js';
import { generateTrack } from '../../src/utils/trackUtils.js';
import { canAfford, chooseAiAction, effectsFor } from '../../src/utils/raceRules.js';

export const RACE_LOG_LIMIT = 40;
export const MIN_OPPONENTS = 1;
export const MAX_OPPONENTS = 3;
export const EMPTY_STATS = Object.freeze({ races: 0, finished: 0, wins: 0, bestTurns: null });
export const HUMAN_ID = 1;

const ACTION_NAMES = {
  [PLAYER_ACTIONS.SPRINT]: '短衝',
  [PLAYER_ACTIONS.CONSERVE]: '保存體力',
  [PLAYER_ACTIONS.DRAFT]: '借力',
  [PLAYER_ACTIONS.ATTACK]: '攻擊',
  [PLAYER_ACTIONS.RECOVER]: '恢復',
};

export class RaceError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'RaceError';
    this.status = status;
  }
}

const has = (object, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(object, key);

/** 檢查開賽設定，只回傳白名單內的欄位；其他欄位（例如名稱）一律忽略。 */
export function parseRaceSetup(body) {
  const { trackType, character, opponents } = body ?? {};
  if (!has(TRACK_TYPES, trackType)) throw new RaceError(400, '賽道類型不存在');
  if (!has(CHARACTER_TYPES, character)) throw new RaceError(400, '車手類型不存在');
  if (!Array.isArray(opponents) || opponents.length < MIN_OPPONENTS || opponents.length > MAX_OPPONENTS) {
    throw new RaceError(400, `AI 對手要 ${MIN_OPPONENTS} 到 ${MAX_OPPONENTS} 位`);
  }
  if (!opponents.every((id) => has(CHARACTER_TYPES, id))) throw new RaceError(400, '車手類型不存在');
  return { trackType, character, opponents: [...opponents] };
}

export const playerLabel = (player) => (player.isAI ? `玩家 ${player.id}（AI）` : player.name);

/** random 只用來選天氣；賽道由 generateTrack 產生。 */
export function newRace({ id, now, setup, account, random = Math.random }) {
  const weathers = Object.values(WEATHER_CONDITIONS);
  const rider = (playerId, characterId, isAI, name) => ({
    id: playerId,
    name,
    character: CHARACTER_TYPES[characterId],
    position: 0,
    energy: 100,
    isAI,
  });
  return {
    id,
    startedAt: now,
    trackType: setup.trackType,
    track: generateTrack(setup.trackType),
    weather: weathers[Math.floor(random() * weathers.length)],
    players: [
      rider(HUMAN_ID, setup.character, false, account.name),
      ...setup.opponents.map((characterId, index) => rider(HUMAN_ID + index + 1, characterId, true, `玩家 ${HUMAN_ID + index + 1}`)),
    ],
    activePlayerId: HUMAN_ID,
    turn: 1,
    log: ['準備開始比賽'],
    finished: false,
    results: null,
    winnerId: null,
  };
}

const appendLog = (log, entries) => [...log, ...entries].slice(-RACE_LOG_LIMIT);

/** 與本機版 GameBoard 相同：有人抵達終點就結束，名次依位置排序。 */
function step(race, action) {
  const player = race.players.find((p) => p.id === race.activePlayerId);
  const { track, weather, players } = race;
  const { moveDistance, energyChange } = effectsFor(action, player, track, weather, players);
  const position = Math.min(player.position + moveDistance, track.length);
  const energy = Math.max(0, Math.min(100, player.energy + energyChange));
  const nextPlayers = players.map((p) => (p.id === player.id ? { ...p, position, energy } : p));
  const label = playerLabel(player);
  const entries = [`${label} 使用了 ${ACTION_NAMES[action]}，移動了 ${moveDistance.toFixed(1)} 格，耐力變化 ${energyChange > 0 ? '+' : ''}${energyChange.toFixed(0)}%`];

  if (position >= track.length) {
    entries.push(`${label} 到達了終點！`);
    const results = [...nextPlayers].sort((a, b) => b.position - a.position);
    return { ...race, players: nextPlayers, log: appendLog(race.log, entries), finished: true, results, winnerId: results[0].id };
  }

  const currentIndex = nextPlayers.findIndex((p) => p.id === player.id);
  let nextIndex = (currentIndex + 1) % nextPlayers.length;
  while (nextPlayers[nextIndex].position >= track.length && nextIndex !== currentIndex) {
    nextIndex = (nextIndex + 1) % nextPlayers.length;
  }
  return {
    ...race,
    players: nextPlayers,
    log: appendLog(race.log, entries),
    activePlayerId: nextPlayers[nextIndex].id,
    turn: nextIndex === 0 ? race.turn + 1 : race.turn,
  };
}

const activePlayer = (race) => race.players.find((p) => p.id === race.activePlayerId);

function runAiTurns(race) {
  let next = race;
  while (!next.finished && activePlayer(next).isAI) {
    const ai = activePlayer(next);
    next = step(next, chooseAiAction(ai, next.track, next.weather, next.players));
  }
  return next;
}

/** 比賽結束時記入完賽、勝場與最快獲勝回合。 */
export function recordFinish(stats, race) {
  if (!race.finished) return stats;
  const won = race.winnerId === HUMAN_ID;
  return {
    ...stats,
    finished: stats.finished + 1,
    wins: stats.wins + (won ? 1 : 0),
    bestTurns: won && (stats.bestTurns === null || race.turn < stats.bestTurns) ? race.turn : stats.bestTurns,
  };
}

/** 玩家行動後由服務端接著跑完 AI，直到輪回玩家或比賽結束。 */
export function applyAction(race, stats, action) {
  if (!has(ACTION_NAMES, action)) throw new RaceError(400, '不支援的動作');
  if (race.finished) throw new RaceError(400, '比賽已經結束');
  const player = activePlayer(race);
  if (player.isAI) throw new RaceError(409, '還沒輪到你');
  if (!canAfford(action, player, race.track, race.weather, race.players)) throw new RaceError(400, '耐力不足，不能執行這個動作');
  const next = runAiTurns(step(race, action));
  return { race: next, stats: recordFinish(stats, next) };
}
