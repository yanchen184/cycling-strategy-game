import { render, screen, fireEvent, act as flush } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import App from '../App';
import GameBoard from '../components/GameBoard';
import GameOver from '../components/GameOver';
import rootReducer from '../store/reducer';
import { CHARACTER_TYPES, PLAYER_ACTIONS, SEGMENT_TYPES, WEATHER_CONDITIONS } from '../utils/constants';
import { AI_TURN_DELAY_MS, chooseAiAction } from '../utils/raceRules';

const rider = (id, overrides = {}) => ({
  id, character: CHARACTER_TYPES.ALL_ROUNDER, position: 0, energy: 100, ...overrides,
});
const flatTrack = Array.from({ length: 20 }, () => ({ type: SEGMENT_TYPES.FLAT }));
const choose = (me, others = []) =>
  chooseAiAction(me, flatTrack, WEATHER_CONDITIONS.SUNNY, [me, ...others]);

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

let random;
beforeEach(() => {
  jest.useFakeTimers();
  random = jest.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  random.mockRestore();
  jest.useRealTimers();
});

test('[AI-01] AI 選「此行動加恢復」平均每回合前進最多、且行動後能量不低於保留值的行動', () => {
  expect(choose(rider(2))).toBe(PLAYER_ACTIONS.SPRINT);
  expect(choose(rider(2, { energy: 30 }))).toBe(PLAYER_ACTIONS.CONSERVE);
});

test('[AI-01] AI 前方 1.5 格內有人且能量不足短衝時借力', () => {
  expect(choose(rider(2, { energy: 35 }), [rider(1, { position: 1 })])).toBe(PLAYER_ACTIONS.DRAFT);
});

test('[AI-01] AI 不恢復就能到終點時，用光保留值選前進最多的行動', () => {
  expect(choose(rider(2, { energy: 30, position: 18 }))).toBe(PLAYER_ACTIONS.SPRINT);
  expect(choose(rider(2, { energy: 20, position: 19 }))).toBe(PLAYER_ACTIONS.SPRINT);
  expect(choose(rider(2, { energy: 30, position: 10 }))).toBe(PLAYER_ACTIONS.CONSERVE);
});

test('[AI-01] AI 能量低到沒有行動能保住保留值時恢復', () => {
  expect(choose(rider(2, { energy: 20 }))).toBe(PLAYER_ACTIONS.RECOVER);
  expect(choose(rider(2, { energy: 0 }))).toBe(PLAYER_ACTIONS.RECOVER);
});

test('[AI-02] 主選單開啟 AI：玩家 1 是人，其餘玩家由 AI 控制', () => {
  const initial = rootReducer(undefined, { type: '@@test' });
  const store = createStore(rootReducer, initial);
  render(<Provider store={store}><App /></Provider>);
  fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: '3' } });
  fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'true' } });
  click('開始遊戲');
  expect(screen.getByText('玩家 1 請選擇你的角色')).toBeInTheDocument();
  fireEvent.click(screen.getByText('短衝型選手'));
  click('下一位玩家');
  expect(screen.getByText('玩家 2（AI）請選擇角色')).toBeInTheDocument();
  fireEvent.click(screen.getByText('爬坡型選手'));
  click('下一位玩家');
  fireEvent.click(screen.getByText('計時賽專家'));
  click('開始比賽');
  expect(store.getState().players.map((p) => [p.id, p.isAI])).toEqual([[1, false], [2, true], [3, true]]);
});

test('[AI-02] 關閉 AI 時所有玩家都由人操作', () => {
  const initial = rootReducer(undefined, { type: '@@test' });
  const store = createStore(rootReducer, initial);
  render(<Provider store={store}><App /></Provider>);
  click('開始遊戲');
  fireEvent.click(screen.getByText('短衝型選手'));
  click('下一位玩家');
  expect(screen.getByText('玩家 2 請選擇你的角色')).toBeInTheDocument();
  fireEvent.click(screen.getByText('短衝型選手'));
  click('開始比賽');
  expect(store.getState().players.map((p) => p.isAI)).toEqual([false, false]);
});

test('[AI-03] 人行動後 AI 自動依序行動，輪回人時回合加一', () => {
  const initial = rootReducer(undefined, { type: '@@test' });
  const players = [rider(1, { isAI: false }), rider(2, { isAI: true }), rider(3, { isAI: true })];
  const store = createStore(rootReducer, { ...initial, players });
  render(
    <Provider store={store}>
      <GameBoard onStateChange={jest.fn()} gameConfig={{ trackType: 'standard' }} />
    </Provider>,
  );
  click('恢復');
  click('執行動作');
  expect(store.getState().activePlayerId).toBe(2);
  expect(screen.getByText('AI 思考中…')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '執行動作' })).not.toBeInTheDocument();
  flush(() => { jest.advanceTimersByTime(AI_TURN_DELAY_MS); });
  expect(store.getState().activePlayerId).toBe(3);
  flush(() => { jest.advanceTimersByTime(AI_TURN_DELAY_MS); });
  const { activePlayerId, currentTurn, players: after, gameLog } = store.getState();
  expect([activePlayerId, currentTurn]).toEqual([1, 2]);
  expect(after.slice(1).map((p) => [p.position, p.energy])).toEqual([[1.5 * 1.1, 80], [1.5 * 1.1, 80]]);
  expect(gameLog.filter((line) => line.includes('（AI）'))).toHaveLength(2);
});

test('[AI-04] AI 先到終點時比賽結束', () => {
  const initial = rootReducer(undefined, { type: '@@test' });
  const players = [rider(1, { isAI: false }), rider(2, { isAI: true, position: 19 })];
  const store = createStore(rootReducer, { ...initial, players });
  const onStateChange = jest.fn();
  const { unmount } = render(
    <Provider store={store}>
      <GameBoard onStateChange={onStateChange} gameConfig={{ trackType: 'standard' }} />
    </Provider>,
  );
  click('恢復');
  click('執行動作');
  flush(() => { jest.advanceTimersByTime(AI_TURN_DELAY_MS); });
  expect(onStateChange).toHaveBeenCalledTimes(1);
  expect(onStateChange.mock.calls[0][1].results[0].id).toBe(2);
  const resultConfig = onStateChange.mock.calls[0][1];
  unmount();
  render(<GameOver onStateChange={jest.fn()} gameConfig={resultConfig} />);
  expect(screen.getByText('玩家 2（AI）')).toBeInTheDocument();
  expect(screen.getByText('玩家 1')).toBeInTheDocument();
});

test('[RB-06] 本機結算表顯示越線距離，讓排名與表格一致', () => {
  const results = [
    rider(2, { position: 20, energy: 7, finishMargin: 2.4 }),
    rider(1, { position: 20, energy: 19, finishMargin: 0.6 }),
    rider(3, { position: 17.25, energy: 40 }),
  ];
  render(<GameOver onStateChange={jest.fn()} gameConfig={{ trackType: 'standard', results, turns: 9 }} />);
  expect(screen.getByText('過線 +2.4')).toBeInTheDocument();
  expect(screen.getByText('過線 +0.6')).toBeInTheDocument();
  expect(screen.getByText('17.3 / 20')).toBeInTheDocument();
});
