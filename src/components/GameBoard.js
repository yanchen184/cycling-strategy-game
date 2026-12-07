import React, { useState, useEffect, useRef } from 'react';
import { useSelector, useDispatch, shallowEqual } from 'react-redux';
import styled from 'styled-components';

// Import game constants
import { 
  GAME_STATES, 
  SEGMENT_TYPES, 
  PLAYER_ACTIONS,
  WEATHER_CONDITIONS
} from '../utils/constants';

// Import actions
import { 
  setTrack, 
  setWeather, 
  updatePlayerPosition, 
  incrementTurn, 
  setActivePlayer,
  addGameLog,
  updatePlayer
} from '../store/actions';

// Import utils
import { generateTrack } from '../utils/trackUtils';
import { AI_TURN_DELAY_MS, canAfford, chooseAiAction, effectsFor } from '../utils/raceRules';

const GameContainer = styled.div`
  display: flex;
  flex-direction: column;
  max-width: 1200px;
  margin: 0 auto;
  padding: 20px;
`;

const GameInfo = styled.div`
  background-color: rgba(255, 255, 255, 0.9);
  border-radius: 10px;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
  padding: 15px;
  margin-bottom: 20px;
  display: flex;
  justify-content: space-between;
`;

const InfoItem = styled.div`
  text-align: center;
  padding: 0 15px;
`;

const InfoLabel = styled.div`
  font-size: 0.9rem;
  color: #7f8c8d;
`;

const InfoValue = styled.div`
  font-size: 1.2rem;
  font-weight: bold;
  color: #2c3e50;
`;

const GameAreaContainer = styled.div`
  display: flex;
  gap: 20px;

  @media (max-width: 600px) {
    flex-direction: column-reverse;
  }
`;

const TrackContainer = styled.div`
  flex: 3;
  background-color: rgba(255, 255, 255, 0.9);
  border-radius: 10px;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
  padding: 20px;
  position: relative;
  min-height: 400px;
`;

const LogAndActionsContainer = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 20px;
`;

const GameLog = styled.div`
  background-color: rgba(255, 255, 255, 0.9);
  border-radius: 10px;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
  padding: 15px;
  flex: 1;
  max-height: 300px;
  overflow-y: auto;
`;

const LogEntry = styled.div`
  margin-bottom: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid #ecf0f1;
  font-size: 0.9rem;
  color: #34495e;
`;

const ActionsContainer = styled.div`
  background-color: rgba(255, 255, 255, 0.9);
  border-radius: 10px;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
  padding: 15px;
`;

const ActionButton = styled.button`
  width: 100%;
  padding: 10px;
  margin-bottom: 10px;
  background-color: ${props => props.disabled ? '#ecf0f1' : '#3498db'};
  color: ${props => props.disabled ? '#95a5a6' : 'white'};
  border: none;
  border-radius: 5px;
  font-size: 1rem;
  cursor: ${props => props.disabled ? 'not-allowed' : 'pointer'};
  transition: background-color 0.3s;
  
  &:hover:not(:disabled) {
    background-color: #2980b9;
  }
`;

const PlayerInfo = styled.div`
  margin-bottom: 15px;
  padding-bottom: 10px;
  border-bottom: 1px solid #ecf0f1;
`;

const PlayerName = styled.div`
  font-weight: bold;
  color: #2c3e50;
  margin-bottom: 5px;
`;

const EnergyBar = styled.div`
  height: 10px;
  background-color: #ecf0f1;
  border-radius: 5px;
  margin-top: 5px;
  position: relative;
  
  &::after {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
    width: ${props => props.value}%;
    background-color: ${props => {
      if (props.value > 70) return '#2ecc71';
      if (props.value > 30) return '#f39c12';
      return '#e74c3c';
    }};
    border-radius: 5px;
  }
`;

const TrackSegment = styled.div`
  background-color: ${props => {
    switch (props.type) {
      case SEGMENT_TYPES.FLAT: return '#3498db';
      case SEGMENT_TYPES.UPHILL: return '#e74c3c';
      case SEGMENT_TYPES.DOWNHILL: return '#2ecc71';
      case SEGMENT_TYPES.SHARP_TURN: return '#f39c12';
      case SEGMENT_TYPES.SPRINT: return '#9b59b6';
      default: return '#bdc3c7';
    }
  }};
  height: 30px;
  position: relative;
  margin-bottom: 5px;
  border-radius: 3px;
  
  &::before {
    content: '${props => {
      switch (props.type) {
        case SEGMENT_TYPES.FLAT: return '平路';
        case SEGMENT_TYPES.UPHILL: return '上坡';
        case SEGMENT_TYPES.DOWNHILL: return '下坡';
        case SEGMENT_TYPES.SHARP_TURN: return '急轉彎';
        case SEGMENT_TYPES.SPRINT: return '衝刺點';
        default: return '';
      }
    }}';
    position: absolute;
    left: 10px;
    top: 6px;
    font-size: 0.8rem;
    color: white;
  }
`;

const PlayerMarker = styled.div`
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background-color: ${props => props.color || '#3498db'};
  position: absolute;
  top: 5px;
  left: ${props => props.position}%;
  z-index: 2;
  transition: left 0.5s ease;
`;

const FinishButton = styled.button`
  background-color: #e74c3c;
  color: white;
  padding: 12px 20px;
  border: none;
  border-radius: 5px;
  font-size: 1.1rem;
  cursor: pointer;
  margin-top: 20px;
  transition: background-color 0.3s;
  
  &:hover {
    background-color: #c0392b;
  }
`;

/**
 * Get track type display name
 * @param {string} trackType - Track type ID
 * @returns {string} - Display name
 */
const getTrackDisplayName = (trackType) => {
  switch(trackType) {
    case 'standard': return '標準賽道';
    case 'mountain': return '山地賽道'; 
    case 'city': return '城市賽道';
    default: return '標準賽道';
  }
};

/**
 * Get a color for a player based on their ID
 * @param {number} playerId - Player's ID
 * @returns {string} - CSS color value
 */
const playerLabel = (player) => `玩家 ${player.id}${player.isAI ? '（AI）' : ''}`;

const getPlayerColor = (playerId) => {
  const colors = ['#3498db', '#e74c3c', '#2ecc71', '#f39c12', '#9b59b6'];
  return colors[(playerId - 1) % colors.length];
};

/**
 * GameBoard component - The main game interface
 * @param {Object} props - Component props
 * @param {Function} props.onStateChange - Function to change game state
 * @param {Object} props.gameConfig - Game configuration options
 */
const GameBoard = ({ onStateChange, gameConfig }) => {
  const dispatch = useDispatch();
  
  const { players, track, weather, currentTurn, activePlayerId, gameLog } = useSelector(state => ({
    players: state.players,
    track: state.track,
    weather: state.weather,
    currentTurn: state.currentTurn,
    activePlayerId: state.activePlayerId,
    gameLog: state.gameLog
  }), shallowEqual);
  
  // Local state for UI
  const [selectedAction, setSelectedAction] = useState(null);
  
  // Get current active player
  const activePlayer = players.find(player => player.id === activePlayerId);
  
  const trackType = gameConfig.trackType || 'standard';

  useEffect(() => {
    dispatch(setTrack(generateTrack(trackType)));
    const weatherOptions = Object.values(WEATHER_CONDITIONS);
    dispatch(setWeather(weatherOptions[Math.floor(Math.random() * weatherOptions.length)]));
  }, [dispatch, trackType]);

  useEffect(() => {
    if (players.length > 0 && !activePlayerId) {
      dispatch(setActivePlayer(players[0].id));
    }
  }, [dispatch, players, activePlayerId]);
  
  /**
   * Handle player action selection
   * @param {string} action - Selected action type
   */
  const handleSelectAction = (action) => {
    setSelectedAction(action);
  };
  
  const effects = (action, player) => effectsFor(action, player, track, weather, players);
  const affordable = (action, player) => canAfford(action, player, track, weather, players);

  const executeAction = (action, player) => {
    if (!action || !player || !affordable(action, player)) return;

    const { moveDistance, energyChange } = effects(action, player);
    const newPosition = Math.min(player.position + moveDistance, track.length);
    dispatch(updatePlayerPosition(player.id, newPosition));

    const newEnergy = Math.max(0, Math.min(100, player.energy + energyChange));
    dispatch(updatePlayer(player.id, { energy: newEnergy }));

    const actionName = getActionName(action);
    dispatch(addGameLog(`${playerLabel(player)} 使用了 ${actionName}，移動了 ${moveDistance.toFixed(1)} 格，耐力變化 ${energyChange > 0 ? '+' : ''}${energyChange.toFixed(0)}%`));

    if (newPosition >= track.length) {
      dispatch(addGameLog(`${playerLabel(player)} 到達了終點！`));
      endGame(players.map(p => (
        p.id === player.id ? { ...p, position: newPosition, energy: newEnergy } : p
      )));
    } else {
      moveToNextPlayer();
    }

    setSelectedAction(null);
  };

  const handleExecuteAction = () => executeAction(selectedAction, activePlayer);

  const runAiTurn = () => executeAction(chooseAiAction(activePlayer, track, weather, players), activePlayer);
  const runAiTurnRef = useRef(runAiTurn);
  useEffect(() => {
    runAiTurnRef.current = runAiTurn;
  });

  const aiTurnKey = activePlayer?.isAI && track.length > 0 && weather ? `${currentTurn}-${activePlayer.id}` : null;
  useEffect(() => {
    if (!aiTurnKey) return undefined;
    const timer = setTimeout(() => runAiTurnRef.current(), AI_TURN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [aiTurnKey]);

  /**
   * Move to the next player's turn
   */
  const moveToNextPlayer = () => {
    const currentIndex = players.findIndex(player => player.id === activePlayerId);
    let nextIndex = (currentIndex + 1) % players.length;
    
    // Skip players who have finished
    while (players[nextIndex].position >= track.length && nextIndex !== currentIndex) {
      nextIndex = (nextIndex + 1) % players.length;
    }
    
    // If we're back to the first player, increment turn
    if (nextIndex === 0) {
      dispatch(incrementTurn());
    }
    
    // Set next active player
    dispatch(setActivePlayer(players[nextIndex].id));
  };
  
  /**
   * End the game and transition to results screen
   */
  const endGame = (finalPlayers) => {
    const results = [...finalPlayers].sort((a, b) => b.position - a.position);
    
    // Transition to game over screen with results
    onStateChange(GAME_STATES.GAME_OVER, {
      ...gameConfig,
      results,
      turns: currentTurn
    });
  };
  
  /**
   * Get readable name for action
   * @param {string} actionType - Action type constant
   * @returns {string} - Human-readable action name
   */
  const getActionName = (actionType) => {
    switch (actionType) {
      case PLAYER_ACTIONS.SPRINT: return '短衝';
      case PLAYER_ACTIONS.CONSERVE: return '保存體力';
      case PLAYER_ACTIONS.DRAFT: return '借力';
      case PLAYER_ACTIONS.ATTACK: return '攻擊';
      case PLAYER_ACTIONS.RECOVER: return '恢復';
      default: return '未知動作';
    }
  };
  
  /**
   * Force end the game (for debugging or if stuck)
   */
  const handleForceEndGame = () => {
    endGame(players);
  };
  
  // If track or players are not initialized, show loading
  if (track.length === 0 || players.length === 0) {
    return (
      <GameContainer>
        <div>正在載入賽道...</div>
      </GameContainer>
    );
  }
  
  return (
    <GameContainer>
      <GameInfo>
        <InfoItem>
          <InfoLabel>回合</InfoLabel>
          <InfoValue>{currentTurn}</InfoValue>
        </InfoItem>
        
        <InfoItem>
          <InfoLabel>賽道類型</InfoLabel>
          <InfoValue>{getTrackDisplayName(gameConfig.trackType)}</InfoValue>
        </InfoItem>
        
        <InfoItem>
          <InfoLabel>天氣</InfoLabel>
          <InfoValue>{weather?.name || '未知'}</InfoValue>
        </InfoItem>
        
        <InfoItem>
          <InfoLabel>當前玩家</InfoLabel>
          <InfoValue>{activePlayer ? playerLabel(activePlayer) : '未知'}</InfoValue>
        </InfoItem>
      </GameInfo>
      
      <GameAreaContainer>
        <TrackContainer>
          {/* Visual representation of the track */}
          {track.map((segment, index) => (
            <TrackSegment key={index} type={segment.type}>
              {/* Player markers */}
              {players.map(player => {
                const segmentIndex = Math.floor(player.position);
                if (segmentIndex === index) {
                  // Calculate position within this segment (0-100%)
                  const segmentPosition = (player.position - segmentIndex) * 100;
                  return (
                    <PlayerMarker 
                      key={player.id}
                      color={getPlayerColor(player.id)}
                      position={segmentPosition}
                    />
                  );
                }
                return null;
              })}
            </TrackSegment>
          ))}
          
          <FinishButton onClick={handleForceEndGame}>
            強制結束比賽
          </FinishButton>
        </TrackContainer>
        
        <LogAndActionsContainer>
          <GameLog>
            {gameLog.map((entry, index) => (
              <LogEntry key={index}>{entry}</LogEntry>
            ))}
          </GameLog>
          
          <ActionsContainer>
            {activePlayer && (
              <>
                <PlayerInfo>
                  <PlayerName>{playerLabel(activePlayer)} - {activePlayer.character.name}</PlayerName>
                  <div>位置: {activePlayer.position.toFixed(1)} / {track.length}</div>
                  <div>
                    能量: {activePlayer.energy.toFixed(0)}%
                    <EnergyBar value={activePlayer.energy} />
                  </div>
                </PlayerInfo>
                
                {activePlayer.isAI ? (
                  <div>AI 思考中…</div>
                ) : (
                  <div>
                    {Object.values(PLAYER_ACTIONS).map(action => (
                      <ActionButton 
                        key={action}
                        onClick={() => handleSelectAction(action)}
                        disabled={activePlayer.position >= track.length || !affordable(action, activePlayer)}
                        style={{ backgroundColor: selectedAction === action ? '#2980b9' : undefined }}
                      >
                        {getActionName(action)}
                      </ActionButton>
                    ))}
                    
                    <ActionButton 
                      onClick={handleExecuteAction}
                      disabled={!selectedAction || activePlayer.position >= track.length}
                      style={{ backgroundColor: '#e67e22' }}
                    >
                      執行動作
                    </ActionButton>
                  </div>
                )}
              </>
            )}
          </ActionsContainer>
        </LogAndActionsContainer>
      </GameAreaContainer>
    </GameContainer>
  );
};

export default GameBoard;