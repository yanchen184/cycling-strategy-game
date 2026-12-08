import { CHARACTER_TYPES, PLAYER_ACTIONS, SEGMENT_TYPES, WEATHER_CONDITIONS } from '../utils/constants';
import { calculateActionEffects } from '../utils/raceRules';

const rider = (type) => ({ id: 1, character: CHARACTER_TYPES[type], position: 0, energy: 100 });
const segment = (type) => ({ type });
const effects = (type, action, segmentType, weather = WEATHER_CONDITIONS.SUNNY) =>
  calculateActionEffects(action, rider(type), segment(segmentType), weather, []);

test('[AB-01] 短衝型爆發力：平地與衝刺段短衝前進 ×1.2，消耗 ×1.4', () => {
  const flat = effects('SPRINTER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.FLAT);
  expect(flat.moveDistance).toBeCloseTo(1.5 * 1.2 * 1.2);
  expect(flat.energyChange).toBeCloseTo(-20 * 1.4);
  const sprint = effects('SPRINTER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.SPRINT);
  expect(sprint.moveDistance).toBeCloseTo(1.5 * 1.2 * 1.2 * 1.2);
  expect(sprint.energyChange).toBeCloseTo(-20 * 1.1 * 1.4);
});

test('[AB-01] 短衝型在上坡、下坡、急轉彎短衝沒有爆發力', () => {
  for (const type of [SEGMENT_TYPES.UPHILL, SEGMENT_TYPES.DOWNHILL, SEGMENT_TYPES.SHARP_TURN]) {
    const sprinter = effects('SPRINTER', PLAYER_ACTIONS.SPRINT, type);
    const plain = calculateActionEffects(PLAYER_ACTIONS.SPRINT, { ...rider('SPRINTER'), character: { ...CHARACTER_TYPES.SPRINTER, id: 'PLAIN' } }, segment(type), WEATHER_CONDITIONS.SUNNY, []);
    expect(sprinter).toEqual(plain);
  }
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

test('[AB-03] 爬坡型上坡減速只算一半（×0.85），其他路段速度不變', () => {
  expect(effects('CLIMBER', PLAYER_ACTIONS.ATTACK, SEGMENT_TYPES.UPHILL).moveDistance)
    .toBeCloseTo(1.3 * 1.3 * 0.85);
  expect(effects('CLIMBER', PLAYER_ACTIONS.RECOVER, SEGMENT_TYPES.UPHILL).moveDistance)
    .toBeCloseTo(0.5 * 0.85);
  expect(effects('CLIMBER', PLAYER_ACTIONS.SPRINT, SEGMENT_TYPES.SHARP_TURN).moveDistance)
    .toBeCloseTo(1.5 * 0.8);
});

test('[AB-04] 計時型節奏把控：保存體力前進 25% 更多', () => {
  const conserve = effects('TIME_TRIALIST', PLAYER_ACTIONS.CONSERVE, SEGMENT_TYPES.FLAT);
  expect(conserve.moveDistance).toBeCloseTo(0.7 * 1.25);
  expect(conserve.energyChange).toBeCloseTo(-5 * 0.8);
});
