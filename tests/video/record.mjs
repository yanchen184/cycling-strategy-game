/**
 * 正式環境錄影（VDD）：大廳 https://game.yanchen.app 登入 → 自行車策略卡片 → 新分頁進遊戲 → 打完一場到結算。
 * 帳號名稱與 email 在頁面上遮蓋後才入鏡；events.json 不含帳號資料。
 *
 * 執行：ACCOUNT_FILE=<帳號 JSON> ACCOUNT_KEY=a OUT_DIR=<輸出資料夾> TRACK=standard CHARACTER=SPRINTER node tests/video/record.mjs
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { chooseAiAction } from '../../src/utils/raceRules.js';

const LOBBY = 'https://game.yanchen.app';
const GAME_ORIGIN = 'https://cycling-strategy.yanchen.app';
const GAME_ID = 'cycling-strategy';
const ACTIONS_PATH = '/api/races/current/actions';
const MAX_STEPS = 200;
const VIEWPORT = { width: 1280, height: 720 };

const { ACCOUNT_FILE, ACCOUNT_KEY = 'a', OUT_DIR, TRACK = 'standard', CHARACTER = 'SPRINTER', OPPONENTS = '2' } = process.env;
if (!ACCOUNT_FILE || !OUT_DIR) throw new Error('需要 ACCOUNT_FILE 與 OUT_DIR');
const account = JSON.parse(readFileSync(ACCOUNT_FILE, 'utf8'))[ACCOUNT_KEY];
if (!account?.email) throw new Error(`帳號檔沒有 ${ACCOUNT_KEY}`);
mkdirSync(OUT_DIR, { recursive: true });

const MASK_INIT = ({ name, email }) => {
  const MASK = '玩家●●';
  const install = () => {
    if (!document.head || document.getElementById('__vdd_mask_style')) return;
    const style = document.createElement('style');
    style.id = '__vdd_mask_style';
    style.textContent = `
      #account-button .avatar { color: transparent !important; }
      input[type=email], input[name=email], [data-testid=lobby-player-name] {
        color: transparent !important; caret-color: transparent !important; text-shadow: none !important;
        background-image: repeating-linear-gradient(135deg, #c9ced6 0 6px, #e3e6eb 6px 12px) !important;
      }`;
    document.head.appendChild(style);
  };
  const scrub = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue;
      if (text && (text.includes(name) || text.includes(email))) node.nodeValue = text.split(email).join('●●●').split(name).join(MASK);
    }
  };
  const start = () => {
    install();
    scrub(document.body);
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'characterData') scrub(r.target.parentNode ?? document.body);
        for (const n of r.addedNodes) scrub(n.nodeType === Node.TEXT_NODE ? n.parentNode ?? document.body : n);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
};

const CURSOR_INIT = () => {
  const install = () => {
    if (!document.body || document.getElementById('__demo_cursor')) return;
    const style = document.createElement('style');
    style.textContent = `
      #__demo_cursor { position: fixed; top: 0; left: 0; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%;
        background: rgba(255,64,96,.85); border: 2px solid #fff; box-shadow: 0 2px 10px rgba(0,0,0,.45);
        z-index: 2147483647; pointer-events: none; transition: transform var(--cur-dur, 600ms) cubic-bezier(.25,.8,.3,1); }
      #__demo_ripple { position: fixed; top: 0; left: 0; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%;
        border: 3px solid rgba(255,64,96,.9); z-index: 2147483646; pointer-events: none; opacity: 0; }
      @keyframes __demo_ping { 0% { transform: var(--at) scale(1); opacity: .9 } 100% { transform: var(--at) scale(3.4); opacity: 0 } }`;
    document.head.appendChild(style);
    const dot = document.createElement('div');
    dot.id = '__demo_cursor';
    const pos = window.__cursorPos ?? { x: 640, y: 360 };
    dot.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
    const ripple = document.createElement('div');
    ripple.id = '__demo_ripple';
    document.body.append(dot, ripple);
  };
  window.__cursor = {
    move(x, y, dur) {
      install();
      window.__cursorPos = { x, y };
      const dot = document.getElementById('__demo_cursor');
      dot.style.setProperty('--cur-dur', `${dur}ms`);
      dot.style.transform = `translate(${x}px, ${y}px)`;
    },
    click(x, y) {
      install();
      const ripple = document.getElementById('__demo_ripple');
      ripple.style.setProperty('--at', `translate(${x}px, ${y}px)`);
      ripple.style.animation = 'none';
      void ripple.offsetWidth;
      ripple.style.animation = '__demo_ping 550ms ease-out';
    },
  };
  if (document.body) install();
  else document.addEventListener('DOMContentLoaded', install);
};

const events = [];
const pageStarts = new Map();
const mark = (page, key, detail = {}) => {
  const t = (Date.now() - pageStarts.get(page)) / 1000;
  events.push({ page: page.__label, t: Math.round(t * 1000) / 1000, key, ...detail });
};
const pause = (page, ms) => page.waitForTimeout(ms);

async function glide(page, locator, { dur = 600, settle = 250 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error('目標不在畫面內');
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  await page.evaluate(([px, py, d]) => window.__cursor.move(px, py, d), [x, y, dur]);
  await pause(page, dur + settle);
  return { x, y };
}

async function clickWithCursor(page, locator, opts) {
  const { x, y } = await glide(page, locator, opts);
  await page.evaluate(([px, py]) => window.__cursor.click(px, py), [x, y]);
  await locator.click();
}

async function typeSlow(page, locator, text) {
  await clickWithCursor(page, locator, { dur: 500, settle: 150 });
  await locator.pressSequentially(text, { delay: 35 });
}

async function signIn(page) {
  await clickWithCursor(page, page.locator('#login-link'));
  await page.waitForURL(/\/login(\.html)?/);
  await page.waitForLoadState('networkidle');
  mark(page, 'login-page');
  await pause(page, 600);
  const form = page.locator('#form-login');
  await typeSlow(page, form.locator('input[name=email]'), account.email);
  await typeSlow(page, form.locator('input[name=password]'), account.password);
  await pause(page, 300);
  mark(page, 'login-submit');
  await clickWithCursor(page, form.locator('button[type=submit]'));
  await page.waitForURL((url) => url.origin === LOBBY && !url.pathname.startsWith('/login'));
  await expect(page.locator('#account-name')).toBeVisible();
  await page.waitForLoadState('networkidle');
  mark(page, 'signed-in');
}

async function openGame(context, lobby) {
  const card = lobby.locator(`article.card[data-id="${GAME_ID}"]`);
  await card.scrollIntoViewIfNeeded();
  await pause(lobby, 800);
  mark(lobby, 'card');
  const playLink = card.locator(`a.btn-play[data-game="${GAME_ID}"]`);
  await glide(lobby, playLink);
  await pause(lobby, 500);
  const popupPromise = context.waitForEvent('page');
  await lobby.evaluate(() => {
    const p = window.__cursorPos;
    window.__cursor.click(p.x, p.y);
  });
  await playLink.click();
  mark(lobby, 'open-game');
  const game = await popupPromise;
  await game.waitForLoadState();
  return game;
}

/** 玩家行動用遊戲內建 AI 的判斷挑選，再從畫面上點按鈕送出。 */
const pickAction = (race, me) => chooseAiAction(me, race.track, race.weather, race.players);

async function executeTurn(page, action) {
  await clickWithCursor(page, page.getByTestId(`race-action-${action}`), { dur: 450, settle: 200 });
  await pause(page, 250);
  const pending = page.waitForResponse((res) => res.url() === `${GAME_ORIGIN}${ACTIONS_PATH}` && res.request().method() === 'POST');
  await clickWithCursor(page, page.getByTestId('race-execute'), { dur: 400, settle: 150 });
  const res = await pending;
  expect(res.status()).toBe(200);
  const { race } = await res.json();
  await expect(page.getByText('同步中…')).toHaveCount(0);
  return race;
}

async function setupRace(page) {
  await expect(page.getByTestId('race-setup')).toBeVisible();
  mark(page, 'setup');
  await pause(page, 1200);
  await glide(page, page.getByTestId('setup-track'));
  await page.getByTestId('setup-track').selectOption(TRACK);
  await pause(page, 500);
  await clickWithCursor(page, page.getByTestId(`setup-character-${CHARACTER}`));
  await pause(page, 500);
  await glide(page, page.getByTestId('setup-opponents'));
  await page.getByTestId('setup-opponents').selectOption(OPPONENTS);
  await pause(page, 700);
  mark(page, 'start');
  const pending = page.waitForResponse((res) => res.url() === `${GAME_ORIGIN}/api/races` && res.request().method() === 'POST');
  await clickWithCursor(page, page.getByTestId('race-start'));
  const res = await pending;
  expect(res.status()).toBe(200);
  await expect(page.getByTestId('race-board')).toBeVisible();
  return (await res.json()).race;
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: VIEWPORT, recordVideo: { dir: OUT_DIR, size: VIEWPORT }, locale: 'zh-TW' });
  await context.addInitScript(MASK_INIT, { name: account.name, email: account.email });
  await context.addInitScript(CURSOR_INIT);
  context.on('page', (p) => {
    if (!pageStarts.has(p)) {
      pageStarts.set(p, Date.now());
      p.__label = 'game';
    }
  });
  const lobby = await context.newPage();
  pageStarts.set(lobby, Date.now());
  lobby.__label = 'lobby';
  const summary = { track: TRACK, character: CHARACTER, opponents: Number(OPPONENTS) };
  try {
    await lobby.goto(LOBBY);
    await lobby.waitForLoadState('networkidle');
    mark(lobby, 'lobby');
    await pause(lobby, 1500);
    await signIn(lobby);
    await pause(lobby, 800);
    const game = await openGame(context, lobby);
    await expect(game.getByTestId('lobby-account')).toHaveAttribute('data-status', 'signed-in', { timeout: 20000 });
    if (await game.getByTestId('race-again').isVisible().catch(() => false)) {
      mark(game, 'previous-result');
      await clickWithCursor(game, game.getByTestId('race-again'));
    }
    mark(game, 'game-ready');
    let race = await setupRace(game);
    mark(game, 'race-board', { turn: race.turn ?? 0 });
    await pause(game, 900);
    await game.evaluate(() => window.scrollTo({ top: document.querySelector('[data-testid=race-board]').getBoundingClientRect().top + window.scrollY - 12, behavior: 'smooth' }));
    await pause(game, 1200);
    mark(game, 'board-focused');
    let steps = 0;
    while (!race.finished && steps < MAX_STEPS) {
      const human = race.players.find((p) => !p.isAI);
      const action = pickAction(race, human);
      mark(game, 'turn', { n: steps + 1, action, energy: human.energy, position: human.position });
      race = await executeTurn(game, action);
      steps += 1;
      await pause(game, 1000);
    }
    expect(race.finished).toBe(true);
    await expect(game.getByTestId('race-results')).toBeVisible();
    await game.getByTestId('race-results').scrollIntoViewIfNeeded();
    mark(game, 'results', { won: race.winnerId === 1, turns: steps });
    await pause(game, 5000);
    mark(game, 'end');
    Object.assign(summary, { result: 'pass', turns: steps, won: race.winnerId === 1 });
  } catch (error) {
    summary.result = 'fail';
    summary.error = [account.email, account.password, account.name]
      .reduce((text, secret) => text.split(secret).join('<redacted>'), String(error?.message ?? error))
      .slice(0, 1500);
    process.exitCode = 1;
  } finally {
    const pages = context.pages();
    await context.close();
    for (const p of pages) {
      const path = await p.video()?.path();
      if (path) renameSync(path, join(OUT_DIR, `${p.__label}.webm`));
    }
    writeFileSync(join(OUT_DIR, 'events.json'), `${JSON.stringify({ summary, events }, null, 2)}\n`);
    console.log(JSON.stringify(summary));
    await browser.close();
  }
}

await main();
