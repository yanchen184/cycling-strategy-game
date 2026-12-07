import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import GameShell from './lobby/GameShell';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <GameShell />
  </React.StrictMode>
);