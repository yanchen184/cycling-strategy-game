import { render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import App from '../App';
import rootReducer from '../store/reducer';

const renderApp = (preloaded = {}) => {
  const initial = rootReducer(undefined, { type: '@@test' });
  const store = createStore(rootReducer, { ...initial, ...preloaded });
  render(<Provider store={store}><App /></Provider>);
  return store;
};

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const pick = (character) => fireEvent.click(screen.getByText(character));

const selectTwoPlayers = () => {
  pick('短衝型選手');
  click('下一位玩家');
  pick('短衝型選手');
  click('開始比賽');
};

test('[PF-01] 主選單可選人數、AI 對手與賽道', () => {
  renderApp();
  const options = screen.getAllByRole('option').map((o) => o.textContent);
  expect(options).toEqual([
    '2 位玩家', '3 位玩家', '4 位玩家', '關閉', '開啟', '標準賽道', '山地賽道', '城市賽道',
  ]);
});

test('[PF-02] 依選擇的人數輪流選車手，未選不能繼續', () => {
  renderApp();
  fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: '3' } });
  click('開始遊戲');
  [1, 2, 3].forEach((player) => {
    const next = player < 3 ? '下一位玩家' : '開始比賽';
    expect(screen.getByText(`玩家 ${player} 請選擇你的角色`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: next })).toBeDisabled();
    pick('爬坡型選手');
    if (player < 3) click(next);
  });
  expect(screen.getByRole('button', { name: '開始比賽' })).toBeEnabled();
});

test('[PF-03] 缺口：選完車手後停在載入畫面', () => {
  const store = renderApp();
  click('開始遊戲');
  selectTwoPlayers();
  expect(screen.getByText('正在載入賽道...')).toBeInTheDocument();
  expect(store.getState().track).toHaveLength(20);
  expect(store.getState().players).toEqual([]);
});

test('[PF-04] 缺口：再玩一次會沿用上一場的回合與日誌', () => {
  const character = { id: 'ALL_ROUNDER', name: '全能型選手', baseStats: {} };
  const players = [1, 2].map((id) => ({ id, character, position: id, energy: 50 }));
  renderApp({ players, currentTurn: 7, gameLog: ['上一場的紀錄'] });
  click('開始遊戲');
  selectTwoPlayers();
  click('強制結束比賽');
  click('再玩一次');
  selectTwoPlayers();
  expect(screen.getByText('7')).toBeInTheDocument();
  expect(screen.getByText('上一場的紀錄')).toBeInTheDocument();
});
