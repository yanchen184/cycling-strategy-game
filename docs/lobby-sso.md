# 自行車策略接遊戲王大廳帳號

用遊戲王大廳帳號和 AI 對手比賽：賽道、天氣與 AI 行動由服務端決定，比賽與戰績存在服務端，名稱固定為大廳暱稱。原本不登入的本機模式保留，仍是預設。

```
遊戲頁 ──(大廳 SDK)──> 大廳 /api/ticket?aud=cycling-strategy ──> 5 分鐘 ES256 票證
遊戲頁 ──Bearer 票證──> cycling-api Worker ──(JWKS 驗票)──> PlayerStore（每帳號一個 Durable Object）──> src/utils/raceRules.js
```

## 東西放哪

| 位置 | 內容 |
|---|---|
| `src/lobby/lobbyClient.js` | 載入大廳 SDK、取票、呼叫 cycling API、錯誤訊息 |
| `src/lobby/GameShell.js` | 「本機遊玩／大廳帳號」切換：預設大廳帳號，網址 `#local` 為本機遊玩 |
| `src/lobby/LobbyProvider.js` | 大廳模式的狀態：登入、比賽、戰績；行動改送服務端 |
| `src/lobby/LobbyAccountBar.js` | 帳號列：登入按鈕、唯讀名稱、戰績、錯誤與「重新讀取」、登出 |
| `src/lobby/LobbyRace.js` | 大廳比賽：設定、賽道、行動、紀錄、結果 |
| `src/utils/raceRules.js`、`trackUtils.js`、`constants.js` | 本機與服務端共用的規則（改成 `.js` 匯入，讓 Node 也能載入） |
| `server/src/lobbyTicket.js` | 驗票：簽章、`aud`、`iss`、期限、帳號格式 |
| `server/src/race.js` | 開賽、檢查設定、套用玩家行動、跑完 AI、記戰績 |
| `server/src/api.js` | 路由、來源白名單、CORS、請求大小上限 |
| `server/src/worker.js` | Cloudflare Worker 入口與 `PlayerStore` |
| `server/dev/localServer.mjs` | 本機跑同一份程式，資料放記憶體 |
| `server/test/` | 服務端單元測試（`npm run test:server`） |
| `tests/lobby/` | 測試用大廳、三台伺服器的 Playwright 設定、端對端實測 |

## API

全部要帶 `Authorization: Bearer <票證>`；回應都是 `{ player, stats, race }`。

| 方法與路徑 | 內容 | 說明 |
|---|---|---|
| `GET /api/me` | — | 讀帳號、戰績、目前比賽 |
| `POST /api/races` | `{ trackType, character, opponents }` | 開新賽；`opponents` 是 1 到 3 個車手類型，其他欄位忽略 |
| `POST /api/races/current/actions` | `{ raceId, action }` | 送一個行動；服務端接著跑 AI，直到輪回玩家或比賽結束 |

`trackType`：`standard`、`mountain`、`city`。車手類型：`ALL_ROUNDER`、`SPRINTER`、`CLIMBER`、`TIME_TRIALIST`。`action`：`SPRINT`、`CONSERVE`、`DRAFT`、`ATTACK`、`RECOVER`。

| 狀態碼 | 何時 |
|---|---|
| 401 | 沒帶票、格式不符、簽章無效、找不到金鑰、過期、`aud` 不是 `cycling-strategy`、`iss` 不符 |
| 403 | 瀏覽器來源不在 `ALLOWED_ORIGINS` |
| 409 | `raceId` 不是自己目前這場（「這場比賽已不存在或已被取代」） |
| 400 | 不支援的動作、耐力不足、比賽已經結束、賽道或車手類型不存在、AI 對手數量不對、JSON 錯誤 |
| 413 | 請求內容超過 1024 bytes |

戰績：開賽時「出賽」加一；比賽結束時「完賽」加一，玩家第一名時「勝場」加一，「最快獲勝回合」取獲勝場的最少回合。

## 設定對照

| 名稱 | 位置 | 本機實測 | 正式 |
|---|---|---|---|
| `REACT_APP_LOBBY_ORIGIN` | 前端建置環境變數 | `http://localhost:8800` | `https://game.yanchen.app` |
| `REACT_APP_CYCLING_API` | 前端建置環境變數（正式值在 `.env.production`） | `http://localhost:8797` | `https://cycling-strategy.yanchen.app` |
| `LOBBY_ORIGIN` | `server/wrangler.toml` `[vars]` | `http://localhost:8800` | `https://game.yanchen.app` |
| `ALLOWED_ORIGINS` | `server/wrangler.toml` `[vars]`，逗號分隔 | `http://localhost:3176` | `https://cycling-strategy.yanchen.app` |

沒設 `REACT_APP_CYCLING_API` 時不顯示模式切換，畫面與原本相同；`REACT_APP_LOBBY_ORIGIN` 沒設時用 `https://game.yanchen.app`。

## 本機實測

1. `npm ci`
2. `npx playwright install chromium`
3. 在 game-lobby 目錄執行 `npm ci`
4. `LOBBY_DIR=<game-lobby 目錄> npm run test:lobby`

會同時開三台：大廳 8800（`tests/lobby/startLobby.mjs` 在 `LOBBY_DIR` 以 `wrangler dev` 執行 game-lobby 原始碼）、cycling API 8797、遊戲頁 3176。截圖與 `roundtrip.json` 寫到 `docs/screenshots/lobby-sso/`。

## 本機實測結果（2026-12-08，`npm run test:lobby` 1 passed）

| 步驟 | 結果 | 截圖 |
|---|---|---|
| `#local` 本機模式，可直接開始遊戲 | ✅ | `01-local-mode.png` |
| 大廳模式未登入只顯示登入按鈕 | ✅ | `02-lobby-signed-out.png` |
| 在大廳註冊後回來，名稱唯讀、戰績全 0 | ✅ | `03-lobby-register.png`、`04-signed-in-setup.png` |
| 山路賽道、爬坡手、2 位 AI 開賽；請求只有三個欄位；重新整理回到同一場 | ✅ | `05-race-started.png` |
| 作弊：不支援的動作 400、舊 `raceId` 409、不存在的車手 400、4 位 AI 400；比賽與戰績不變 | ✅ | — |
| 另一帳號用別人的 `raceId` 得 409、冒名被忽略、對方比賽不變 | ✅ | `06-other-account.png` |
| 在畫面上比完一場（21 回合），顯示結果、戰績出賽 1 完賽 1；結束後再送行動 400；再比一場回到設定 | ✅ | `07-race-in-progress.png`、`08-race-results.png`、`09-race-again-setup.png` |
| 一場接一場比到玩家獲勝（第 1 場，24 回合）：結果顯示「你贏得這場比賽！」，勝場 1、最快獲勝回合 24 | ✅ | `09b-player-win.png` |
| 同一張票證第二次使用回 401「票證已使用過」 | ✅ | — |
| 錯票：沒帶票、亂碼、竄改簽章、竄改帳號、其他遊戲、未知金鑰都是 401；畫面顯示「票證簽章無效」，重新讀取後恢復 | ✅ | `10-ui-tampered-ticket.png` |
| 登出後回到未登入，大廳不再簽票 | ✅ | `11-logged-out.png` |
| 重新登入，戰績與比賽結果都在 | ✅ | `12-relogin-stats-kept.png` |
| 回到本機模式仍可開始遊戲，沒有帳號列 | ✅ | `13-local-mode-after.png` |

## 正式部署

| 項目 | 值 |
|---|---|
| 網址 | `https://cycling-strategy.yanchen.app/`（大廳帳號模式；本機模式 `/#local`） |
| Worker | `cycling-api`，`server/wrangler.toml`；`[assets]` 服務 `build/`，只有 `/api/*` 進 Worker |
| 自訂網域 | `routes` 的 `custom_domain`，大廳 cookie 是 `SameSite=Lax`、`Domain=.yanchen.app`，遊戲頁必須在 `*.yanchen.app` |
| 自動部署 | 推上 `main` 跑 `.github/workflows/deploy.yml`：`npm ci` → `npm run test:server` → `npm run build` → `wrangler deploy`，需要 repo secret `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` |
| 手動部署 | `CI=true npm run build`，再到 `server/` 執行 `npx wrangler@4.171.1 deploy` |
| 大廳登記 | game-lobby `src/games.json` 的 `cycling-strategy`：`origins` 為 `https://cycling-strategy.yanchen.app` |

登出後，未用過的票證在 5 分鐘期限內仍有效（大廳沒有撤銷清單）。

## 正式環境驗收

指令：`ACCOUNT_FILE=<帳號 JSON> STAGE=<子目錄> node tests/production/acceptance.mjs`。帳號 JSON 有 `name`、`email`、`password`，檔案不存在時註冊新帳號並寫入，存在時直接登入。截圖與 `evidence.json` 寫到 `docs/screenshots/production/<STAGE>/`，每張都有 1440 與 390 兩種寬度。

| 步驟 | 1-preparing（2026-12-08） | 2-live（2026-12-08） | 3-polish（2026-12-08，commit 516547e，`main.49b4d213.js`） |
|---|---|---|---|
| 大廳卡片 | 整備中，沒有遊戲連結，改開 `https://cycling-strategy.yanchen.app/#lobby` | 可遊玩，從卡片「開始遊戲」開啟 `https://cycling-strategy.yanchen.app/` | 可遊玩，從卡片開啟 |
| 在 game.yanchen.app 登入，遊戲顯示大廳暱稱且唯讀 | ✅ 戰績全 0 | ✅ 先顯示上一場結果，按「再比一場」回到設定 | ✅ 既有帳號，戰績全 0 |
| 短衝型選手對 2 位電腦比完一場 | ✅ 24 回合，電腦獲勝，戰績出賽 1 完賽 1 | ✅ 22 回合，玩家獲勝，戰績出賽 2 完賽 2 勝場 1 最快 22 | ✅ 28 回合，電腦獲勝，戰績出賽 1 完賽 1；畫面為打磨後版本（行動預覽、車手依位置排序） |
| 遊戲內登出，重新整理仍未登入，大廳 session 為空、大廳顯示登入 | ✅ | ✅ | ✅ |

5-polish（2026-12-09，commit 0118dc3，`main.de84aade.js`、`main.4705a30a.css`），既有帳號：

| 步驟 | 結果 |
|---|---|
| 大廳卡片可遊玩，從卡片開啟；先顯示上一場結果，按「再比一場」回到設定；暱稱唯讀 | ✅ |
| 短衝型選手對 2 位電腦比完一場 | ✅ 19 回合，電腦獲勝，戰績出賽 7 完賽 7 |
| 比賽中 1280x720 不捲動（LOBBY-UI-3） | ✅ 終點線底 675、行動 463、車手列表 605、比賽紀錄 695，皆 ≤ 720 |
| 結果頁 1280x720 不捲動（LOBBY-UI-3） | ✅ 按鈕底 606 ≤ 720 |
| 390 寬（LOBBY-UI-4） | ✅ 比賽中與結果頁 scrollWidth 390，資訊列與結果表在卡片內，電腦玩家名稱沒有被省略 |
| 遊戲內登出，大廳 session 為空、大廳顯示登入 | ✅ |

5-polish 起截圖在拍攝時以 Playwright `mask` 遮蓋帳號名稱、email 與名稱欄位（灰色色塊）。

驗收帳號：`<已遮蓋>`（暱稱「<已遮蓋>」）。大廳沒有刪除帳號的 API，帳號留在大廳的 AccountStore。3-polish 用既有帳號（暱稱「<已遮蓋>」），`evidence.json` 不記錄 email。

## 未驗

- 過期票證只有單元測試，端對端沒有等 5 分鐘。
- `npm run test:lobby` 需要 game-lobby 原始碼（`LOBBY_DIR`），沒有放進 PR 的 CI。
- `tests/production/acceptance.mjs` 打正式環境，手動執行，沒有放進 CI。
