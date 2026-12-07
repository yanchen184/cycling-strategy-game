import React from 'react';
import { useLobby } from './LobbyProvider';
import './LobbyAccountBar.css';

function Stats({ stats }) {
  return (
    <dl className="lobby-stats" data-testid="lobby-stats">
      <div><dt>出賽</dt><dd>{stats.races}</dd></div>
      <div><dt>完賽</dt><dd>{stats.finished}</dd></div>
      <div><dt>勝場</dt><dd>{stats.wins}</dd></div>
      <div><dt>最快獲勝回合</dt><dd>{stats.bestTurns ?? '—'}</dd></div>
    </dl>
  );
}

export default function LobbyAccountBar() {
  const { status, player, stats, error, busy, login, logout, retry } = useLobby();

  return (
    <section className="lobby-card" aria-label="遊戲王大廳帳號" data-testid="lobby-account" data-status={status}>
      {status === 'loading' && <p className="lobby-note">正在確認大廳登入狀態…</p>}

      {status === 'signed-out' && (
        <div className="lobby-row">
          <p className="lobby-note">用遊戲王大廳帳號登入，比賽與戰績會存在伺服器。</p>
          <button type="button" className="lobby-primary" data-testid="lobby-login-button" onClick={login}>
            登入遊戲王大廳
          </button>
        </div>
      )}

      {status === 'unavailable' && (
        <div className="lobby-row">
          <p className="lobby-note">大廳或自行車策略伺服器暫時連不上。</p>
          <button type="button" className="lobby-secondary" data-testid="lobby-retry" onClick={retry}>
            重試
          </button>
        </div>
      )}

      {status === 'signed-in' && player && (
        <div className="lobby-row">
          <label className="lobby-name">
            <span>玩家</span>
            <input data-testid="lobby-player-name" value={player.name} readOnly aria-readonly="true" />
          </label>
          {stats && <Stats stats={stats} />}
          {busy && <span className="lobby-note" aria-live="polite">同步中…</span>}
          <button type="button" className="lobby-secondary" data-testid="lobby-logout-button" onClick={logout}>
            登出
          </button>
        </div>
      )}

      {error && (
        <p className="lobby-error" role="alert" data-testid="lobby-error">
          {error}
          {status === 'signed-in' && (
            <button type="button" className="lobby-link" data-testid="lobby-retry" onClick={retry}>重新讀取</button>
          )}
        </p>
      )}
    </section>
  );
}