import { CHARACTER_TYPES, PLAYER_ACTIONS, SEGMENT_TYPES, WEATHER_CONDITIONS } from '../utils/constants';
import { calculateActionEffects } from '../utils/raceRules';

const rider = (type) => ({ id: 1, character: CHARACTER_TYPES[type], position: 0, energy: 100 });
const segment = (type) => ({ type });
const effects = (type, action, segmentType, weather = WEATHER_CONDITIONS.SUNNY) =>
  calculateActionEffects(action, rider(type), segment(segmentType), weather, []);

test('[AB-01] 短衝型爆發力：短衝前進更多，也消耗更多耐力', () => {
  const sprinter = effects('SPRINTER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.FLAT);
  expect(sprinter.moveDistance).toBeCloseTo(1.5 * 1.2 * 1.2);
  expect(sprinter.energyChange).toBeCloseTo(-20 * 1.2);
});

test('[AB-01] 短衝型的其他行動沒有爆發力加成', () => {
  const attack = effects('SPRINTER', PLAYER_ACTIONS.ATTACK, SEGMENT_TYPES.FLAT);
  expect(attack.moveDistance).toBeCloseTo(1.3);
  expect(attack.energyChange).toBeCloseTo(-15);
});

test('[AB-02] 全能型戰術大師：路段的額外耐力消耗減半', () => {
  const windy = WEATHER_CONDITIONS.WINDY;
  expect(effects('ALL_ROUNDER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.UPHILL, windy).energyChange)
    .toBeCloseTo(-20 * 1.2 * 1.3);
  expect(effects('ALL_ROUNDER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.SHARP_TURN).energyChange)
    .toBeCloseTo(-20 * 1.1);
  expect(effects('TIME_TRIALIST', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.UPHILL, windy).energyChange)
    .toBeCloseTo(-20 * 1.4 * 1.3);
});

test('[AB-02] 全能型在下坡的耐力折扣不變，路段速度修正不變', () => {
  const downhill = effects('ALL_ROUNDER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.DOWNHILL);
  expect(downhill.energyChange).toBeCloseTo(-20 * 0.8);
  expect(effects('ALL_ROUNDER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.UPHILL).moveDistance)
    .toBeCloseTo(1.5 * 1.1 * 0.7);
});

test('[AB-03] 爬坡型在上坡少耗 20%，全能型與爬坡型在上坡仍以爬坡型較省', () => {
  const climber = effects('CLIMBER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.UPHILL);
  const allRounder = effects('ALL_ROUNDER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.UPHILL);
  expect(climber.energyChange).toBeCloseTo(-20 * 1.4 * 0.8);
  expect(climber.energyChange).toBeGreaterThan(allRounder.energyChange);
});

test('[AB-04] 計時型節奏把控：保存體力前進 15% 更多', () => {
  const conserve = effects('TIME_TRIALIST', PLAYER_ACTIONS.CONSERVE, SEGMENT_TYPES.FLAT);
  expect(conserve.moveDistance).toBeCloseTo(0.7 * 1.15);
  expect(conserve.energyChange).toBeCloseTo(-5 * 0.8);
});
