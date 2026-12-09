import React, { useState } from 'react';
import { PLAYER_ACTIONS, TRACK_TYPES } from '../utils/constants';
import { effectsFor } from '../utils/raceRules';
import { ACTION_NAMES, SEGMENT_NAMES, energyLevel, playerColor, playerLabel, signed } from './raceLabels';

const MARKER_SIZE = 28;
const MARKER_GAP = 30;

/** 路段內標記的 left：依位置定位，與前後標記至少相隔 MARKER_GAP，並留在路段內。 */
function markerLeft(fractions, order) {
  const candidates = fractions
    .slice(0, order + 1)
    .map((fraction, j) => `calc(${(fraction * 100).toFixed(2)}% - ${MARKER_SIZE / 2 - (order - j) * MARKER_GAP}px)`);
  const after = fractions.length - 1 - order;
  return `clamp(${order * MARKER_GAP}px, max(${candidates.join(', ')}), calc(100% - ${MARKER_SIZE + after * MARKER_GAP}px))`;
}

function RiderMarker({ player, left, isMe }) {
  return (
    <i
      className={`race-marker${isMe ? ' race-marker-me' : ''}`}
      title={`${playerLabel(player)}：${player.position.toFixed(1)}`}
      style={{ left, backgroundColor: playerColor(player.id) }}
    >
      {player.id}
    </i>
  );
}

function SegmentMarkers({ riders, index, meId }) {
  const sorted = [...riders].sort((a, b) => a.position - b.position || a.id - b.id);
  const fractions = sorted.map((player) => Math.min(player.position - index, 1));
  return sorted.map((player, order) => (
    <RiderMarker key={player.id} player={player} left={markerLeft(fractions, order)} isMe={player.id === meId} />
  ));
}

function Track({ race, meId }) {
  return (
    <div className="lobby-panel race-track" data-testid="race-track">
      <h3 className="race-panel-title">賽道</h3>
      {race.track.map((segment, index) => (
        <div key={index} className={`race-segment segment-${segment.type}`}>
          <span className="race-segment-name"><b>{index + 1}</b>{SEGMENT_NAMES[segment.type]}</span>
          <div className="race-lane">
            <SegmentMarkers
              riders={race.players.filter((player) => Math.min(Math.floor(player.position), race.track.length - 1) === index)}
              index={index}
              meId={meId}
            />
          </div>
        </div>
      ))}
      <div className="race-finish-line"><span>終點（第 {race.track.length} 格）</span></div>
    </div>
  );
}

function Standings({ race, meId }) {
  const riders = [...race.players].sort((a, b) => b.position - a.position);
  return (
    <div className="lobby-panel race-standings" data-testid="race-standings">
      <h3 className="race-panel-title">車手排名</h3>
      <ol>
        {riders.map((player) => (
          <li
            key={player.id}
            className={[player.id === meId && 'race-standing-me', player.id === race.activePlayerId && 'race-standing-active']
              .filter(Boolean).join(' ') || undefined}
          >
            <i className="race-dot" style={{ backgroundColor: playerColor(player.id) }}>{player.id}</i>
            <strong className="race-standing-name"><span>{playerLabel(player)}</span>{player.id === meId && <em>你</em>}</strong>
            <small className="race-standing-type">{player.character.name}</small>
            <span className="race-standing-position">{player.position.toFixed(1)} 格</span>
            <span className="race-standing-energy"><span className="visually-hidden">能量 </span>{player.energy.toFixed(0)}%</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ActionButton({ action, effect, affordable, selected, disabled, onSelect }) {
  return (
    <button
      type="button"
      className="race-action"
      aria-pressed={selected}
      data-testid={`race-action-${action}`}
      disabled={disabled}
      onClick={onSelect}
    >
      <strong>{ACTION_NAMES[action]}</strong>
      <small>
        {affordable ? `${signed(effect.moveDistance, 1)} 格 · 能量 ${signed(effect.energyChange)}` : '能量不足'}
      </small>
    </button>
  );
}

function turnStatus(busy, myTurn) {
  if (busy) return '送出中…';
  if (myTurn) return '輪到你';
  return 'AI 行動中';
}

/** 大廳模式比賽中的畫面：行動按鈕顯示本路段的前進格數與能量變化，數值來自與服務端相同的規則。 */
export default function LobbyRaceBoard({ race, busy, onAction }) {
  const [selected, setSelected] = useState(null);
  const me = race.players.find((p) => !p.isAI);
  const active = race.players.find((p) => p.id === race.activePlayerId);
  const myTurn = Boolean(active && !active.isAI);
  const effects = Object.fromEntries(Object.values(PLAYER_ACTIONS).map((action) =>
    [action, effectsFor(action, me, race.track, race.weather, race.players)]));
  const affordable = (action) => me.energy + effects[action].energyChange >= 0;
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
        <div><small>當前玩家</small><strong>{active ? playerLabel(active) : '—'}{myTurn && '（你）'}</strong></div>
      </div>
      <div className="race-area">
        <Track race={race} meId={me.id} />
        <div className="race-side">
          <div className="lobby-panel race-me">
            <h3 className="race-panel-title">我的狀態</h3>
            <div className="race-me-head">
              <strong data-testid="race-me">{me.name} － {me.character.name}</strong>
              <p className={`race-status${myTurn && !busy ? ' race-status-go' : ''}`} aria-live="polite" data-testid="race-status">
                {turnStatus(busy, myTurn)}
              </p>
            </div>
            <div className="race-me-numbers">
              <span>位置 <b data-testid="race-position">{me.position.toFixed(1)}</b> / {race.track.length}</span>
              <span className="race-me-energy">
                <span className="race-me-energy-text">能量 <b data-testid="race-energy">{me.energy.toFixed(0)}</b>%</span>
                <span className={`race-energy energy-${energyLevel(me.energy)}`}><span style={{ width: `${me.energy}%` }} /></span>
              </span>
            </div>
          </div>
          <div className="lobby-panel race-actions">
            <h3 className="race-panel-title">選擇行動</h3>
            <div className="race-action-list">
              {Object.values(PLAYER_ACTIONS).map((action) => (
                <ActionButton
                  key={action}
                  action={action}
                  effect={effects[action]}
                  affordable={affordable(action)}
                  selected={selected === action}
                  disabled={!myTurn || busy || !affordable(action)}
                  onSelect={() => setSelected(action)}
                />
              ))}
            </div>
            <button type="button" className="race-execute" data-testid="race-execute" disabled={!myTurn || busy || !selected} onClick={execute}>
              {selected ? `執行「${ACTION_NAMES[selected]}」` : '執行動作'}
            </button>
          </div>
          <Standings race={race} meId={me.id} />
          <div className="lobby-panel race-log-panel">
            <h3 className="race-panel-title">比賽紀錄</h3>
            <ol className="race-log" data-testid="race-log">
              {[...race.log].reverse().map((entry, index) => <li key={race.log.length - index}>{entry}</li>)}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
