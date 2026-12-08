import React, { useEffect, useState } from 'react';
import { Provider } from 'react-redux';
import App from '../App';
import store from '../store';
import { LobbyProvider } from './LobbyProvider';
import LobbyAccountBar from './LobbyAccountBar';
import LobbyRace from './LobbyRace';
import { CYCLING_API } from './lobbyClient';

const currentMode = () => (CYCLING_API && window.location.hash !== '#local' ? 'lobby' : 'local');

function ModeTabs({ mode }) {
  return (
    <nav className="mode-tabs" aria-label="遊玩模式">
      <a href="#local" data-testid="mode-local" aria-current={mode === 'local' ? 'page' : undefined}>本機遊玩</a>
      <a href="#lobby" data-testid="mode-lobby" aria-current={mode === 'lobby' ? 'page' : undefined}>大廳帳號</a>
    </nav>
  );
}

/** 沒設定 REACT_APP_CYCLING_API 時只有本機模式，畫面與原本相同；有設定時預設大廳帳號模式，`#local` 是本機模式。 */
export default function GameShell() {
  const [mode, setMode] = useState(currentMode);

  useEffect(() => {
    const onHashChange = () => setMode(currentMode());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const tabs = CYCLING_API ? <ModeTabs mode={mode} /> : null;

  if (mode === 'lobby') {
    return (
      <LobbyProvider key="lobby">
        <App headerBar={<>{tabs}<LobbyAccountBar /></>}>
          <LobbyRace />
        </App>
      </LobbyProvider>
    );
  }
  return (
    <Provider store={store} key="local">
      <App toolbar={tabs} />
    </Provider>
  );
}