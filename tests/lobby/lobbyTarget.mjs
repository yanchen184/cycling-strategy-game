/**
 * 大廳帳號實測的位置：大廳 Worker（game-lobby 原始碼以 wrangler dev 執行）、本機服務端（server/dev/localServer.mjs）、遊戲頁。
 * 大廳 cookie 只在 yanchen.app 帶 Domain，本機不帶，遊戲頁與大廳都在 localhost 才帶得到。
 * LOBBY_DIR 指向已 npm ci 的 game-lobby 目錄。
 */
export const LOBBY_PORT = 8800;
export const LOBBY_ORIGIN = `http://localhost:${LOBBY_PORT}`;
export const LOBBY_DIR = process.env.LOBBY_DIR;
export const LOBBY_STATE_DIR = 'node_modules/.cache/lobby-ui/lobby-state';
export const API_PORT = 8797;
export const API_ORIGIN = `http://localhost:${API_PORT}`;
export const GAME_PORT = 3176;
export const GAME_ORIGIN = `http://localhost:${GAME_PORT}`;
export const GAME_BASE = `${GAME_ORIGIN}/cycling-strategy-game/`;
export const SCREENSHOT_DIR = 'docs/screenshots/lobby-sso';
