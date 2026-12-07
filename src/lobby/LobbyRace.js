import React, { useState } from 'react';
import { useLobby } from './LobbyProvider';
import { CHARACTER_TYPES, PLAYER_ACTIONS, TRACK_TYPES } from '../utils/constants';
import { canAfford } from '../utils/raceRules';
import './LobbyRace.css';

const MAX_OPPONENTS = 3;
const ACTION_NAMES = {
  [PLAYER_ACTIONS.SPRINT]: '短衝',
  [PLAYER_ACTIONS.CONSERVE]: '保存體力',
  [PLAYER_ACTIONS.DRAFT]: '借力',
  [PLAYER_ACTIONS.ATTACK]: '攻擊',
  [PLAYER_ACTIONS.RECOVER]: '恢復',
};
const SEGMENT_NAMES = { FLAT: '平路', UPHILL: '上坡', DOWNHILL: '下坡', SHARP_TURN: '急轉彎', SPRINT: '衝刺點' };
const PLAYER_COLORS = ['#3498db', '#e74c3c', '#2ecc71', '#f39c12', '#9b59b6'];

const playerColor = (id) => PLAYER_COLORS[(id - 1) % PLAYER_COLORS.length];
const playerLabel = (player) => (player.isAI ? `玩家 ${player.id}（AI）` : player.name);
const energyLevel = (energy) => (energy > 70 ? 'high' : energy > 30 ? 'mid' : 'low');

function RaceSetup({ onStart, busy }) {
  const [trackType, setTrackType] = useState('standard');
  const [character, setCharacter] = useState('SPRINTER');
  const [opponents, setOpponents] = useState(['ALL_ROUNDER']);

  const setOpponentCount = (count) =>
    setOpponents((current) => Array.from({ length: count }, (_, i) => current[i] ?? 'ALL_ROUNDER'));
  const setOpponent = (index, id) => setOpponents((current) => current.map((value, i) => (i === index ? id : value)));

  return (
    <section className="lobby-panel race-setup" data-testid="race-setup">
      <h2>大廳比賽設定</h2>
      <label>
        賽道
        <select data-testid="setup-track" value={trackType} onChange={(e) => setTrackType(e.target.value)}>
          {Object.entries(TRACK_TYPES).map(([id, track]) => <option key={id} value={id}>{track.name}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>你的車手</legend>
        <div className="character-grid">
          {Object.values(CHARACTER_TYPES).map((type) => (
            <button
              key={type.id}
              type="button"
              className="character-choice"
              aria-pressed={character === type.id}
              data-testid={`setup-character-${type.id}`}
              onClick={() => setCharacter(type.id)}
            >
              <strong>{type.name}</strong>
              <span>{type.description}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        AI 對手人數
        <select data-testid="setup-opponents" value={opponents.length} onChange={(e) => setOpponentCount(Number(e.target.value))}>
          {Array.from({ length: MAX_OPPONENTS }, (_, i) => <option key={i} value={i + 1}>{i + 1} 位</option>)}
        </select>
      </label>
      {opponents.map((id, index) => (
        <label key={index}>
          {`玩家 ${index + 2}（AI）`}
          <select data-testid={`setup-opponent-${index + 2}`} value={id} onChange={(e) => setOpponent(index, e.target.value)}>
            {Object.values(CHARACTER_TYPES).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
          </select>
        </label>
      ))}
      <button type="button" className="race-primary" data-testid="race-start" disabled={busy} onClick={() => onStart({ trackType, character, opponents })}>
        開始比賽
      </button>
    </section>
  );
}

function Track({ race }) {
  return (
    <div className="lobby-panel race-track" data-testid="race-track">
      {race.track.map((segment, index) => (
        <div key={index} className={`race-segment segment-${segment.type}`}>
          <span>{SEGMENT_NAMES[segment.type]}</span>
          {race.players
            .filter((player) => Math.floor(player.position) === index)
            .map((player) => (
              <i
                key={player.id}
                className="race-marker"
                title={playerLabel(player)}
                style={{ left: `${(player.position - index) * 100}%`, backgroundColor: playerColor(player.id) }}
              />
            ))}
        </div>
      ))}
      <div className="race-finish-line">終點（第 {race.track.length} 格）</div>
    </div>
  );
}

function RaceBoard({ race, busy, onAction }) {
  const [selected, setSelected] = useState(null);
  const me = race.players.find((p) => !p.isAI);
  const active = race.players.find((p) => p.id === race.activePlayerId);
  const myTurn = active && !active.isAI;
  const affordable = (action) => canAfford(action, me, race.track, race.weather, race.players);
  const execute = () => {
    const action = selected;
    setSelected(null);
    onAction(action);
  };

  return (
    <section className="race-board" data-testid="race-board">
      <div className="lobby-panel race-info">
        <div><small>回合</small><strong data-testid="race-turn">{race.turn}</strong></div>
        <div><small>賽道類型</small><strong>{TRACK_TYPES[race.trackType].name}</strong></div>
        <div><small>天氣</small><strong>{race.weather.name}</strong></div>
        <div><small>當前玩家</small><strong>{active ? playerLabel(active) : '—'}</strong></div>
      </div>
      <div className="race-area">
        <Track race={race} />
        <div className="race-side">
          <div className="lobby-panel race-actions">
            <div className="race-me">
              <strong data-testid="race-me">{me.name} － {me.character.name}</strong>
              <div>位置：<span data-testid="race-position">{me.position.toFixed(1)}</span> / {race.track.length}</div>
              <div>能量：<span data-testid="race-energy">{me.energy.toFixed(0)}</span>%</div>
              <div className={`race-energy energy-${energyLevel(me.energy)}`}><span style={{ width: `${me.energy}%` }} /></div>
            </div>
            {Object.values(PLAYER_ACTIONS).map((action) => (
              <button
                key={action}
                type="button"
                className="race-action"
                aria-pressed={selected === action}
                data-testid={`race-action-${action}`}
                disabled={!myTurn || busy || !affordable(action)}
                onClick={() => setSelected(action)}
              >
                {ACTION_NAMES[action]}
              </button>
            ))}
            <button type="button" className="race-execute" data-testid="race-execute" disabled={!myTurn || busy || !selected} onClick={execute}>
              執行動作
            </button>
          </div>
          <ol className="lobby-panel race-log" data-testid="race-log">
            {race.log.map((entry, index) => <li key={index}>{entry}</li>)}
          </ol>
        </div>
      </div>
    </section>
  );
}

function RaceResults({ race, onAgain }) {
  const won = race.winnerId === race.players.find((p) => !p.isAI)?.id;
  return (
    <section className="lobby-panel race-results" data-testid="race-results">
      <h2 data-testid="race-outcome">{won ? '你贏得這場比賽！' : '比賽結束'}</h2>
      <p>共 {race.turn} 回合</p>
      <table>
        <thead>
          <tr><th>排名</th><th>玩家</th><th>角色類型</th><th>最終位置</th><th>剩餘能量</th></tr>
        </thead>
        <tbody>
          {race.results.map((player, index) => (
            <tr key={player.id} className={player.isAI ? undefined : 'race-results-me'}>
              <td>{index + 1}</td>
              <td>{playerLabel(player)}</td>
              <td>{player.character.name}</td>
              <td>{player.position.toFixed(1)}</td>
              <td>{player.energy.toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="race-primary" data-testid="race-again" onClick={onAgain}>再比一場</button>
    </section>
  );
}

/** 大廳模式的比賽畫面：規則與本機模式相同，但比賽與戰績由服務端決定與保存。 */
export default function LobbyRace() {
  const { status, race, busy, startRace, act } = useLobby();
  const [setupAgain, setSetupAgain] = useState(false);

  if (status !== 'signed-in') return null;
  const start = (setup) => {
    setSetupAgain(false);
    startRace(setup);
  };

  if (!race || (race.finished && setupAgain)) return <RaceSetup onStart={start} busy={busy} />;
  if (race.finished) return <RaceResults race={race} onAgain={() => setSetupAgain(true)} />;
  return <RaceBoard key={race.id} race={race} busy={busy} onAction={act} />;
}