import React, { useState } from 'react';
import { useLobby } from './LobbyProvider';
import { LOBBY_ORIGIN } from './lobbyClient';
import { CHARACTER_TYPES, TRACK_TYPES } from '../utils/constants';
import LobbyRaceBoard from './LobbyRaceBoard';
import { playerLabel } from './raceLabels';
import './LobbyRace.css';

const MAX_OPPONENTS = 3;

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

function finishText(player, trackLength) {
  if (player.finishMargin !== undefined) return `過線 +${player.finishMargin.toFixed(1)}`;
  return `${player.position.toFixed(1)} / ${trackLength}`;
}

function RaceResults({ race, onAgain }) {
  const won = race.winnerId === race.players.find((p) => !p.isAI)?.id;
  return (
    <section className="lobby-panel race-results" data-testid="race-results">
      <h2 data-testid="race-outcome">{won ? '你贏得這場比賽！' : '比賽結束'}</h2>
      <p className="race-results-summary">共 {race.turn} 回合 · {TRACK_TYPES[race.trackType].name} · {race.weather.name}</p>
      <table>
        <thead>
          <tr><th>名次</th><th>車手</th><th>終點 / 位置</th><th>能量</th></tr>
        </thead>
        <tbody>
          {race.results.map((player, index) => (
            <tr key={player.id} className={player.isAI ? undefined : 'race-results-me'}>
              <td className="race-rank">{index + 1}</td>
              <td>
                <strong>{playerLabel(player)}</strong>
                <small>{player.character.name}</small>
              </td>
              <td>{finishText(player, race.track.length)}</td>
              <td>{player.energy.toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="race-results-actions">
        <a className="race-secondary" data-testid="race-to-lobby" href={LOBBY_ORIGIN}>回到大廳</a>
        <button type="button" className="race-primary" data-testid="race-again" onClick={onAgain}>再比一場</button>
      </div>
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
  return <LobbyRaceBoard key={race.id} race={race} busy={busy} onAction={act} />;
}
