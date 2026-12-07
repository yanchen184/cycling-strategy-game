# 建置與部署

## Purpose

記錄建置、部署與資料邊界。程式基準為最後修改本檔的 commit。本檔描述目前行為；名稱以「缺口」開頭的需求是已知錯誤，不是目標，修正時應改寫。

## Requirements

### Requirement: 資料邊界
本機模式 SHALL 只在瀏覽器記憶體中保存狀態，不連後端或資料庫。只有建置時設定 `REACT_APP_CYCLING_API` 才出現大廳帳號模式，該模式只連大廳 SDK 與 `cycling-api`（見 lobby-account）。

#### Scenario: 檢查資料連線（讀碼）
- **WHEN** 檢查 `src`
- **THEN** 沒有使用 Firebase、Socket.IO 或 localStorage；對外連線只在 `src/lobby/lobbyClient.js`

### Requirement: PR 檢查
對 PR 或手動執行 `.github/workflows/ci.yml` SHALL 以 Node 22 執行 `npm ci`、前端測試、`npm run test:server` 與 `CI=true npm run build`。

#### Scenario: 檢查 CI 設定（讀設定檔）
- **WHEN** 檢查 `.github/workflows/ci.yml`
- **THEN** 觸發為 `pull_request` 與 `workflow_dispatch`，權限只有 `contents: read`，且包含上述四個步驟

### Requirement: 部署觸發
推送到 main 或手動執行 `.github/workflows/deploy.yml` SHALL 以 Node 22 執行 `npm ci`、`npm run test:server`、`CI=true npm run build`，再以 wrangler 4.171.1 在 `server/` 執行 `wrangler deploy`，最後檢查首頁有 `<div id="root">`、`/api/me` 不帶票回 401。

#### Scenario: 檢查部署設定（讀設定檔）
- **WHEN** 檢查 `.github/workflows/deploy.yml`
- **THEN** 觸發為 `push` 到 main 與 `workflow_dispatch`，部署步驟用 repo secret `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`

### Requirement: 一支 Worker 服務前端與 API
`server/wrangler.toml` 的 `cycling-api` SHALL 以自訂網域 `cycling-strategy.yanchen.app` 上線，`[assets]` 服務 `build/`，找不到的路徑回 `index.html`，只有 `/api/*` 交給 Worker；`ALLOWED_ORIGINS` 只有 `https://cycling-strategy.yanchen.app`。

#### Scenario: 檢查 Worker 設定（讀設定檔）
- **WHEN** 檢查 `server/wrangler.toml`
- **THEN** 有 `custom_domain = true` 的 `cycling-strategy.yanchen.app` 路由、`run_worker_first = ["/api/*"]`、`not_found_handling = "single-page-application"`

### Requirement: 依鎖檔乾淨建置
專案 SHALL 能從 `package-lock.json` 安裝，並在 `CI=true` 下建置成功；`.env.production` 把 `REACT_APP_CYCLING_API` 設為 `https://cycling-strategy.yanchen.app`，產物放在網站根目錄。

#### Scenario: 全新副本建置（指令）
- **WHEN** 執行 `npm ci` 與 `CI=true npm run build`
- **THEN** 顯示 Compiled successfully，`build/index.html` 的資源路徑以 `/static/` 開頭，`build/static/js/main.*.js` 含 `https://cycling-strategy.yanchen.app`

### Requirement: 正式網址
遊戲 SHALL 在 `https://cycling-strategy.yanchen.app/` 提供大廳帳號模式，在 `/#local` 提供本機模式。

#### Scenario: 開啟正式網址（HTTP）
- **WHEN** 開啟 `https://cycling-strategy.yanchen.app/`
- **THEN** 回 200 與遊戲頁；`/api/me` 不帶票回 401

## Evidence and limits

| 條件 | 證據 | 狀態 |
|---|---|---|
| 資料邊界、PR 檢查、部署觸發、Worker 設定 | 讀碼與設定檔 | 符合 |
| 依鎖檔乾淨建置 | 2026-12-07 `CI=true npm run build`、`wrangler deploy --dry-run` | 符合 |
| 正式網址 | 2026-12-08 `/` 回 200、`/api/me` 回 401；`tests/production/acceptance.mjs` 從大廳卡片進入打完一場，見 `docs/lobby-sso.md` | 符合 |

`npm audit --omit=dev` 回報 73 個問題，沒有處理。
