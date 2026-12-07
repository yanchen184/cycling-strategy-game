/**
 * 大廳帳號實測的位置：測試大廳（fakeLobby.mjs）、本機服務端（server/dev/localServer.mjs）、遊戲頁。
 * 大廳 cookie 不帶 Domain，遊戲頁與大廳都在 localhost 才帶得到。
 * 登入頁與 SDK 讀 game-lobby 的 public/，位置用 LOBBY_PUBLIC 覆寫。
 */
export const LOBBY_PORT = 8800;
export const LOBBY_ORIGIN = `http://localhost:${LOBBY_PORT}`;
export const LOBBY_PUBLIC = process.env.LOBBY_PUBLIC || 'C:/Users/user/workspace/game-lobby/public';
export const FAKE_LOBBY_DB = 'node_modules/.cache/lobby-ui/fake-lobby.sqlite';
export const API_PORT = 8797;
export const API_ORIGIN = `http://localhost:${API_PORT}`;
export const GAME_PORT = 3176;
export const GAME_ORIGIN = `http://localhost:${GAME_PORT}`;
export const GAME_BASE = `${GAME_ORIGIN}/cycling-strategy-game/`;
export const SCREENSHOT_DIR = 'docs/screenshots/lobby-sso';
