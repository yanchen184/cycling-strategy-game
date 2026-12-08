/**
 * 大廳帳號的一場比賽：賽道、天氣與 AI 行動都由服務端決定，玩家只送行動名稱。
 * 行動效果與 AI 選擇直接用前端同一份 raceRules，本機模式與大廳模式的規則一致。
 */
import { CHARACTER_TYPES, TRACK_TYPES } from '../../src/utils/constants.js';
import { canAfford, chooseAiAction } from '../../src/utils/raceRules.js';
import { ACTION_NAMES, describeEvent, resolveAction, rollCourse } from '../../src/utils/raceEngine.js';

export const RACE_LOG_LIMIT = 40;
export const MIN_OPPONENTS = 1;
export const MAX_OPPONENTS = 3;
export const EMPTY_STATS = Object.freeze({ races: 0, finished: 0, wins: 0, bestTurns: null });
export const HUMAN_ID = 1;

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

/** random 依序用來產生賽道路段與天氣。 */
export function newRace({ id, now, setup, account, random = Math.random }) {
  const { track, weather } = rollCourse(setup.trackType, random);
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
    track,
    weather,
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

function step(race, action) {
  const player = race.players.find((p) => p.id === race.activePlayerId);
  const { state, event } = resolveAction(race, action);
  return { ...state, log: appendLog(race.log, describeEvent(playerLabel(player), event)) };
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
