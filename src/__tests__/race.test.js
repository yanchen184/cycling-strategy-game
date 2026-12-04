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

test('[RB-06] 缺口：有人到終點後比賽卡住', () => {
  const { store, onStateChange } = startRace([player(1, { position: 19.5 }), player(2)]);
  act('短衝');
  expect(screen.getByText('玩家 1 到達了終點！')).toBeInTheDocument();
  expect(store.getState().activePlayerId).toBe(1);
  ['短衝', '保存體力', '借力', '攻擊', '恢復', '執行動作'].forEach((name) => {
    expect(screen.getByRole('button', { name })).toBeDisabled();
  });
  expect(onStateChange).not.toHaveBeenCalled();
});

test('[RB-07] 缺口：每次行動都會換賽道與天氣', () => {
  const { store } = startRace([player(1), player(2)]);
  expect(store.getState().weather.name).toBe('晴朗');
  expect(store.getState().track[5].type).toBe(SEGMENT_TYPES.FLAT);
  random.mockReturnValue(0.99);
  act('攻擊');
  expect(store.getState().weather.name).toBe('酷熱');
  expect(store.getState().track[5].type).toBe(SEGMENT_TYPES.SPRINT);
});

test('[RB-08] 缺口：能量為 0 仍可短衝，距離不變', () => {
  const { store } = startRace([player(1, { energy: 0 }), player(2)]);
  act('短衝');
  expect(store.getState().players[0]).toMatchObject({ energy: 0 });
  expect(store.getState().players[0].position).toBeCloseTo(1.65);
});

test('[RB-09] 缺口：酷熱時恢復的能量比晴天多', () => {
  random.mockReturnValue(0.99);
  const { store } = startRace([player(1, { energy: 50 }), player(2)]);
  act('恢復');
  expect(store.getState().players[0].energy).toBeCloseTo(73.1);
});
