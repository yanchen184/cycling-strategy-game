# 自行車策略 Cycling Strategy Game

![版本](https://img.shields.io/badge/版本-0.2.0-blue)

## 專案介紹

「自行車策略」是一款模擬自行車比賽的策略遊戲，玩家需要做出戰術決策來贏得比賽。遊戲融合了策略元素和運氣因素，讓玩家體驗競技自行車比賽的刺激和緊張。

### 主要特點

- 多人遊戲支持，支持 2-4 名玩家
- 多種車手類型，各具特色的能力值
- 多樣化的賽道類型：標準、山地、城市
- 動態天氣系統影響比賽
- 多種策略選擇：短衝、保存體力、借力、攻擊、恢復

## 在線演示

- 遊戲王大廳帳號模式（對電腦、保存戰績）：https://cycling-strategy.yanchen.app/
- 本機模式：https://cycling-strategy.yanchen.app/#local

## 影片

播放頁：https://html.yanchen.app/cycling-strategy-videos/

| 影片 | 長度 | 內容 |
|------|------|------|
| [驗收影片](https://cycling-strategy.yanchen.app/media/acceptance.mp4) | 1:27 | 正式環境：大廳登入 → 自行車策略卡片 → 比賽設定 → 打完 21 回合 → 結算 |
| [宣傳影片](https://cycling-strategy.yanchen.app/media/promo.mp4) | 0:59 | 真實遊戲畫面剪輯，比賽段 1.6 倍速 |

- 本模式為 1 位玩家對 AI，沒有第二位玩家視角。
- 帳號欄位與 email 在錄影時已遮蓋。
- 重錄：`tests/video/record.mjs` 錄正式環境，`tests/video/build.mjs` 切片並疊字幕（用法見兩支檔案開頭）。

## 技術棧

- **前端**: React, Redux, Styled Components
- **狀態管理**: Redux
- **樣式**: Styled Components
- **部署**: Cloudflare Worker（前端靜態檔＋`/api/*`＋Durable Object），見 `docs/lobby-sso.md`

## 開發指南

### 安裝依賴

```bash
npm install
```

### 運行開發服務器

```bash
npm run start
```

### 構建生產版本

```bash
npm run build
```

### 部署

推上 `main` 由 `.github/workflows/deploy.yml` 部署到 Cloudflare。手動部署：

```bash
CI=true npm run build
cd server && npx wrangler@4.171.1 deploy
```

## 遊戲玩法

1. 在主選單中，選擇玩家數量、是否啟用 AI 對手、賽道類型
2. 每位玩家選擇自己的車手類型
3. 在比賽中，玩家輪流執行行動
4. 每種行動都有不同的移動距離和耐力消耗
5. 考慮當前賽道段、天氣條件和其他騎手位置來做出最佳決策
6. 先到達終點的玩家獲勝

### 車手類型

- **短衝型選手**：在平地和直道上速度優勢明顯
- **爬坡型選手**：在山地和上坡路段有優勢
- **全能型選手**：各方面表現均衡
- **計時賽專家**：長時間保持高速的能力

### 行動選擇

- **短衝**：以高耐力消耗換取更大的移動距離
- **保存體力**：節省耐力，移動較慢但更穩定
- **借力**：利用前方騎手的氣流減少阻力
- **攻擊**：積極進攻，根據路段類型有不同效果
- **恢復**：恢復耐力，但移動距離較短

## 專案結構

```
cycling-strategy-game/
├── src/
│   ├── components/         # 遊戲組件
│   ├── store/              # Redux 狀態管理
│   ├── utils/              # 工具函數和常量
│   ├── App.js              # 主應用組件
│   └── index.js            # 入口文件
├── public/                 # 靜態資源
├── .github/workflows/      # GitHub Actions 工作流
└── package.json            # 項目配置
```

## 版本歷史

### v0.2.0
- 實現基本遊戲邏輯
- 添加遊戲板組件
- 實現賽道生成
- 添加玩家動作系統
- 設置 GitHub Pages 部署

### v0.1.0
- 初始專案設置
- 主選單和角色選擇介面
- 基本 Redux 架構

## 未來計劃

- 添加更多車手類型
- 實現網絡多人對戰
- 添加成就系統
- 增加更多賽道和賽道特效
- 實現更複雜的策略選擇
- 添加遊戲音效

## 貢獻指南

歡迎提交 Pull Request 或建立 Issue 來改進遊戲。

## 許可證

MIT License