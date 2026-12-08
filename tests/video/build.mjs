// Cuts a recorded take (lobby.webm + game.webm + events.json from record.mjs) into a captioned mp4.
// Usage: node tests/video/build.mjs <takeDir> <acceptance|promo> <out.mp4>
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const [takeDir, mode, outFile] = process.argv.slice(2);
if (!takeDir || !['acceptance', 'promo'].includes(mode) || !outFile) {
  console.error('usage: node tests/video/build.mjs <takeDir> <acceptance|promo> <out.mp4>');
  process.exit(2);
}

const { summary, events } = JSON.parse(readFileSync(path.join(takeDir, 'events.json'), 'utf8'));
const FPS = 30;
const ACTION_LABEL = { SPRINT: '短衝', CONSERVE: '保存體力', DRAFT: '借力', ATTACK: '攻擊', RECOVER: '恢復' };
const TRACK_LABEL = { standard: '標準賽道', mountain: '山地賽道', city: '城市賽道' };
const CHARACTER_LABEL = { SPRINTER: '短衝型選手', CLIMBER: '爬坡型選手', ALL_ROUNDER: '全能型選手', TIME_TRIALIST: '計時賽專家' };

const ev = (page, key) => {
  const found = events.find((e) => e.page === page && e.key === key);
  if (!found) throw new Error(`missing event ${page}/${key}`);
  return found.t;
};
// record.mjs marks screen changes after the element settles; snap them to the actual scene cut in the source video.
const sceneCuts = (file) => {
  const run = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', "select='gt(scene,0.08)',metadata=print:file=-", '-an', '-f', 'null', '-'], { encoding: 'utf8' });
  return [...run.stdout.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Number(m[1]));
};
const cuts = { lobby: sceneCuts(path.join(takeDir, 'lobby.webm')), game: sceneCuts(path.join(takeDir, 'game.webm')) };
const screen = (page, key) => {
  const t = ev(page, key);
  const near = cuts[page].filter((c) => c >= t - 1.5 && c <= t + 0.3);
  return near.length ? Math.max(...near) : t;
};
const has = (page, key) => events.some((e) => e.page === page && e.key === key);
const turns = events.filter((e) => e.page === 'game' && e.key === 'turn');

// A segment is a slice [from, to] of one source played at `speed`; cards are solid frames for title text.
function buildPlan() {
  const setupText = `比賽設定：${TRACK_LABEL[summary.track]}、${CHARACTER_LABEL[summary.character]}、${summary.opponents} 位 AI 對手`;
  if (mode === 'acceptance') {
    const lobbyFrom = ev('lobby', 'lobby');
    const lobbyTo = ev('lobby', 'open-game') + 0.6;
    const gameTo = ev('game', 'end');
    const lobbyCaps = [
      [ev('lobby', 'lobby'), screen('lobby', 'login-page'), '① 從 game.yanchen.app 遊戲王大廳開始'],
      [screen('lobby', 'login-page'), screen('lobby', 'signed-in'), '② 用大廳帳號登入（帳號欄位已遮蓋）'],
      [screen('lobby', 'signed-in'), ev('lobby', 'card'), '③ 登入完成，回到大廳'],
      [ev('lobby', 'card'), lobbyTo, '④ 點「自行車策略」卡片 → 開啟遊戲'],
    ];
    const gameCaps = [
      [0, ev('game', 'setup'), has('game', 'previous-result')
        ? '⑤ 新分頁自動帶入大廳身分（關掉上一場結算）'
        : '⑤ 新分頁自動帶入大廳身分'],
      [ev('game', 'setup'), screen('game', 'race-board'), `⑥ ${setupText}`],
      [screen('game', 'race-board'), ev('game', 'board-focused'), '⑦ 開始比賽：本模式為 1 位玩家對 AI'],
      ...turns.map((e, i) => [e.t, turns[i + 1]?.t ?? screen('game', 'results'),
        `第 ${e.n} 回合 · 選「${ACTION_LABEL[e.action]}」再按執行`]),
      [screen('game', 'results'), gameTo, '⑧ 抵達終點，顯示結算名次'],
    ];
    return [
      { src: 'lobby', from: lobbyFrom, to: lobbyTo, speed: 1, caps: lobbyCaps },
      { src: 'game', from: 0, to: gameTo, speed: 1, caps: gameCaps },
    ];
  }
  const race = { from: ev('game', 'board-focused'), to: screen('game', 'results') };
  const raceSpeed = Math.max(1, (race.to - race.from) / 36);
  const speedNote = raceSpeed > 1.05 ? `（${raceSpeed.toFixed(1)} 倍速）` : '';
  const pick = (action) => turns.find((e) => e.action === action);
  const firstOf = ['SPRINT', 'DRAFT', 'RECOVER', 'CONSERVE', 'ATTACK']
    .map(pick).filter(Boolean).sort((a, b) => a.t - b.t);
  const TIP = {
    SPRINT: '短衝：一口氣往前，能量消耗大',
    DRAFT: '借力：緊跟前車，走得更遠又更省力',
    RECOVER: '恢復：慢下來把能量補回來',
    CONSERVE: '保存體力：穩穩前進、少耗能',
    ATTACK: '攻擊：硬拚前進，爬坡型選手上坡更強',
  };
  const raceCaps = firstOf.map((e, i) => [e.t, Math.min(firstOf[i + 1]?.t ?? race.to, e.t + 9), `${TIP[e.action]}${speedNote}`]);
  return [
    { card: 3.2, title: '自行車策略', sub: '每回合一個決定：衝、跟、還是留體力' },
    { src: 'lobby', from: ev('lobby', 'card') - 1.2, to: ev('lobby', 'open-game') + 0.6, speed: 1,
      caps: [[ev('lobby', 'card') - 1.2, ev('lobby', 'open-game') + 0.6, '從遊戲王大廳一鍵開局']] },
    { src: 'game', from: ev('game', 'setup'), to: ev('game', 'start') + 1.0, speed: 1,
      caps: [[ev('game', 'setup'), ev('game', 'start') + 1.0, setupText]] },
    { src: 'game', from: race.from, to: race.to, speed: raceSpeed, caps: raceCaps },
    { src: 'game', from: race.to, to: ev('game', 'end'), speed: 1,
      caps: [[race.to, ev('game', 'end'), '衝過終點，看誰的策略最好']] },
    { card: 3.5, title: '現在就來騎一場', sub: 'game.yanchen.app → 自行車策略' },
  ];
}

const ts = (s) => {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const sec = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};

const plan = buildPlan();
const dialogues = [];
const filters = [];
const labels = [];
let offset = 0;
plan.forEach((seg, i) => {
  if (seg.card) {
    filters.push(`color=c=0x16202c:s=1280x720:r=${FPS}:d=${seg.card},format=yuv420p,setsar=1[v${i}]`);
    dialogues.push(`Dialogue: 0,${ts(offset + 0.2)},${ts(offset + seg.card)},Title,,0,0,0,,{\\fad(300,200)}${seg.title}`);
    dialogues.push(`Dialogue: 0,${ts(offset + 0.5)},${ts(offset + seg.card)},Sub,,0,0,0,,{\\fad(300,200)}${seg.sub}`);
    offset += seg.card;
  } else {
    const input = seg.src === 'lobby' ? 0 : 1;
    filters.push(`[${input}:v]trim=start=${seg.from}:end=${seg.to},setpts=(PTS-STARTPTS)/${seg.speed},fps=${FPS},scale=1280:720,format=yuv420p,setsar=1[v${i}]`);
    for (const [a, b, text] of seg.caps) {
      const start = offset + (Math.max(a, seg.from) - seg.from) / seg.speed;
      const end = offset + (Math.min(b, seg.to) - seg.from) / seg.speed;
      if (end - start > 0.3) dialogues.push(`Dialogue: 0,${ts(start)},${ts(end)},Cap,,0,0,0,,${text}`);
    }
    offset += (seg.to - seg.from) / seg.speed;
  }
  labels.push(`[v${i}]`);
});

const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Microsoft JhengHei,32,&H00FFFFFF,&H00FFFFFF,&H5A101820,&H5A101820,1,0,0,0,100,100,0,0,3,12,0,1,52,40,26,1
Style: Title,Microsoft JhengHei,84,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,4,0,1,0,0,5,40,40,60,1
Style: Sub,Microsoft JhengHei,36,&H00C8E6FF,&H00C8E6FF,&H00000000,&H00000000,0,0,0,0,100,100,2,0,1,0,0,2,40,40,250,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${dialogues.join('\n')}
`;
const outDir = path.dirname(path.resolve(outFile));
const assName = `${path.basename(outFile, '.mp4')}.ass`;
writeFileSync(path.join(outDir, assName), ass, 'utf8');

const graph = `${filters.join(';')};${labels.join('')}concat=n=${labels.length}:v=1:a=0[cat];[cat]subtitles=${assName}[out]`;
const args = ['-y', '-v', 'error',
  '-i', path.resolve(takeDir, 'lobby.webm'), '-i', path.resolve(takeDir, 'game.webm'),
  '-filter_complex', graph, '-map', '[out]',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-maxrate', '1400k', '-bufsize', '2800k',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', path.basename(outFile)];
const run = spawnSync('ffmpeg', args, { cwd: outDir, stdio: 'inherit' });
if (run.status !== 0) process.exit(run.status ?? 1);
console.log(JSON.stringify({ out: path.resolve(outFile), seconds: Number(offset.toFixed(2)), captions: dialogues.length }));
