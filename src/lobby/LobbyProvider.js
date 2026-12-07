import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  describeError,
  fetchMe,
  goToLobbyLogin,
  LobbyApiError,
  lobbyLogout,
  lobbySession,
  newRace,
  sendAction,
} from './lobbyClient';

const LobbyContext = createContext(null);

/** 大廳模式：比賽存在自行車策略服務端，畫面只送開賽設定與行動名稱，狀態以服務端回應為準。 */
export function LobbyProvider({ children }) {
  const [status, setStatus] = useState('loading');
  const [player, setPlayer] = useState(null);
  const [stats, setStats] = useState(null);
  const [race, setRace] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const raceRef = useRef(null);

  const apply = useCallback((data) => {
    setPlayer(data.player);
    setStats(data.stats);
    setRace(data.race);
    raceRef.current = data.race;
  }, []);

  const clear = useCallback(() => {
    setPlayer(null);
    setStats(null);
    setRace(null);
    raceRef.current = null;
  }, []);

  const load = useCallback(async () => {
    setStatus('loading');
    setError('');
    try {
      const user = await lobbySession();
      if (!user) {
        clear();
        setStatus('signed-out');
        return;
      }
      apply(await fetchMe());
      setStatus('signed-in');
    } catch (err) {
      setError(describeError(err));
      // 大廳本身回 401 代表沒登入；服務端回 401 代表票證被拒，顯示原因並可重試。
      const lobbySignedOut = err?.status === 401 && !(err instanceof LobbyApiError);
      setStatus(lobbySignedOut ? 'signed-out' : 'unavailable');
    }
  }, [apply, clear]);

  useEffect(() => {
    load();
  }, [load]);

  const perform = useCallback(async (request) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      apply(await request());
    } catch (err) {
      setError(describeError(err));
      if (err?.status === 409) {
        try {
          apply(await fetchMe());
        } catch {
          // 重新讀取失敗時保留原畫面，錯誤訊息已顯示。
        }
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [apply]);

  const startRace = useCallback((setup) => perform(() => newRace(setup)), [perform]);
  const act = useCallback((action) => perform(() => sendAction(raceRef.current?.id, action)), [perform]);

  const logout = useCallback(async () => {
    setError('');
    try {
      await lobbyLogout();
      clear();
      setStatus('signed-out');
    } catch (err) {
      setError(describeError(err));
    }
  }, [clear]);

  const login = useCallback(() => {
    goToLobbyLogin().catch((err) => setError(describeError(err)));
  }, []);

  const value = useMemo(
    () => ({ status, player, stats, race, error, busy, login, logout, retry: load, startRace, act }),
    [status, player, stats, race, error, busy, login, logout, load, startRace, act],
  );

  return <LobbyContext.Provider value={value}>{children}</LobbyContext.Provider>;
}

export function useLobby() {
  const context = useContext(LobbyContext);
  if (!context) throw new Error('useLobby must be used within a LobbyProvider');
  return context;
}