import { defineConfig } from '@playwright/test';
import { API_ORIGIN, API_PORT, GAME_BASE, GAME_ORIGIN, GAME_PORT, LOBBY_ORIGIN } from './lobbyTarget.mjs';

export default defineConfig({
  testDir: '.',
  testMatch: '*.ui.mjs',
  timeout: 1_800_000,
  workers: 1,
  reporter: 'list',
  outputDir: '../../node_modules/.cache/lobby-ui/results',
  use: {
    baseURL: GAME_BASE,
    actionTimeout: 30_000,
    viewport: { width: 1280, height: 900 },
    locale: 'zh-TW',
  },
  webServer: [
    {
      command: 'node tests/lobby/startLobby.mjs',
      cwd: '../..',
      url: `${LOBBY_ORIGIN}/api/session`,
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: `node server/dev/localServer.mjs ${API_PORT} ${LOBBY_ORIGIN} ${GAME_ORIGIN}`,
      cwd: '../..',
      url: `${API_ORIGIN}/api/me`,
      reuseExistingServer: false,
    },
    {
      command: 'npx react-scripts start',
      cwd: '../..',
      url: GAME_BASE,
      timeout: 240_000,
      reuseExistingServer: false,
      env: {
        BROWSER: 'none',
        PORT: String(GAME_PORT),
        REACT_APP_LOBBY_ORIGIN: LOBBY_ORIGIN,
        REACT_APP_CYCLING_API: API_ORIGIN,
      },
    },
  ],
});
