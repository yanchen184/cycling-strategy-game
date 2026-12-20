import { render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import App from '../App';
import rootReducer from '../store/reducer';

const startApp = (preloaded = {}) => {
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
  startApp();
  const options = screen.getAllByRole('option').map((o) => o.textContent);
  expect(options).toEqual([
    '2 位玩家', '3 位玩家', '4 位玩家', '關閉', '開啟', '標準賽道', '山地賽道', '城市賽道',
  ]);
});

test('[PF-02] 依選擇的人數輪流選車手，未選不能繼續', () => {
  startApp();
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

test('[PF-03] 選完車手後進入比賽，玩家與角色寫入比賽狀態', () => {
  const store = startApp();
  click('開始遊戲');
  pick('短衝型選手');
  click('下一位玩家');
  pick('爬坡型選手');
  click('開始比賽');
  expect(screen.queryByText('正在載入賽道...')).not.toBeInTheDocument();
  expect(screen.getByText('玩家 1 - 短衝型選手')).toBeInTheDocument();
  const { players, track, activePlayerId } = store.getState();
  expect(track).toHaveLength(20);
  expect(activePlayerId).toBe(1);
  expect(players.map((p) => [p.id, p.character.id, p.position, p.energy])).toEqual([
    [1, 'SPRINTER', 0, 100],
    [2, 'CLIMBER', 0, 100],
  ]);
});

test('[PF-04] 再玩一次從第 1 回合與新的日誌開始', () => {
  const character = { id: 'ALL_ROUNDER', name: '全能型選手', baseStats: {} };
  const players = [1, 2].map((id) => ({ id, character, position: id, energy: 50 }));
  const store = startApp({ players, currentTurn: 7, gameLog: ['上一場的紀錄'] });
  click('開始遊戲');
  selectTwoPlayers();
  click('強制結束比賽');
  click('再玩一次');
  selectTwoPlayers();
  expect(store.getState()).toMatchObject({ currentTurn: 1, activePlayerId: 1, gameLog: ['準備開始比賽'] });
  expect(screen.queryByText('上一場的紀錄')).not.toBeInTheDocument();
  expect(store.getState().players.every((p) => p.position === 0 && p.energy === 100)).toBe(true);
});

test('[PF-05] 從主選單走完一局：先到終點者排第一，結果頁可再玩一次', () => {
  const random = jest.spyOn(Math, 'random').mockReturnValue(0);
  try {
    startApp();
    click('開始遊戲');
    selectTwoPlayers();
    for (let i = 0; i < 60 && !screen.queryByText('比賽結束'); i += 1) {
      const sprint = screen.getByRole('button', { name: '短衝' });
      click(sprint.disabled ? '恢復' : '短衝');
      click('執行動作');
    }
    expect(screen.getByText('比賽結束')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows[0]).toMatch(/^#1玩家 1短衝型選手過線 \+\d+\.\d/);
    expect(rows[1]).toMatch(/^#2玩家 2/);
    click('再玩一次');
    expect(screen.getByText('玩家 1 請選擇你的角色')).toBeInTheDocument();
  } finally {
    random.mockRestore();
  }
});

test('[PF-00] 遊戲名稱是「自行車策略」，與大廳卡片一致', () => {
  startApp();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('自行車策略');
  expect(screen.getAllByText('自行車策略').length).toBeGreaterThan(1);
  expect(screen.getByText('© 2025 自行車策略')).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent('風馳電掣');
  const html = require('fs').readFileSync(require('path').join(__dirname, '../../public/index.html'), 'utf8');
  expect(html).toContain('<title>自行車策略</title>');
});
