import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import GameShell from '../lobby/GameShell';
import { CHARACTER_TYPES, WEATHER_CONDITIONS } from '../utils/constants';
import { effectsFor } from '../utils/raceRules';
import * as client from '../lobby/lobbyClient';

jest.mock('../lobby/lobbyClient', () => {
  class LobbyApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  return {
    CYCLING_API: 'http://api.test',
    LOBBY_ORIGIN: 'http://lobby.test',
    LobbyApiError,
    lobbySession: jest.fn(),
    fetchMe: jest.fn(),
    newRace: jest.fn(),
    sendAction: jest.fn(),
    goToLobbyLogin: jest.fn(() => Promise.resolve()),
    lobbyLogout: jest.fn(() => Promise.resolve()),
    describeError: (error) => error.message,
  };
});

const PLAYER = { id: 'user-a', name: '阿明' };
const STATS = { races: 2, finished: 1, wins: 1, bestTurns: 9 };

const rider = (id, characterId, isAI, position = 0, energy = 100) => ({
  id,
  name: isAI ? `玩家 ${id}` : PLAYER.name,
  character: CHARACTER_TYPES[characterId],
  position,
  energy,
  isAI,
});

const race = (overrides = {}) => ({
  id: 'race-1',
  trackType: 'standard',
  track: Array.from({ length: 20 }, (_, index) => ({ type: 'FLAT', index })),
  weather: WEATHER_CONDITIONS.SUNNY,
  players: [rider(1, 'SPRINTER', false), rider(2, 'CLIMBER', true)],
  activePlayerId: 1,
  turn: 1,
  log: ['準備開始比賽'],
  finished: false,
  results: null,
  winnerId: null,
  ...overrides,
});

const signedIn = (current = null, stats = STATS) => {
  client.lobbySession.mockResolvedValue(PLAYER);
  client.fetchMe.mockResolvedValue({ player: PLAYER, stats, race: current });
};

async function renderLobby() {
  window.location.hash = '#lobby';
  render(<GameShell />);
  await screen.findByRole('region', { name: '遊戲王大廳帳號' });
}

beforeEach(() => {
  jest.clearAllMocks();
  client.goToLobbyLogin.mockResolvedValue(undefined);
  client.lobbyLogout.mockResolvedValue(undefined);
  window.location.hash = '';
});

describe('模式切換', () => {
  it('網址沒有 hash 時預設是大廳帳號模式', async () => {
    client.lobbySession.mockResolvedValue(null);
    render(<GameShell />);
    expect(screen.getByTestId('mode-lobby')).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByTestId('lobby-login-button')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '開始遊戲' })).not.toBeInTheDocument();
  });

  it('#local 是本機模式，不連大廳，原有主選單照常', () => {
    window.location.hash = '#local';
    render(<GameShell />);
    expect(screen.getByTestId('mode-local')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: '開始遊戲' })).toBeInTheDocument();
    expect(client.lobbySession).not.toHaveBeenCalled();
  });
});

describe('大廳模式', () => {
  it('未登入只顯示登入按鈕，不顯示比賽', async () => {
    client.lobbySession.mockResolvedValue(null);
    await renderLobby();
    const button = await screen.findByTestId('lobby-login-button');
    expect(screen.queryByTestId('race-setup')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '開始遊戲' })).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(client.goToLobbyLogin).toHaveBeenCalled();
  });

  it('登入後名稱唯讀、顯示戰績；沒有比賽時顯示設定', async () => {
    signedIn();
    await renderLobby();
    const name = await screen.findByTestId('lobby-player-name');
    expect(name).toHaveValue('阿明');
    expect(name).toHaveAttribute('readonly');
    expect(screen.getByTestId('lobby-stats')).toHaveTextContent('勝場1');
    expect(screen.getByTestId('lobby-stats')).toHaveTextContent('最快獲勝回合9');
    expect(screen.getByTestId('race-setup')).toBeInTheDocument();
  });

  it('沒有獲勝紀錄時最快回合顯示破折號', async () => {
    signedIn(null, { races: 0, finished: 0, wins: 0, bestTurns: null });
    await renderLobby();
    expect(await screen.findByTestId('lobby-stats')).toHaveTextContent('最快獲勝回合—');
  });

  it('開賽只送賽道、車手與對手，不送名稱', async () => {
    signedIn();
    client.newRace.mockResolvedValue({ player: PLAYER, stats: STATS, race: race() });
    await renderLobby();
    fireEvent.change(await screen.findByTestId('setup-track'), { target: { value: 'mountain' } });
    fireEvent.click(screen.getByTestId('setup-character-CLIMBER'));
    fireEvent.change(screen.getByTestId('setup-opponents'), { target: { value: '2' } });
    fireEvent.change(screen.getByTestId('setup-opponent-3'), { target: { value: 'TIME_TRIALIST' } });
    fireEvent.click(screen.getByTestId('race-start'));
    await waitFor(() => expect(client.newRace).toHaveBeenCalledWith({
      trackType: 'mountain',
      character: 'CLIMBER',
      opponents: ['ALL_ROUNDER', 'TIME_TRIALIST'],
    }));
    expect(await screen.findByTestId('race-board')).toBeInTheDocument();
  });

  it('續玩服務端的比賽；選行動再執行，只送比賽編號與行動名稱', async () => {
    signedIn(race());
    client.sendAction.mockResolvedValue({ player: PLAYER, stats: STATS, race: race({ turn: 2 }) });
    await renderLobby();
    expect(await screen.findByTestId('race-me')).toHaveTextContent('阿明 － 短衝型選手');
    expect(screen.getByTestId('race-execute')).toBeDisabled();
    expect(screen.getByTestId('race-status')).toHaveTextContent('輪到你');
    fireEvent.click(screen.getByTestId('race-action-SPRINT'));
    expect(screen.getByTestId('race-execute')).toHaveTextContent('執行「短衝」');
    fireEvent.click(screen.getByTestId('race-execute'));
    await waitFor(() => expect(client.sendAction).toHaveBeenCalledWith('race-1', 'SPRINT'));
    await waitFor(() => expect(screen.getByTestId('race-turn')).toHaveTextContent('2'));
  });

  it('行動按鈕預覽本路段的前進格數與能量變化，車手列表依位置排序並標出自己', async () => {
    const current = race({ players: [rider(1, 'SPRINTER', false, 2, 80), rider(2, 'CLIMBER', true, 5.5, 60)] });
    signedIn(current);
    await renderLobby();
    const me = current.players[0];
    const sprint = effectsFor('SPRINT', me, current.track, current.weather, current.players);
    const preview = `+${sprint.moveDistance.toFixed(1)} 格 · 能量 −${Math.abs(sprint.energyChange).toFixed(0)}`;
    expect(await screen.findByTestId('race-action-SPRINT')).toHaveTextContent(preview);
    const rows = screen.getByTestId('race-standings').querySelectorAll('li');
    expect(rows[0]).toHaveTextContent('玩家 2（AI）');
    expect(rows[0]).toHaveTextContent('能量 60%');
    expect(rows[1]).toHaveTextContent('阿明你');
  });

  it('耐力不夠的行動不能選', async () => {
    signedIn(race({ players: [rider(1, 'SPRINTER', false, 0, 10), rider(2, 'CLIMBER', true)] }));
    await renderLobby();
    expect(await screen.findByTestId('race-action-SPRINT')).toBeDisabled();
    expect(screen.getByTestId('race-action-RECOVER')).toBeEnabled();
  });

  it('比賽結束顯示名次，再比一場回到設定', async () => {
    const finished = race({
      finished: true,
      turn: 8,
      winnerId: 1,
      results: [rider(1, 'SPRINTER', false, 20, 30), rider(2, 'CLIMBER', true, 17.5, 40)],
    });
    signedIn(finished);
    await renderLobby();
    expect(await screen.findByTestId('race-outcome')).toHaveTextContent('你贏得這場比賽！');
    expect(screen.getByTestId('race-results')).toHaveTextContent('玩家 2（AI）');
    expect(screen.getByTestId('race-to-lobby')).toHaveAttribute('href', 'http://lobby.test');
    fireEvent.click(screen.getByTestId('race-again'));
    expect(screen.getByTestId('race-setup')).toBeInTheDocument();
  });

  it('比賽被取代（409）時顯示原因並重新讀取', async () => {
    signedIn(race());
    client.sendAction.mockRejectedValue(new client.LobbyApiError(409, '這場比賽已不存在或已被取代'));
    await renderLobby();
    fireEvent.click(await screen.findByTestId('race-action-RECOVER'));
    fireEvent.click(screen.getByTestId('race-execute'));
    expect(await screen.findByTestId('lobby-error')).toHaveTextContent('這場比賽已不存在或已被取代');
    await waitFor(() => expect(client.fetchMe).toHaveBeenCalledTimes(2));
  });

  it('伺服器連不上時可以重試', async () => {
    client.lobbySession.mockRejectedValueOnce(new Error('連不上')).mockResolvedValue(null);
    await renderLobby();
    fireEvent.click(await screen.findByTestId('lobby-retry'));
    expect(await screen.findByTestId('lobby-login-button')).toBeInTheDocument();
  });

  it('服務端拒絕票證時顯示原因，不誤判成未登入', async () => {
    client.lobbySession.mockResolvedValue(PLAYER);
    client.fetchMe.mockRejectedValue(new client.LobbyApiError(401, '票證簽章無效'));
    await renderLobby();
    expect(await screen.findByTestId('lobby-error')).toHaveTextContent('票證簽章無效');
    expect(screen.getByTestId('lobby-account')).toHaveAttribute('data-status', 'unavailable');
    expect(screen.queryByTestId('lobby-login-button')).not.toBeInTheDocument();
  });

  it('登出後回到未登入，比賽畫面消失', async () => {
    signedIn(race());
    await renderLobby();
    fireEvent.click(await screen.findByTestId('lobby-logout-button'));
    expect(client.lobbyLogout).toHaveBeenCalled();
    expect(await screen.findByTestId('lobby-login-button')).toBeInTheDocument();
    expect(screen.queryByTestId('lobby-player-name')).not.toBeInTheDocument();
    expect(screen.queryByTestId('race-board')).not.toBeInTheDocument();
  });
});