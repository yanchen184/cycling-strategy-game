# 建置與部署

## Purpose

記錄建置、部署與資料邊界。程式基準為最後修改本檔的 commit。本檔描述目前行為；名稱以「缺口」開頭的需求是已知錯誤，不是目標，修正時應改寫。

## Requirements

### Requirement: 資料邊界
遊戲 SHALL 只在瀏覽器記憶體中保存狀態，不連後端或資料庫。

#### Scenario: 檢查資料連線（讀碼）
- **WHEN** 檢查 `src`
- **THEN** 沒有使用 Firebase、Socket.IO 或 localStorage

### Requirement: 部署觸發
推送到 main 或手動執行 workflow SHALL 啟動 GitHub Pages 部署。`npm run deploy` 也會部署。

#### Scenario: 檢查部署設定（讀設定檔）
- **WHEN** 檢查 workflow 與 `package.json`
- **THEN** 這三種操作都會啟動部署

### Requirement: 依鎖檔乾淨建置
專案 SHALL 能從 `package-lock.json` 安裝，並在 `CI=true` 下建置成功，產物可放在 `/cycling-strategy-game/` 子路徑。

#### Scenario: 全新副本建置（指令）
- **WHEN** 在只含 `package.json`、`package-lock.json`、`public`、`src` 的副本執行 `npm ci` 與 `CI=true npm run build`
- **THEN** 顯示 Compiled successfully，`build/index.html` 的資源路徑以 `/cycling-strategy-game/` 開頭

### Requirement: 缺口：沒有上線
目前遊戲 SHALL 沒有可用的線上網址。

#### Scenario: 開啟預定網址（HTTP）
- **WHEN** 開啟 `https://yanchen184.github.io/cycling-strategy-game/`
- **THEN** 回傳 404

## Evidence and limits

| 條件 | 證據 | 狀態 |
|---|---|---|
| 資料邊界、部署觸發 | 讀碼與設定檔 | 符合 |
| 依鎖檔乾淨建置 | 2026-12-06 以 Node 24.11.1、npm 11.6.2 執行指令 | 符合 |
| 沒有上線 | 2026-12-05 HTTP 查詢；本次沒有部署 | 缺口 |

workflow 使用 Node 16 與 `npm install`，沒有實際執行。`npm audit --omit=dev` 回報 73 個問題，沒有處理。
