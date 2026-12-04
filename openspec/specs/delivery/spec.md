# 建置與部署

## Purpose

記錄建置、部署與資料邊界。程式基準為 `5962e09`。本檔描述目前行為；名稱以「缺口」開頭的需求是已知錯誤，不是目標，修正時應改寫。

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

### Requirement: 缺口：無法建置
目前專案 SHALL 因為缺少 `public/index.html` 而建置失敗。

#### Scenario: 全新安裝後建置（指令）
- **WHEN** 執行 `npm install` 後執行 `npm run build`
- **THEN** 建置失敗，找不到 `index.html`

### Requirement: 缺口：沒有鎖檔
目前專案 SHALL 沒有鎖檔，安裝結果會隨時間改變。

#### Scenario: 依鎖檔安裝（指令）
- **WHEN** 執行 `npm ci`
- **THEN** 安裝失敗

### Requirement: 缺口：沒有上線
目前遊戲 SHALL 沒有可用的線上網址。

#### Scenario: 開啟預定網址（HTTP）
- **WHEN** 開啟 `https://yanchen184.github.io/cycling-strategy-game/`
- **THEN** 回傳 404

## Evidence and limits

| 條件 | 證據 | 狀態 |
|---|---|---|
| 資料邊界、部署觸發 | 讀碼與設定檔 | 符合 |
| 無法建置、沒有鎖檔 | 2026-12-05 執行指令 | 缺口 |
| 沒有上線 | 2026-12-05 HTTP 查詢；GitHub 部署與 Actions 紀錄都是 0 筆 | 缺口 |

在副本補上 `public/index.html` 後，還要把 TypeScript 7.0.2 換成 4.9.5 才能建置。
