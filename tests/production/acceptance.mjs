/**
 * 正式環境驗收：大廳 https://game.yanchen.app → 登入 → 自行車策略卡片 → 大廳帳號身分 → 完整一場 → 登出。
 * 卡片是「可遊玩」時點卡片的「開始遊戲」進入；「整備中」時卡片沒有遊戲連結，改開 GAME_URL，並記在 evidence.entry。
 *
 * 執行：ACCOUNT_FILE=<帳號 JSON 路徑> STAGE=<截圖子目錄> node tests/production/acceptance.mjs
 * ACCOUNT_FILE 不存在時註冊新帳號並寫入（含密碼，放在 repo 外）；存在時用它登入。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { chromium, expect } from '@playwright/test';

const LOBBY = 'https://game.yanchen.app';
const GAME_ORIGIN = 'https://cycling-strategy.yanchen.app';
const GAME_URL = `${GAME_ORIGIN}/`;
const GAME_ID = 'cycling-strategy';
const ACTIONS_PATH = '/api/races/current/actions';
const RACES_PATH = '/api/races';
const ACTION_ORDER = ['SPRINT', 'ATTACK', 'DRAFT', 'CONSERVE', 'RECOVER'];
const SPRINT_MIN_ENERGY = 45;
const MAX_STEPS = 200;
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const SHORT_DESKTOP = { width: 1280, height: 720 };

const ACCOUNT_FILE = process.env.ACCOUNT_FILE;
const STAGE = process.env.STAGE ?? 'run';
if (!ACCOUNT_FILE) throw new Error('需要 ACCOUNT_FILE');
const DIR = `docs/screenshots/production/${STAGE}`;
mkdirSync(DIR, { recursive: true });

const evidence = { stage: STAGE, startedAt: new Date().toISOString(), checks: {} };
const shots = [];

const redacted = { texts: [] };

function redactMask(page) {
  return [
    ...redacted.texts.map((text) => page.getByText(text)),
    page.locator('#account-name, input[name=name], input[name=email]'),
    page.getByTestId('lobby-player-name'),
  ];
}

async function capture(page, path) {
  await page.screenshot({ path, fullPage: true, mask: redactMask(page), maskColor: '#9ca3af' });
}

async function shot(page, name) {
  await page.setViewportSize(DESKTOP);
  await page.waitForTimeout(500);
  await capture(page, `${DIR}/${name}-1440.png`);
  await page.setViewportSize(MOBILE);
  await page.waitForTimeout(500);
  await capture(page, `${DIR}/${name}-390.png`);
  await page.setViewportSize(DESKTOP);
  shots.push(`${DIR}/${name}-1440.png`, `${DIR}/${name}-390.png`);
}

function loadAccount() {
  if (existsSync(ACCOUNT_FILE)) return { ...JSON.parse(readFileSync(ACCOUNT_FILE, 'utf8')), isNew: false };
  const run = Date.now().toString(36);
  const account = { name: `驗收-${run}`, email: `accept-${run}@example.test`, password: randomBytes(12).toString('base64url') };
  writeFileSync(ACCOUNT_FILE, JSON.stringify(account));
  return { ...account, isNew: true };
}

async function signIn(page, account) {
  await page.locator('#login-link').click();
  await page.waitForURL(/\/login(\.html)?/);
  if (account.isNew) {
    await page.locator('#tab-register').click();
    const form = page.locator('#form-register');
    await form.locator('input[name=name]').fill(account.name);
    await form.locator('input[name=email]').fill(account.email);
    await form.locator('input[name=password]').fill(account.password);
    await form.locator('button[type=submit]').click();
  } else {
    const form = page.locator('#form-login');
    await form.locator('input[name=email]').fill(account.email);
    await form.locator('input[name=password]').fill(account.password);
    await form.locator('button[type=submit]').click();
  }
  await page.waitForURL((url) => url.origin === LOBBY && !url.pathname.startsWith('/login'));
  await expect(page.locator('#account-name')).toHaveText(account.name);
}

async function openGame(context, lobbyPage) {
  const card = lobbyPage.locator(`article.card[data-id="${GAME_ID}"]`);
  await card.scrollIntoViewIfNeeded();
  const status = (await card.locator('.status').innerText()).trim();
  const playLink = card.locator(`a.btn-play[data-game="${GAME_ID}"]`);
  evidence.checks.card = { status, hasPlayLink: (await playLink.count()) === 1 };
  await shot(lobbyPage, '02-lobby-card');
  if (evidence.checks.card.hasPlayLink) {
    evidence.checks.card.href = await playLink.getAttribute('href');
    const [popup] = await Promise.all([context.waitForEvent('page'), playLink.click()]);
    evidence.entry = 'card';
    await popup.waitForLoadState();
    return popup;
  }
  evidence.entry = 'direct-url（卡片整備中，沒有遊戲連結）';
  const page = await context.newPage();
  await page.goto(GAME_URL);
  return page;
}

/**
 * 版面：1280×720 不用捲動就看得到 `mustFit` 的每個元素底邊；390 寬沒有橫向捲動，`mustContain` 的子元素不超出父元素右緣，`mustShowFull` 的文字沒有被省略。
 */
async function checkLayout(page, name, { mustFit, mustContain, mustShowFull = [] }) {
  const measure = (selectors) => page.evaluate(({ fit, contain, full }) => {
    const box = (sel) => document.querySelector(sel)?.getBoundingClientRect();
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
      bottoms: Object.fromEntries(fit.map((sel) => [sel, Math.round((box(sel)?.bottom ?? Infinity) + window.scrollY)])),
      rightEdgeGap: contain.map(([child, parent]) => ({ child, parent, by: Math.round((box(child)?.right ?? 0) - (box(parent)?.right ?? 0)) })),
      truncated: full.flatMap((sel) => [...document.querySelectorAll(sel)].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)),
    };
  }, selectors);
  await page.setViewportSize(SHORT_DESKTOP);
  await page.waitForTimeout(300);
  const short = await measure({ fit: mustFit, contain: [], full: [] });
  await page.setViewportSize(MOBILE);
  await page.waitForTimeout(300);
  const mobile = await measure({ fit: [], contain: mustContain, full: mustShowFull });
  await page.setViewportSize(DESKTOP);
  for (const [sel, bottom] of Object.entries(short.bottoms)) expect(bottom, `${name} 1280×720：${sel} 超出第一屏`).toBeLessThanOrEqual(short.viewport.height);
  expect(mobile.scrollWidth, `${name} 390：有橫向捲動`).toBeLessThanOrEqual(mobile.viewport.width);
  for (const { child, parent, by } of mobile.rightEdgeGap) expect(by, `${name} 390：${child} 超出 ${parent}`).toBeLessThanOrEqual(0);
  expect(mobile.truncated, `${name} 390：文字被省略`).toEqual([]);
  evidence.checks.layout = { ...evidence.checks.layout, [name]: { short, mobile } };
}

async function fromUi(page, path, click) {
  const pending = page.waitForResponse((res) => res.url() === `${GAME_ORIGIN}${path}` && res.request().method() === 'POST');
  await click();
  const res = await pending;
  const body = await res.json();
  await expect(page.getByText('同步中…')).toHaveCount(0);
  return { status: res.status(), body };
}

async function pickAction(page, energy) {
  for (const action of ACTION_ORDER) {
    if ((action === 'SPRINT' || action === 'ATTACK') && energy < SPRINT_MIN_ENERGY) continue;
    if (await page.getByTestId(`race-action-${action}`).isEnabled()) return action;
  }
  return 'RECOVER';
}

async function playFullRace(page, account) {
  await page.getByTestId('setup-track').selectOption('standard');
  await page.getByTestId('setup-character-SPRINTER').click();
  await page.getByTestId('setup-opponents').selectOption('2');
  const started = await fromUi(page, RACES_PATH, () => page.getByTestId('race-start').click());
  expect(started.status).toBe(200);
  expect(started.body.race.players[0].name).toBe(account.name);
  await expect(page.getByTestId('race-board')).toBeVisible();
  await expect(page.getByTestId('race-me')).toContainText(account.name);
  await shot(page, '04-race-started');
  let { race } = started.body;
  const tally = {};
  let steps = 0;
  while (!race.finished && steps < MAX_STEPS) {
    const human = race.players.find((p) => !p.isAI);
    const action = await pickAction(page, human.energy);
    await page.getByTestId(`race-action-${action}`).click();
    const result = await fromUi(page, ACTIONS_PATH, () => page.getByTestId('race-execute').click());
    expect(result.status).toBe(200);
    race = result.body.race;
    tally[action] = (tally[action] ?? 0) + 1;
    steps += 1;
    if (steps === 6) {
      await shot(page, '05-race-in-progress');
      await checkLayout(page, 'race', {
        mustFit: ['.race-finish-line', '.race-actions', '.race-standings', '.race-log-panel'],
        mustContain: [['.race-info div:last-child', '.race-info']],
      });
    }
  }
  expect(race.finished).toBe(true);
  await expect(page.getByTestId('race-results')).toBeVisible();
  const won = race.winnerId === 1;
  await expect(page.getByTestId('race-outcome')).toHaveText(won ? '你贏得這場比賽！' : '比賽結束');
  await shot(page, '06-race-results');
  await checkLayout(page, 'results', {
    mustFit: ['.race-results-actions'],
    mustContain: [['.race-results table', '.race-results']],
    mustShowFull: ['.race-results tbody tr:not(.race-results-me) .race-rider strong'],
  });
  return {
    raceId: race.id,
    steps,
    tally,
    turns: race.turn,
    won,
    results: race.results.map((p) => ({ name: p.isAI ? p.name : '<玩家>', isAI: p.isAI, character: p.character.id, position: Number(p.position.toFixed(2)) })),
    stats: (await page.getByTestId('lobby-stats').innerText()).replace(/\s+/g, ''),
  };
}

const lobbySession = (page) =>
  page.evaluate(async (url) => (await fetch(url, { credentials: 'include' })).json(), `${LOBBY}/api/session`);

async function main() {
  const account = loadAccount();
  redacted.texts = [account.name, account.email];
  evidence.account = { registeredThisRun: account.isNew };
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: DESKTOP });
  try {
    const lobby = await context.newPage();
    await lobby.goto(LOBBY);
    await expect(lobby.locator('#grid article.card').first()).toBeVisible();
    await shot(lobby, '01-lobby-home');
    await signIn(lobby, account);
    evidence.checks.lobbyLogin = { accountNameMatches: (await lobby.locator('#account-name').innerText()) === account.name };

    const game = await openGame(context, lobby);
    expect(new URL(game.url()).origin).toBe(GAME_ORIGIN);
    const accountBox = game.getByTestId('lobby-account');
    await expect(accountBox).toHaveAttribute('data-status', 'signed-in', { timeout: 20000 });
    await expect(game.getByTestId('lobby-player-name')).toHaveValue(account.name);
    const setup = game.getByTestId('race-setup');
    const again = game.getByTestId('race-again');
    await expect(setup.or(again)).toBeVisible();
    const resumedFinishedRace = await again.isVisible();
    if (resumedFinishedRace) {
      await shot(game, '03a-game-previous-result');
      await again.click();
    }
    await expect(setup).toBeVisible();
    evidence.checks.identity = {
      resumedFinishedRace,
      gameUrl: game.url(),
      playerNameMatches: (await game.getByTestId('lobby-player-name').inputValue()) === account.name,
      readonly: (await game.getByTestId('lobby-player-name').getAttribute('readonly')) !== null,
      statsBefore: (await game.getByTestId('lobby-stats').innerText()).replace(/\s+/g, ''),
    };
    await shot(game, '03-game-signed-in');

    evidence.checks.fullRace = await playFullRace(game, account);

    await game.getByTestId('lobby-logout-button').click();
    await expect(accountBox).toHaveAttribute('data-status', 'signed-out');
    await game.reload();
    await expect(game.getByTestId('lobby-account')).toHaveAttribute('data-status', 'signed-out');
    const session = await lobbySession(game);
    expect(session.user ?? null).toBeNull();
    await shot(game, '07-game-logged-out');
    await lobby.reload();
    await expect(lobby.locator('#login-link')).toBeVisible();
    await shot(lobby, '08-lobby-logged-out');
    evidence.checks.logout = { gameStatus: 'signed-out', lobbySessionUser: session.user ?? null, lobbyShowsLogin: true };
    evidence.result = 'pass';
  } catch (error) {
    evidence.result = 'fail';
    evidence.error = String(error?.message ?? error).slice(0, 2000);
    for (const page of context.pages()) {
      await capture(page, `${DIR}/zz-failure-${context.pages().indexOf(page)}.png`).catch(() => {});
    }
    process.exitCode = 1;
  } finally {
    evidence.finishedAt = new Date().toISOString();
    evidence.screenshots = shots;
    writeFileSync(`${DIR}/evidence.json`, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(JSON.stringify(evidence, null, 2));
    await browser.close();
  }
}

await main();
