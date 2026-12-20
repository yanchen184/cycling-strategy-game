import { PLAYER_ACTIONS } from '../utils/constants';

export const ACTION_NAMES = {
  [PLAYER_ACTIONS.SPRINT]: '短衝',
  [PLAYER_ACTIONS.CONSERVE]: '保存體力',
  [PLAYER_ACTIONS.DRAFT]: '借力',
  [PLAYER_ACTIONS.ATTACK]: '攻擊',
  [PLAYER_ACTIONS.RECOVER]: '恢復',
};
export const SEGMENT_NAMES = { FLAT: '平路', UPHILL: '上坡', DOWNHILL: '下坡', SHARP_TURN: '急轉彎', SPRINT: '衝刺點' };
const PLAYER_COLORS = ['#2f7de1', '#e0483a', '#1f9d55', '#e08a00', '#8e44ad'];

export const playerColor = (id) => PLAYER_COLORS[(id - 1) % PLAYER_COLORS.length];
export const playerLabel = (player) => (player.isAI ? `玩家 ${player.id}（AI）` : player.name);
export const energyLevel = (energy) => (energy > 70 ? 'high' : energy > 30 ? 'mid' : 'low');
export const signed = (value, digits = 0) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(digits)}`;

/**
 * @param {{ position: number, finishMargin?: number }} player
 * @param {number} trackLength
 * @returns {string}
 */
export function finishText(player, trackLength) {
  if (player.finishMargin !== undefined) return `過線 +${player.finishMargin.toFixed(1)}`;
  return `${player.position.toFixed(1)} / ${trackLength}`;
}
