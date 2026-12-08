import { TRACK_TYPES, SEGMENT_TYPES } from './constants.js';

/**
 * 各賽道的路段累積機率上限：亂數小於某上限就取該路段。第一格固定是平路。
 */
const SEGMENT_THRESHOLDS = {
  standard: [[SEGMENT_TYPES.FLAT, 0.5], [SEGMENT_TYPES.UPHILL, 0.65], [SEGMENT_TYPES.DOWNHILL, 0.8], [SEGMENT_TYPES.SHARP_TURN, 0.9], [SEGMENT_TYPES.SPRINT, 1]],
  mountain: [[SEGMENT_TYPES.FLAT, 0.25], [SEGMENT_TYPES.UPHILL, 0.55], [SEGMENT_TYPES.DOWNHILL, 0.8], [SEGMENT_TYPES.SHARP_TURN, 0.9], [SEGMENT_TYPES.SPRINT, 1]],
  city: [[SEGMENT_TYPES.FLAT, 0.4], [SEGMENT_TYPES.UPHILL, 0.5], [SEGMENT_TYPES.DOWNHILL, 0.6], [SEGMENT_TYPES.SHARP_TURN, 0.85], [SEGMENT_TYPES.SPRINT, 1]],
};

const pickSegment = (thresholds, roll) =>
  (thresholds.find(([, upper]) => roll < upper) ?? thresholds[thresholds.length - 1])[0];

/**
 * 依賽道類型產生路段。random 預設 Math.random；傳入帶種子的亂數就能重現同一條賽道。
 * 不認得的賽道類型改用標準賽道。
 */
export const generateTrack = (trackType, random = Math.random) => {
  const type = Object.prototype.hasOwnProperty.call(SEGMENT_THRESHOLDS, trackType) ? trackType : 'standard';
  const thresholds = SEGMENT_THRESHOLDS[type];
  return Array.from({ length: TRACK_TYPES[type].length }, (_, index) => ({
    type: index === 0 ? SEGMENT_TYPES.FLAT : pickSegment(thresholds, random()),
    index,
  }));
};

/**
 * Get segment-specific effects
 * @param {string} segmentType - Type of segment
 * @returns {Object} - Segment effects on speed and energy
 */
export const getSegmentEffects = (segmentType) => {
  switch (segmentType) {
    case SEGMENT_TYPES.FLAT:
      return {
        speedModifier: 1.0,
        energyModifier: 1.0
      };
      
    case SEGMENT_TYPES.UPHILL:
      return {
        speedModifier: 0.7,
        energyModifier: 1.4
      };
      
    case SEGMENT_TYPES.DOWNHILL:
      return {
        speedModifier: 1.3,
        energyModifier: 0.8
      };
      
    case SEGMENT_TYPES.SHARP_TURN:
      return {
        speedModifier: 0.8,
        energyModifier: 1.2
      };
      
    case SEGMENT_TYPES.SPRINT:
      return {
        speedModifier: 1.2,
        energyModifier: 1.1
      };
      
    default:
      return {
        speedModifier: 1.0,
        energyModifier: 1.0
      };
  }
};