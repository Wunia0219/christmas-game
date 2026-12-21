# 東勢長頸鹿美語・聖誕打磚塊

十方啟能中心與五甲教養院的三關公益遊戲。[玩家入口](https://ds-xmas.netlify.app/) · [正式後台](https://ds-xmas.netlify.app/admin/)

## 現場操作

1. 管理員產生六碼密碼並開放活動。現場瀏覽器輸入密碼後即綁定，換密碼或重開活動仍保留綁定。換設備前須先解除綁定。
2. 玩家用暱稱登入，首次登記再填領獎用真實姓名。暱稱最多 8 字，登記後固定。遊戲左下角顯示當局暱稱，方便老師核對。
3. 老師核對帳本後，在「查閱玩家資料」搜尋姓名，點遊玩次數，輸入局數後選「加值」或「扣回」。扣回前請核對暱稱與調整前後的「已用／上限」，再按「確認扣回」。已用或開局中保留的次數不能扣回，分數與排名不受影響。新玩家從 `00／00` 開始，用完次數需找老師加值。
4. 展開「最近遊玩」可即時看最近五輪。相同暱稱連續結算合為一輪，包含零分局。離線場次在補送後顯示。
5. 收場前確認「暫估排名」已完成補送。「等結算後關閉」允許原裝置補送，立即關閉、解除綁定或重開活動會使舊場次失效。

## 遊玩與計分

- 每局 3 條命，三關共用 120 秒。進場與換關倒數 3 秒自動發球。漏接時暫停計時，點「再發球」或按 ↑ 繼續。拖曳、移動滑鼠或按 ←／→、A／D 控制平台。
- 每塊磚 30 分。接到愛心加 1 命，滿命時加 250 分。各關通關加 1,000、1,500、2,000 分。從第一關全破，每剩一整秒另加 20 分。
- 進場先保留一局，首球獲准發出才扣次。發球前退出可釋放保留，發球後零分或退出仍扣次。只有正分結算累加計分局數。首次得分才上公開榜，同分並列，先達分者排前。
- 登記、開局及首球需連線。已發球可離線玩完，原裝置恢復連線後自動補送。斷網時請勿重整、關頁或清除網站資料。

## 開發與發布

使用 Node.js 24，先執行 `npm ci`。本機資料只存在記憶體，重啟即清空。

| 指令 | 用途 |
| --- | --- |
| `npm run dev` | [玩家](http://127.0.0.1:4276/) · [後台](http://127.0.0.1:4276/admin/) · [免登入試玩](http://127.0.0.1:4276/__play) |
| `npm run dev:production` | 以空資料模擬正式環境 |
| `npm run build`、`npm run preview` | 本機預覽與[效能檢查](./PERFORMANCE.md) |

[測試站](https://ds-xmas-activity.nini900219.workers.dev/)與正式站共用 Firestore `ds-xmas`，以服務帳號 UID 隔離 `activity/control` 與 `activity/production`。姓名與備註加密儲存。

1. 確認舊場次已補送。執行 `npm test`、`npm run build:production`，核對 `dist/_redirects` 指向 `ds-xmas-activity-production.nini900219.workers.dev`。
2. 執行 `npx wrangler deploy --env production --dry-run`，確認正式 Worker 已設定 `ACTIVITY_SECRET`、`STORE_EMAIL`、`STORE_PASSWORD`、`FIREBASE_API_KEY`。
3. 執行 `npx wrangler deploy --env production`，再將整份 `dist/` 發布至 Netlify。核對玩家入口、API 代理與後台登入。
