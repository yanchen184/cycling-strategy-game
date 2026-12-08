/**
 * 大廳帳號端對端實測：大廳 Worker（LOBBY_DIR，wrangler dev）＋本機服務端（localServer.mjs）＋實際遊戲頁。
 * 截圖（桌面 1440px 與手機 390px）與 roundtrip.json 寫到 SCREENSHOT_DIR。
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { API_ORIGIN, GAME_BASE, LOBBY_ORIGIN, SCREENSHOT_DIR } from './lobbyTarget.mjs';
import { plannerAction } from '../../scripts/simulate.mjs';

const RUN = Date.now().toString(36);
const PASSWORD = process.env.LOBBY_TEST_PASSWORD ?? `Test-${randomUUID()}`;
const AUD = 'cycling-strategy';
const RACES_PATH = '/api/races';
const ACTIONS_PATH = '/api/races/current/actions';
const MAX_STEPS = 200;
const MAX_RACES_FOR_WIN = 10;
const LOGIN_PAGE = /\/login(\.html)?(\?|$)/;
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const evidence = { run: RUN, lobby: LOBBY_ORIGIN, api: API_ORIGIN, checks: {} };
const { checks } = evidence;

mkdirSync(SCREENSHOT_DIR, { recursive: true });

/** 同一畫面各截一張桌面與手機寬度。 */
async function shot(page, name) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/${name}.png`, fullPage: true });
  await page.setViewportSize(MOBILE);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SCREENSHOT_DIR}/${name}-mobile.png`, fullPage: true });
  await page.setViewportSize(DESKTOP);
}

const account = (page) => page.getByTestId('lobby-account');
const statsText = ({ races, finished, wins, bestTurns }) => `出賽${races}完賽${finished}勝場${wins}最快獲勝回合${bestTurns ?? '—'}`;

/** 在大廳登入頁註冊；大廳只導回同源或已登記的 https 來源，本機遊戲頁不在其中，所以停在大廳首頁，之後自行回到遊戲。 */
async function registerOnLobby(page, user, shotName) {
  await expect(page).toHaveURL(LOGIN_PAGE);
  await page.locator('#tab-register').click();
  const form = page.locator('#form-register');
  await form.locator('input[name=name]').fill(user.name);
  await form.locator('input[name=email]').fill(user.email);
  await form.locator('input[name=password]').fill(PASSWORD);
  if (shotName) await shot(page, shotName);
  await form.locator('button[type=submit]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

async function openLobbyMode(page) {
  await page.goto(`${GAME_BASE}#lobby`);
  await expect(account(page)).not.toHaveAttribute('data-status', 'loading');
}

/** 用遊戲頁瀏覽器的大廳 cookie 讀大廳 API（與 SDK 一樣走 CORS + credentials）。 */
const lobbyGet = (page, path) =>
  page.evaluate(async (url) => {
    const response = await fetch(url, { credentials: 'include' });
    return { status: response.status, body: await response.json() };
  }, `${LOBBY_ORIGIN}${path}`);

async function ticketOf(page, aud = AUD) {
  const { status, body } = await lobbyGet(page, `/api/ticket?aud=${aud}`);
  expect(status).toBe(200);
  return body.ticket;
}

/** 從遊戲頁直接打服務端，Authorization 由測試指定。 */
const apiCall = (page, path, { authorization, method = 'GET', body } = {}) =>
  page.evaluate(
    async ({ url, authorization, method, body }) => {
      const headers = {};
      if (authorization) headers.authorization = authorization;
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    },
    { url: `${API_ORIGIN}${path}`, authorization, method, body },
  );

const bearer = async (page) => `Bearer ${await ticketOf(page)}`;
const me = async (page) => (await apiCall(page, '/api/me', { authorization: await bearer(page) })).body;

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const decodePart = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

function tamperSignature(ticket) {
  const [header, payload, signature] = ticket.split('.');
  const flipped = signature[5] === 'A' ? 'B' : 'A';
  return `${header}.${payload}.${signature.slice(0, 5)}${flipped}${signature.slice(6)}`;
}

function tamperPayload(ticket, changes) {
  const [header, payload, signature] = ticket.split('.');
  return `${header}.${b64url({ ...decodePart(payload), ...changes })}.${signature}`;
}

function unknownKid(ticket) {
  const [header, payload, signature] = ticket.split('.');
  return `${b64url({ ...decodePart(header), kid: 'not-a-lobby-key' })}.${payload}.${signature}`;
}

/** 從畫面做一個動作，等服務端回應並等畫面同步完。 */
async function fromUi(page, path, click) {
  const pending = page.waitForResponse((res) => res.url().endsWith(path) && res.request().method() === 'POST');
  await click();
  const res = await pending;
  const body = await res.json();
  await expect(page.getByText('同步中…')).toHaveCount(0);
  return { status: res.status(), body, request: res.request().postDataJSON() };
}

/** 用模擬報告裡的規劃式 bot 選動作，並確認畫面上這個動作可以按。 */
async function pickAction(page, race) {
  const human = race.players.find((p) => !p.isAI);
  const action = plannerAction(human, race);
  await expect(page.getByTestId(`race-action-${action}`)).toBeEnabled();
  return action;
}

async function act(page, action) {
  await page.getByTestId(`race-action-${action}`).click();
  return fromUi(page, ACTIONS_PATH, () => page.getByTestId('race-execute').click());
}

/** 同一路段的車手標記彼此不重疊、不超出路段、不蓋到路段名稱；回傳檢查過的標記數。 */
async function expectMarkersApart(page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const problems = await page.locator('.race-segment').evaluateAll((segments) => segments.flatMap((segment, index) => {
    const box = segment.getBoundingClientRect();
    const nameRight = segment.querySelector('.race-segment-name').getBoundingClientRect().right;
    const marks = [...segment.querySelectorAll('.race-marker')].map((m) => m.getBoundingClientRect()).sort((a, b) => a.left - b.left);
    return marks.flatMap((m, i) => [
      ...(m.left < box.left - 0.5 || m.right > box.right + 0.5 ? [`路段 ${index + 1} 標記超出`] : []),
      ...(m.left < nameRight - 0.5 ? [`路段 ${index + 1} 標記蓋到名稱`] : []),
      ...(i > 0 && m.left < marks[i - 1].right - 0.5 ? [`路段 ${index + 1} 標記重疊`] : []),
    ]);
  }));
  expect(problems).toEqual([]);
  return page.locator('.race-marker').count();
}

/** 從畫面一路選動作、按執行，直到比賽結束。 */
async function raceToFinish(page, { midShot }) {
  let race = (await me(page)).race;
  const tally = { steps: 0, byAction: {} };
  for (let step = 0; step < MAX_STEPS && !race.finished; step += 1) {
    const action = await pickAction(page, race);
    const result = await act(page, action);
    expect(result.status).toBe(200);
    expect(Object.keys(result.request).sort()).toEqual(['action', 'raceId']);
    race = result.body.race;
    tally.steps += 1;
    tally.byAction[action] = (tally.byAction[action] ?? 0) + 1;
    if (!race.finished) await expectMarkersApart(page);
    if (step === 5 && midShot) {
      await shot(page, midShot);
      await page.setViewportSize(MOBILE);
      checks.markersApartMobile = await expectMarkersApart(page);
      await page.setViewportSize(DESKTOP);
    }
  }
  return { race, tally };
}

test('LOBBY-UI 自行車策略大廳帳號：登入、身分、完整一場、玩家獲勝、一次性票證、錯票、登出', async ({ browser }) => {
  const ming = { name: '阿明', email: `ming-${RUN}@example.test` };
  const mei = { name: '小美', email: `mei-${RUN}@example.test` };

  const contextA = await browser.newContext();
  const page = await contextA.newPage();

  // 1. 本機模式（#local，原玩法）→ 切到大廳帳號 → 未登入 → 大廳註冊 → 回到大廳帳號模式
  await page.goto('#local');
  await expect(page.getByTestId('mode-local')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('開始遊戲')).toBeVisible();
  await shot(page, '01-local-mode');
  await page.getByTestId('mode-lobby').click();
  await expect(account(page)).toHaveAttribute('data-status', 'signed-out');
  await expect(page.getByText('開始遊戲')).toHaveCount(0);
  await expect(page.getByTestId('race-setup')).toHaveCount(0);
  await expect(page).toHaveURL(/#lobby$/);
  await shot(page, '02-lobby-signed-out');
  await page.getByTestId('lobby-login-button').click();
  await registerOnLobby(page, ming, '03-lobby-register');
  await openLobbyMode(page);
  await expect(account(page)).toHaveAttribute('data-status', 'signed-in');
  await expect(page.getByTestId('lobby-player-name')).toHaveValue(ming.name);
  await expect(page.getByTestId('lobby-player-name')).toHaveAttribute('readonly', '');
  await expect(page.getByTestId('lobby-stats')).toHaveText(statsText({ races: 0, finished: 0, wins: 0, bestTurns: null }));
  await expect(page.getByTestId('race-setup')).toBeVisible();
  await shot(page, '04-signed-in-setup');
  const session = await lobbyGet(page, '/api/session');
  checks.login = { lobbySession: session.body.user?.name, playerName: await page.getByTestId('lobby-player-name').inputValue() };

  // 2. 設定比賽（山地賽道、爬坡型、2 位 AI）→ 開賽 → 執行一個動作 → 重新整理後局面一樣（存在服務端）
  await page.getByTestId('setup-track').selectOption('mountain');
  await page.getByTestId('setup-character-CLIMBER').click();
  await page.getByTestId('setup-opponents').selectOption('2');
  await page.getByTestId('setup-opponent-3').selectOption('SPRINTER');
  const started = await fromUi(page, RACES_PATH, () => page.getByTestId('race-start').click());
  expect(started.status).toBe(200);
  expect(started.request).toEqual({ trackType: 'mountain', character: 'CLIMBER', opponents: ['ALL_ROUNDER', 'SPRINTER'] });
  expect(started.body.race.players.map((p) => p.character.id)).toEqual(['CLIMBER', 'ALL_ROUNDER', 'SPRINTER']);
  expect(started.body.race.players[0].name).toBe(ming.name);
  await expect(page.getByTestId('race-board')).toBeVisible();
  await expect(page.getByTestId('lobby-stats')).toHaveText(statsText({ races: 1, finished: 0, wins: 0, bestTurns: null }));
  await shot(page, '05-race-started');
  const firstAction = await act(page, 'CONSERVE');
  expect(firstAction.status).toBe(200);
  expect(firstAction.request).toEqual({ raceId: started.body.race.id, action: 'CONSERVE' });
  expect(firstAction.body.race.turn).toBe(2);
  expect(firstAction.body.race.activePlayerId).toBe(1);
  await expect(page.getByTestId('race-turn')).toHaveText('2');
  const before = await me(page);
  await page.reload();
  await expect(account(page)).toHaveAttribute('data-status', 'signed-in');
  await expect(page.getByTestId('race-board')).toBeVisible();
  await expect(page.getByTestId('race-turn')).toHaveText('2');
  const afterReload = await me(page);
  expect(afterReload.race).toEqual(before.race);
  checks.reloadKeepsRace = {
    raceId: before.race.id,
    turn: afterReload.race.turn,
    weather: afterReload.race.weather.name,
    positions: afterReload.race.players.map((p) => Number(p.position.toFixed(2))),
    same: true,
  };

  // 3. 防作弊：只接受白名單動作與開賽設定；錯誤的請求不改動服務端局面
  const raceId = before.race.id;
  const cheats = {
    unknownAction: await apiCall(page, ACTIONS_PATH, { authorization: await bearer(page), method: 'POST', body: { raceId, action: 'TELEPORT' } }),
    staleRaceId: await apiCall(page, ACTIONS_PATH, { authorization: await bearer(page), method: 'POST', body: { raceId: 'not-this-race', action: 'SPRINT' } }),
    unknownCharacter: await apiCall(page, RACES_PATH, { authorization: await bearer(page), method: 'POST', body: { trackType: 'standard', character: 'GOD', opponents: ['SPRINTER'] } }),
    tooManyOpponents: await apiCall(page, RACES_PATH, {
      authorization: await bearer(page),
      method: 'POST',
      body: { trackType: 'standard', character: 'SPRINTER', opponents: ['SPRINTER', 'SPRINTER', 'SPRINTER', 'SPRINTER'] },
    }),
  };
  expect(cheats.unknownAction).toMatchObject({ status: 400, body: { error: '不支援的動作' } });
  expect(cheats.staleRaceId).toMatchObject({ status: 409, body: { error: '這場比賽已不存在或已被取代' } });
  expect(cheats.unknownCharacter).toMatchObject({ status: 400, body: { error: '車手類型不存在' } });
  expect(cheats.tooManyOpponents).toMatchObject({ status: 400, body: { error: 'AI 對手要 1 到 3 位' } });
  const afterCheats = await me(page);
  expect(afterCheats.race).toEqual(before.race);
  expect(afterCheats.stats).toEqual(before.stats);
  checks.cheats = cheats;

  // 4. 身分權限：另一個大廳帳號拿阿明的比賽 id 送動作被拒；送來的名字不採用；阿明的比賽不變
  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  await pageB.goto(`${GAME_BASE}#lobby`);
  await expect(account(pageB)).toHaveAttribute('data-status', 'signed-out');
  await pageB.getByTestId('lobby-login-button').click();
  await registerOnLobby(pageB, mei);
  await openLobbyMode(pageB);
  await expect(pageB.getByTestId('lobby-player-name')).toHaveValue(mei.name);
  await expect(pageB.getByTestId('race-setup')).toBeVisible();
  const meiAct = await apiCall(pageB, ACTIONS_PATH, { authorization: await bearer(pageB), method: 'POST', body: { raceId, action: 'SPRINT' } });
  const spoofName = await apiCall(pageB, RACES_PATH, {
    authorization: await bearer(pageB),
    method: 'POST',
    body: { trackType: 'city', character: 'SPRINTER', opponents: ['CLIMBER'], name: '阿明', id: raceId },
  });
  expect(meiAct).toMatchObject({ status: 409, body: { error: '這場比賽已不存在或已被取代' } });
  expect(spoofName.status).toBe(200);
  expect(spoofName.body.player.name).toBe(mei.name);
  expect(spoofName.body.race.players[0].name).toBe(mei.name);
  expect(spoofName.body.race.id).not.toBe(raceId);
  expect((await me(page)).race).toEqual(before.race);
  await pageB.reload();
  await expect(pageB.getByTestId('race-me')).toHaveText(`${mei.name} － 短衝型選手`);
  await shot(pageB, '06-other-account');
  checks.identity = {
    otherAccountAction: meiAct,
    nameFromRequestIgnored: spoofName.body.player,
    otherAccountRaceId: spoofName.body.race.id,
    ownerRaceUnchanged: true,
  };

  // 5. 完整一場：從畫面選動作、執行，直到有人抵達終點 → 結果 → 結束後再送動作被拒 → 再比一場
  const finished = await raceToFinish(page, { midShot: '07-race-in-progress' });
  expect(finished.race.finished).toBe(true);
  await expect(page.getByTestId('race-results')).toBeVisible();
  const won = finished.race.winnerId === 1;
  await expect(page.getByTestId('race-outcome')).toHaveText(won ? '你贏得這場比賽！' : '比賽結束');
  const expectedStats = { races: 1, finished: 1, wins: won ? 1 : 0, bestTurns: won ? finished.race.turn : null };
  await expect(page.getByTestId('lobby-stats')).toHaveText(statsText(expectedStats));
  await shot(page, '08-race-results');
  const afterFinish = await me(page);
  expect(afterFinish.stats).toEqual(expectedStats);
  const actAfterFinish = await apiCall(page, ACTIONS_PATH, { authorization: await bearer(page), method: 'POST', body: { raceId, action: 'SPRINT' } });
  expect(actAfterFinish).toMatchObject({ status: 400, body: { error: '比賽已經結束' } });
  await page.getByTestId('race-again').click();
  await expect(page.getByTestId('race-setup')).toBeVisible();
  await shot(page, '09-race-again-setup');
  const firstRaceStats = expectedStats;
  checks.fullRace = {
    raceId,
    tally: finished.tally,
    turns: finished.race.turn,
    winner: finished.race.results[0].name,
    results: finished.race.results.map((p) => ({ name: p.name, character: p.character.id, position: Number(p.position.toFixed(2)), energy: Math.round(p.energy) })),
    stats: afterFinish.stats,
    actionAfterFinish: actAfterFinish,
  };

  // 5b. 玩家獲勝：從畫面一場接一場比，直到阿明贏一場；勝場、最快獲勝回合、結果文字都要對
  const winRuns = [];
  let winRace = won ? finished.race : null;
  let stats = firstRaceStats;
  while (!winRace && winRuns.length < MAX_RACES_FOR_WIN) {
    if (winRuns.length > 0) {
      await page.getByTestId('race-again').click();
      await expect(page.getByTestId('race-setup')).toBeVisible();
    }
    await page.getByTestId('setup-track').selectOption('standard');
    await page.getByTestId('setup-character-SPRINTER').click();
    await page.getByTestId('setup-opponents').selectOption('1');
    await page.getByTestId('setup-opponent-2').selectOption('CLIMBER');
    const start = await fromUi(page, RACES_PATH, () => page.getByTestId('race-start').click());
    expect(start.status).toBe(200);
    expect(start.request).toEqual({ trackType: 'standard', character: 'SPRINTER', opponents: ['CLIMBER'] });
    const run = await raceToFinish(page, {});
    const runWon = run.race.winnerId === 1;
    stats = {
      races: stats.races + 1,
      finished: stats.finished + 1,
      wins: stats.wins + (runWon ? 1 : 0),
      bestTurns: runWon ? Math.min(stats.bestTurns ?? Infinity, run.race.turn) : stats.bestTurns,
    };
    await expect(page.getByTestId('race-results')).toBeVisible();
    await expect(page.getByTestId('race-outcome')).toHaveText(runWon ? '你贏得這場比賽！' : '比賽結束');
    await expect(page.getByTestId('lobby-stats')).toHaveText(statsText(stats));
    winRuns.push({ raceId: run.race.id, turns: run.race.turn, winner: run.race.results[0].name, steps: run.tally.steps });
    if (runWon) winRace = run.race;
  }
  expect(winRace, `${MAX_RACES_FOR_WIN} 場內阿明沒贏過`).not.toBeNull();
  expect(winRace.results[0].name).toBe(ming.name);
  await shot(page, '09b-player-win');
  const afterWin = await me(page);
  expect(afterWin.stats).toEqual(stats);
  expect(afterWin.stats.wins).toBe(1);
  expect(afterWin.stats.bestTurns).toBe(winRace.turn);
  const lastRaceId = afterWin.race.id;
  checks.playerWin = { racesPlayedForWin: winRuns.length, runs: winRuns, winningRaceId: winRace.id, winningTurns: winRace.turn, stats: afterWin.stats };

  // 6. 錯票：重複使用、缺票、亂碼、改簽章、改帳號、別款遊戲的票、未知金鑰都回 401
  const once = await ticketOf(page);
  const firstUse = await apiCall(page, '/api/me', { authorization: `Bearer ${once}` });
  const replay = await apiCall(page, '/api/me', { authorization: `Bearer ${once}` });
  expect(firstUse.status).toBe(200);
  expect(replay).toMatchObject({ status: 401, body: { error: '票證已使用過' } });
  checks.ticketReplay = { jti: decodePart(once.split('.')[1]).jti, firstUse: firstUse.status, replay };
  const good = await ticketOf(page);
  const otherGame = await ticketOf(page, 'reversi');
  const badTickets = {
    missing: await apiCall(page, '/api/me'),
    garbage: await apiCall(page, '/api/me', { authorization: 'Bearer not.a.ticket' }),
    tamperedSignature: await apiCall(page, '/api/me', { authorization: `Bearer ${tamperSignature(good)}` }),
    swappedAccount: await apiCall(page, '/api/me', { authorization: `Bearer ${tamperPayload(good, { sub: 'someone-else', name: '冒名' })}` }),
    otherGame: await apiCall(page, '/api/me', { authorization: `Bearer ${otherGame}` }),
    unknownKey: await apiCall(page, '/api/me', { authorization: `Bearer ${unknownKid(good)}` }),
  };
  expect(badTickets.missing).toMatchObject({ status: 401, body: { error: '缺少大廳票證' } });
  expect(badTickets.garbage).toMatchObject({ status: 401, body: { error: '票證格式錯誤' } });
  expect(badTickets.tamperedSignature).toMatchObject({ status: 401, body: { error: '票證簽章無效' } });
  expect(badTickets.swappedAccount).toMatchObject({ status: 401, body: { error: '票證簽章無效' } });
  expect(badTickets.otherGame).toMatchObject({ status: 401, body: { error: '票證不是給這款遊戲的' } });
  expect(badTickets.unknownKey).toMatchObject({ status: 401, body: { error: '找不到對應的大廳公鑰' } });
  checks.badTickets = badTickets;

  // 畫面上的錯票：攔下對服務端的請求，換成改過簽章的票證
  await page.route(`${API_ORIGIN}/api/**`, (route) => {
    const headers = { ...route.request().headers() };
    if (headers.authorization) headers.authorization = `Bearer ${tamperSignature(headers.authorization.slice(7))}`;
    return route.continue({ headers });
  });
  await page.reload();
  await expect(account(page)).toHaveAttribute('data-status', 'unavailable');
  await expect(page.getByTestId('lobby-error')).toHaveText('票證簽章無效');
  await expect(page.getByTestId('race-setup')).toHaveCount(0);
  await expect(page.getByTestId('race-results')).toHaveCount(0);
  await shot(page, '10-ui-tampered-ticket');
  await page.unroute(`${API_ORIGIN}/api/**`);
  await page.getByTestId('lobby-retry').click();
  await expect(account(page)).toHaveAttribute('data-status', 'signed-in');
  await expect(page.getByTestId('lobby-stats')).toHaveText(statsText(stats));
  checks.uiBadTicket = { shown: '票證簽章無效', retrySignedIn: true };

  // 7. 登出：大廳 session 清除，重新整理仍是未登入，也拿不到票證
  await page.getByTestId('lobby-logout-button').click();
  await expect(account(page)).toHaveAttribute('data-status', 'signed-out');
  await expect(page.getByTestId('race-results')).toHaveCount(0);
  await page.reload();
  await expect(account(page)).toHaveAttribute('data-status', 'signed-out');
  const afterLogout = await lobbyGet(page, '/api/session');
  const ticketAfterLogout = await lobbyGet(page, `/api/ticket?aud=${AUD}`);
  expect(afterLogout.body.user ?? null).toBeNull();
  expect(ticketAfterLogout.status).toBe(401);
  await shot(page, '11-logged-out');
  checks.logout = { session: afterLogout.body, ticketStatus: ticketAfterLogout.status };

  // 8. 再登入：戰績與上一場結果仍在（存在服務端，跟著大廳帳號走）
  await page.getByTestId('lobby-login-button').click();
  await expect(page).toHaveURL(LOGIN_PAGE);
  await page.locator('#form-login input[name=email]').fill(ming.email);
  await page.locator('#form-login input[name=password]').fill(PASSWORD);
  await page.locator('#form-login button[type=submit]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  await openLobbyMode(page);
  await expect(account(page)).toHaveAttribute('data-status', 'signed-in');
  await expect(page.getByTestId('lobby-stats')).toHaveText(statsText(stats));
  await expect(page.getByTestId('race-results')).toBeVisible();
  const relogin = await me(page);
  expect(relogin.race.id).toBe(lastRaceId);
  expect(relogin.stats).toEqual(stats);
  await shot(page, '12-relogin-stats-kept');
  checks.relogin = { stats: relogin.stats, raceId: relogin.race.id };

  // 9. 本機模式仍是原玩法，不連服務端
  await page.getByTestId('mode-local').click();
  await expect(page.getByTestId('mode-local')).toHaveAttribute('aria-current', 'page');
  await expect(account(page)).toHaveCount(0);
  await page.getByText('開始遊戲').click();
  await expect(page.getByText('開始遊戲')).toHaveCount(0);
  await shot(page, '13-local-mode-after');
  checks.localModeAfter = true;

  writeFileSync(`${SCREENSHOT_DIR}/roundtrip.json`, `${JSON.stringify(evidence, null, 2)}\n`);
  await contextA.close();
  await contextB.close();
});
