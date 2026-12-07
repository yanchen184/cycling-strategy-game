/**
 * 清空大廳本機狀態後，在 LOBBY_DIR 以 wrangler dev 啟動大廳 Worker。
 *   LOBBY_DIR=<game-lobby> node tests/lobby/startLobby.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { LOBBY_DIR, LOBBY_PORT, LOBBY_STATE_DIR } from './lobbyTarget.mjs';

if (!LOBBY_DIR || !existsSync(resolve(LOBBY_DIR, 'wrangler.toml'))) {
  console.error('LOBBY_DIR 要指向含 wrangler.toml、已 npm ci 的 game-lobby 目錄');
  process.exit(1);
}

const stateDir = resolve(LOBBY_STATE_DIR);
rmSync(stateDir, { recursive: true, force: true });

const args = ['wrangler', 'dev', '--port', String(LOBBY_PORT), '--ip', 'localhost', '--local-upstream', `localhost:${LOBBY_PORT}`, '--persist-to', stateDir];
const child = spawn('npx', args, { cwd: LOBBY_DIR, stdio: 'inherit', shell: process.platform === 'win32' });
child.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
