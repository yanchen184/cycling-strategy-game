# lobby-account Specification

## Purpose

用遊戲王大廳帳號和 AI 對手比賽：比賽與戰績由 `cycling-api` 服務端決定並保存，名稱固定為大廳暱稱。本機模式不受影響。設定與部署缺口見 `docs/lobby-sso.md`。

## Requirements

### Requirement: 只在設定服務端時出現
前端 SHALL 只在建置時設定 `REACT_APP_CYCLING_API` 時顯示「本機遊玩／大廳帳號」切換，預設為大廳帳號，網址 `#local` 為本機遊玩。

#### Scenario: 未設定服務端
- **WHEN** 建置時沒有 `REACT_APP_CYCLING_API`
- **THEN** 只有本機遊玩，沒有模式切換

#### Scenario: 預設大廳帳號模式
- **WHEN** 有設定服務端，開啟遊戲頁且網址沒有 hash
- **THEN** 顯示大廳帳號模式

#### Scenario: 本機模式（LOBBY-1）
- **WHEN** 有設定服務端，網址為 `#local`
- **THEN** 顯示原本的設定畫面，按「開始遊戲」可以比賽，不連大廳

### Requirement: 登入與名稱
大廳帳號模式 SHALL 透過大廳 SDK 取得登入狀態；未登入時只顯示登入按鈕並導向大廳登入。登入後玩家名稱 SHALL 唯讀且來自大廳。

#### Scenario: 未登入（LOBBY-2）
- **WHEN** 未登入大廳時切到大廳帳號
- **THEN** 顯示「登入遊戲王大廳」按鈕，不顯示比賽

#### Scenario: 登入後（LOBBY-3）
- **WHEN** 在大廳註冊或登入後回到大廳帳號模式
- **THEN** 名稱欄顯示大廳暱稱且唯讀，並顯示出賽、完賽、勝場、最快獲勝回合

### Requirement: 服務端驗票
服務端 SHALL 對每個請求驗證大廳票證的 ES256 簽章、簽發者、`aud=cycling-strategy` 與期限，帳號與名稱只取自票證。票證 SHALL 帶 `jti`（1 到 128 字元），同一帳號用過的 `jti` 再送 SHALL 回 401「票證已使用過」；過期超過 30 秒的已用紀錄會被清掉（`server/src/api.js` `consumeTicket`）。前端每次呼叫服務端都向大廳取新票。帶了不在白名單的瀏覽器來源 SHALL 回 403。

#### Scenario: 重複使用票證
- **WHEN** 同一張票第二次送到服務端
- **THEN** 回 401「票證已使用過」，比賽與戰績不變

#### Scenario: 票證沒有編號
- **WHEN** 票證沒有 `jti`、`jti` 是空字串或超過 128 字元
- **THEN** 回 401「票證缺少編號」

#### Scenario: 錯票（LOBBY-7）
- **WHEN** 沒帶票、亂碼、竄改簽章、竄改帳號、其他遊戲（`aud=reversi`）或未知金鑰
- **THEN** 回 401 與對應原因，不讀寫任何帳號資料

#### Scenario: 畫面上的錯票（LOBBY-8）
- **WHEN** 前端送出的票被竄改
- **THEN** 顯示「票證簽章無效」與「重新讀取」，不顯示登入按鈕；重新讀取後恢復登入

#### Scenario: 冒名
- **WHEN** 開賽請求內容帶了別人的名稱或帳號
- **THEN** 服務端忽略它，名稱仍是票證上的暱稱

### Requirement: 帳號隔離
每個大廳帳號 SHALL 有自己的比賽與戰績；拿別人的 `raceId` 送行動 SHALL 回 409，且不影響對方。

#### Scenario: 用別人的比賽（LOBBY-4）
- **WHEN** 帳號 B 用帳號 A 目前比賽的 `raceId` 送行動
- **THEN** 回 409「這場比賽已不存在或已被取代」，A 的比賽不變

### Requirement: 比賽由服務端推進
開賽 SHALL 只接受 `trackType`、`character` 與 1 到 3 位 AI 對手的車手類型，賽道與天氣由服務端產生。行動 SHALL 只接受 `SPRINT`、`CONSERVE`、`DRAFT`、`ATTACK`、`RECOVER`，效果與 AI 選擇使用和本機模式相同的 `src/utils/raceRules.js`，AI 行動由服務端接著執行直到輪回玩家或比賽結束。重新整理或重新登入 SHALL 回到同一場。

#### Scenario: 重新整理（LOBBY-5）
- **WHEN** 開賽並行動一次後重新整理
- **THEN** 回到同一場，回合、天氣與各車手位置不變

#### Scenario: 作弊行動
- **WHEN** 送不支援的動作、舊的 `raceId`、不存在的車手類型或 4 位 AI 對手
- **THEN** 分別回 400、409、400、400，比賽與戰績不變

#### Scenario: 耐力不足
- **WHEN** 玩家能量不夠支付行動消耗
- **THEN** 回 400「耐力不足，不能執行這個動作」

#### Scenario: 完整一場（LOBBY-6）
- **WHEN** 在畫面上一直行動到有人抵達終點
- **THEN** 顯示比賽結果，戰績出賽 1、完賽 1；之後再送行動回 400「比賽已經結束」；按「再比一場」回到設定

#### Scenario: 玩家獲勝（LOBBY-6b）
- **WHEN** 在畫面上比到玩家第一個抵達終點
- **THEN** 結果顯示「你贏得這場比賽！」，勝場加一，最快獲勝回合取較少的回合數

### Requirement: 比賽畫面
比賽畫面 SHALL 顯示輪到誰（`race-status`）、每個行動在目前路段的前進格數與能量變化（由 `effectsFor` 計算），付不起的行動標「能量不足」且不能選；選好行動後執行鈕顯示行動名稱。車手列表 SHALL 依位置由前到後排序，列出每位車手的能量並標出自己。比賽紀錄 SHALL 最新一筆在最上面。按鈕的點擊高度 SHALL 至少 44px。結果頁 SHALL 有「回到大廳」連到大廳網址與「再比一場」。

#### Scenario: 行動預覽（LOBBY-UI-1）
- **WHEN** 輪到玩家
- **THEN** 狀態顯示「輪到你」，每個行動顯示「+x.x 格 · 能量 −n」，選「短衝」後執行鈕顯示「執行「短衝」」

#### Scenario: 結果頁回到大廳（LOBBY-UI-2）
- **WHEN** 比賽結束
- **THEN** 結果頁有「回到大廳」連到大廳網址，按「再比一場」回到設定

#### Scenario: 筆電一屏（LOBBY-UI-3）
- **WHEN** 視窗是 1280x720，比賽進行中或比賽結束
- **THEN** 不捲動就看得到終點線、行動、車手列表、比賽紀錄與結果頁的按鈕

#### Scenario: 手機不橫向捲動（LOBBY-UI-4）
- **WHEN** 視窗寬 390px，名稱很長
- **THEN** 頁面沒有橫向捲動，資訊列與結果表留在卡片內，過長的名稱以省略號結尾

### Requirement: 登出
登出 SHALL 清除大廳登入狀態並回到未登入畫面；重新登入後戰績與比賽仍在。

#### Scenario: 登出（LOBBY-9）
- **WHEN** 按「登出」
- **THEN** 回到未登入畫面，大廳不再簽新票

#### Scenario: 重新登入
- **WHEN** 登出後再用同帳號登入
- **THEN** 戰績與目前比賽和登出前相同

### Requirement: 請求限制
服務端 SHALL 拒絕超過 1024 bytes 的請求內容（413）與不是 JSON 物件的內容（400）。

#### Scenario: 請求太大
- **WHEN** 請求內容超過 1024 bytes
- **THEN** 回 413「請求內容太大」

## Evidence and limits

| 項目 | 證據 |
|---|---|
| 驗票、隔離、開賽與行動白名單、戰績、CORS、請求限制 | `server/test/*.test.js`，`npm run test:server` |
| 畫面行為（模式切換、登入、名稱唯讀、請求欄位、錯票、登出） | `src/__tests__/lobby.test.js` |
| LOBBY-1 到 LOBBY-9、LOBBY-UI-1/2、玩家獲勝、重複使用票證 端對端 | `tests/lobby/roundtrip.ui.mjs`，`LOBBY_DIR=<game-lobby 71aa9d3> npm run test:lobby`，大廳是 game-lobby 原始碼以 `wrangler dev` 在 localhost 執行；每一步在 1440x900 檢查按鈕高度至少 44px、賽道標記互不重疊且不蓋到路段名稱，390x844 在比賽中再檢查一次；截圖與 `roundtrip.json` 在 `docs/screenshots/lobby-sso/` |
| Worker 可打包 | `wrangler deploy --dry-run`，綁定 `PLAYERS` Durable Object |
| 正式環境 | `tests/production/acceptance.mjs` 以既有帳號在 game.yanchen.app 登入、比完一場、登出，比賽中與結果頁在 1280x720 量測 LOBBY-UI-3、在 390x844 量測 LOBBY-UI-4，結果見 `docs/lobby-sso.md`「正式環境驗收」 |
| 未驗 | 過期票證只有單元測試；登出後未用過的票在 5 分鐘內仍有效 |
