import { PLAYER_ACTIONS, SEGMENT_TYPES } from './constants.js';
import { getSegmentEffects } from './trackUtils.js';

export const AI_TURN_DELAY_MS = 600;
export const AI_ENERGY_RESERVE = 25;

const SPRINTER_BURST_DISTANCE = 1.2;
const SPRINTER_BURST_ENERGY = 1.2;
const CLIMBER_UPHILL_ENERGY = 0.8;
const TIME_TRIALIST_CONSERVE_DISTANCE = 1.15;

const baseEffects = (action, player, segment, players) => {
  const stats = player.character.baseStats;
  switch (action) {
    case PLAYER_ACTIONS.SPRINT:
      return { moveDistance: 1.5 * (1 + (stats.speed - 3) * 0.1), energyChange: -20 };
    case PLAYER_ACTIONS.CONSERVE:
      return { moveDistance: 0.7, energyChange: -5 * (1 - (stats.endurance - 3) * 0.1) };
    case PLAYER_ACTIONS.DRAFT: {
      const hasRiderAhead = players.some(p =>
        p.id !== player.id && p.position > player.position && p.position - player.position < 1.5
      );
      return hasRiderAhead ? { moveDistance: 1.2, energyChange: -8 } : { moveDistance: 0.9, energyChange: -12 };
    }
    case PLAYER_ACTIONS.ATTACK: {
      let moveDistance = 1.3;
      if (segment.type === SEGMENT_TYPES.UPHILL) {
        moveDistance *= 1 + (stats.climbing - 3) * 0.15;
      } else if (segment.type === SEGMENT_TYPES.DOWNHILL) {
        moveDistance *= 1 + (stats.descending - 3) * 0.15;
      }
      return { moveDistance, energyChange: -15 };
    }
    case PLAYER_ACTIONS.RECOVER:
      return { moveDistance: 0.5, energyChange: 15 * (1 + (stats.recovery - 3) * 0.1) };
    default:
      return { moveDistance: 1.0, energyChange: -10 };
  }
};

const segmentEnergyModifier = (player, segmentEffects) => {
  const modifier = segmentEffects.energyModifier;
  if (player.character.id === 'ALL_ROUNDER' && modifier > 1) {
    return 1 + (modifier - 1) / 2;
  }
  return modifier;
};

/**
 * 計算行動的前進格數與能量變化。
 * 路段與天氣的耐力修正只放大消耗，不放大恢復。
 */
export const calculateActionEffects = (action, player, segment, weather, players) => {
  let { moveDistance, energyChange } = baseEffects(action, player, segment, players);
  const segmentEffects = getSegmentEffects(segment.type);

  moveDistance *= segmentEffects.speedModifier * weather.speedModifier;
  if (energyChange < 0) {
    energyChange *= segmentEnergyModifier(player, segmentEffects) * weather.enduranceModifier;
  }

  const characterId = player.character.id;
  if (characterId === 'SPRINTER' && action === PLAYER_ACTIONS.SPRINT) {
    moveDistance *= SPRINTER_BURST_DISTANCE;
    energyChange *= SPRINTER_BURST_ENERGY;
  } else if (characterId === 'CLIMBER' && segment.type === SEGMENT_TYPES.UPHILL && energyChange < 0) {
    energyChange *= CLIMBER_UPHILL_ENERGY;
  } else if (characterId === 'TIME_TRIALIST' && action === PLAYER_ACTIONS.CONSERVE) {
    moveDistance *= TIME_TRIALIST_CONSERVE_DISTANCE;
  }

  return { moveDistance, energyChange };
};

export const segmentAt = (track, player) => track[Math.floor(player.position)] || track[0];

export const effectsFor = (action, player, track, weather, players) =>
  calculateActionEffects(action, player, segmentAt(track, player), weather, players);

export const canAfford = (action, player, track, weather, players) =>
  player.energy + effectsFor(action, player, track, weather, players).energyChange >= 0;

/**
 * AI 選擇行動後能量仍不低於 AI_ENERGY_RESERVE、且前進最多的行動；
 * 沒有任何行動符合時恢復。
 */
export const chooseAiAction = (player, track, weather, players) => {
  const candidates = Object.values(PLAYER_ACTIONS)
    .map(action => ({ action, ...effectsFor(action, player, track, weather, players) }))
    .filter(({ energyChange }) => player.energy + energyChange >= AI_ENERGY_RESERVE);
  if (candidates.length === 0) return PLAYER_ACTIONS.RECOVER;
  return candidates.reduce((best, next) => (next.moveDistance > best.moveDistance ? next : best)).action;
};
