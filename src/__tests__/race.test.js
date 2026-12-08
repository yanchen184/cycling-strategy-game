import { render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import GameBoard from '../components/GameBoard';
import rootReducer from '../store/reducer';
import { CHARACTER_TYPES, GAME_STATES, SEGMENT_TYPES } from '../utils/constants';
import { generateTrack } from '../utils/trackUtils';

const FLAT_SUNNY = 0;

const player = (id, overrides = {}) => ({
  id, character: CHARACTER_TYPES.ALL_ROUNDER, position: 0, energy: 100, ...overrides,
});

const startRace = (players, preloaded = {}) => {
  const initial = rootReducer(undefined, { type: '@@test' });
  const store = createStore(rootReducer, { ...initial, players, ...preloaded });
  const onStateChange = jest.fn();
  render(
    <Provider store={store}>
      <GameBoard onStateChange={onStateChange} gameConfig={{ trackType: 'standard' }} />
    </Provider>,
  );
  return { store, onStateChange };
};

const act = (name) => {
  fireEvent.click(screen.getByRole('button', { name }));
  fireEvent.click(screen.getByRole('button', { name: '執行動作' }));
};

let random;
beforeEach(() => { random = jest.spyOn(Math, 'random').mockReturnValue(FLAT_SUNNY); });
afterEach(() => random.mockRestore());

test.each([['standard', 20], ['mountain', 18], ['city', 22]])(
  '[RB-01] %s 賽道有 %i 格，第一格是平地', (type, length) => {
    random.mockReturnValue(0.99);
    const track = generateTrack(type);
    expect(track).toHaveLength(length);
    expect(track[0].type).toBe(SEGMENT_TYPES.FLAT);
  },
);

test('[RB-02] 玩家輪流行動，全部行動後回合加一', () => {
  const { store } = startRace([player(1), player(2)]);
  act('攻擊');
  expect(store.getState()).toMatchObject({ activePlayerId: 2, currentTurn: 1 });
  act('攻擊');
  expect(store.getState()).toMatchObject({ activePlayerId: 1, currentTurn: 2 });
});

test.each([
  ['短衝', 1.65, 80],
  ['保存體力', 0.7, 95.5],
  ['借力', 0.9, 88],
  ['攻擊', 1.3, 85],
])('[RB-03] 全能型在晴天平地使用%s：前進 %f 格，能量剩 %f', (name, position, energy) => {
  const { store } = startRace([player(1), player(2)]);
  act(name);
  expect(store.getState().players[0].position).toBeCloseTo(position);
  expect(store.getState().players[0].energy).toBeCloseTo(energy);
});

test('[RB-03] 恢復：前進 0.5 格，能量增加 16.5', () => {
  const { store } = startRace([player(1, { energy: 50 }), player(2)]);
  act('恢復');
  expect(store.getState().players[0].position).toBeCloseTo(0.5);
  expect(store.getState().players[0].energy).toBeCloseTo(66.5);
});

test('[RB-04] 前方 1.5 格內有人時，借力前進 1.2 格、能量減 8', () => {
  const { store } = startRace([player(1), player(2, { position: 1 })]);
  act('借力');
  expect(store.getState().players[0].position).toBeCloseTo(1.2);
  expect(store.getState().players[0].energy).toBeCloseTo(92);
});

test('[RB-05] 強制結束時依位置排名', () => {
  const { onStateChange } = startRace([player(1, { position: 3 }), player(2, { position: 5 })]);
  fireEvent.click(screen.getByRole('button', { name: '強制結束比賽' }));
  const [state, config] = onStateChange.mock.calls[0];
  expect(state).toBe(GAME_STATES.GAME_OVER);
  expect(config.results.map((p) => p.id)).toEqual([2, 1]);
});

test('[RB-06] 有人到終點後同一輪其他人繼續行動，該輪跑完才結束', () => {
  const { onStateChange, store } = startRace([player(1, { position: 19.5 }), player(2, { position: 3 })]);
  act('短衝');
  expect(onStateChange).not.toHaveBeenCalled();
  expect(store.getState().activePlayerId).toBe(2);
  act('攻擊');
  expect(onStateChange).toHaveBeenCalledTimes(1);
  const [state, config] = onStateChange.mock.calls[0];
  expect(state).toBe(GAME_STATES.GAME_OVER);
  expect(config.turns).toBe(1);
  expect(config.results.map((p) => [p.id, p.position])).toEqual([[1, 20], [2, 4.3]]);
  expect(config.results[0].energy).toBe(80);
});

test('[RB-06] 同輪多人過線時，名次依越線距離排序', () => {
  const { onStateChange } = startRace([player(1, { position: 19.5 }), player(2, { position: 19 })]);
  act('保存體力');
  act('短衝');
  const [, config] = onStateChange.mock.calls[0];
  expect(config.results.map((p) => p.id)).toEqual([2, 1]);
});

test('[RB-06] 越線距離相同時，剩餘體力多者名次在前', () => {
  const { onStateChange } = startRace([
    player(1, { position: 19, energy: 40 }),
    player(2, { position: 19, energy: 60 }),
  ]);
  act('攻擊');
  act('攻擊');
  const [, config] = onStateChange.mock.calls[0];
  expect(config.results.map((p) => p.id)).toEqual([2, 1]);
});

test('[RB-06] 尚未有人到終點時比賽繼續', () => {
  const { onStateChange, store } = startRace([player(1, { position: 18 }), player(2)]);
  act('短衝');
  expect(onStateChange).not.toHaveBeenCalled();
  expect(store.getState().activePlayerId).toBe(2);
});

test('[RB-07] 整場比賽的賽道與天氣在開賽時決定，行動後不變', () => {
  const { store } = startRace([player(1), player(2)]);
  const { track, weather } = store.getState();
  expect(weather.name).toBe('晴朗');
  random.mockReturnValue(0.99);
  act('攻擊');
  act('攻擊');
  expect(store.getState().weather).toBe(weather);
  expect(store.getState().track).toBe(track);
});

const UPHILL_WINDY = 0.6;
const button = (name) => screen.getByRole('button', { name });

test('[RB-08] 能量 0 時只能恢復', () => {
  const { store } = startRace([player(1, { energy: 0 }), player(2)]);
  ['短衝', '保存體力', '借力', '攻擊'].forEach((name) => expect(button(name)).toBeDisabled());
  expect(button('恢復')).toBeEnabled();
  act('短衝');
  expect(store.getState()).toMatchObject({ activePlayerId: 1 });
  expect(store.getState().players[0]).toMatchObject({ position: 0, energy: 0 });
  act('恢復');
  expect(store.getState().players[0].energy).toBeCloseTo(16.5);
});

test('[RB-08] 能量不足付消耗的行動不能選，剛好足夠可以選', () => {
  const { store } = startRace([player(1, { energy: 15 }), player(2)]);
  expect(button('短衝')).toBeDisabled();
  expect(button('攻擊')).toBeEnabled();
  act('攻擊');
  expect(store.getState().players[0]).toMatchObject({ energy: 0 });
});

test.each([['晴天', FLAT_SUNNY], ['酷熱', 0.99]])('[RB-09] %s時恢復的能量相同', (_, rand) => {
  random.mockReturnValue(rand);
  const { store } = startRace([player(1, { energy: 50 }), player(2)]);
  act('恢復');
  expect(store.getState().players[0].energy).toBeCloseTo(66.5);
});

test('[RB-09] 酷熱放大消耗', () => {
  random.mockReturnValue(0.99);
  const { store } = startRace([player(1), player(2)]);
  act('短衝');
  expect(store.getState().players[0].energy).toBeCloseTo(72);
});

test('[RB-09] 爬坡型在大風上坡：短衝消耗減少，恢復不受路段與天氣影響', () => {
  random.mockReturnValue(UPHILL_WINDY);
  const climber = (id) => player(id, { character: CHARACTER_TYPES.CLIMBER, position: 1, energy: 50 });
  const { store } = startRace([climber(1), climber(2)]);
  expect(store.getState().weather.name).toBe('大風');
  expect(store.getState().track[1].type).toBe(SEGMENT_TYPES.UPHILL);
  act('短衝');
  expect(store.getState().players[0].energy).toBeCloseTo(50 - 20 * 1.4 * 1.3 * 0.8);
  act('恢復');
  expect(store.getState().players[1].energy).toBeCloseTo(65);
});
