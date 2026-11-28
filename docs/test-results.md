# 測試紀錄

執行日期為 2026-11-28（台灣）。使用 Codex Cloud Linux、Git 2.56.1、Node.js 24.22.3、npm 11.19.1、clasp 3.4.1 與系統 Chromium。工作區已有 Git，clasp 安裝於專案相依套件。

| 測試 | 結果 | 驗證範圍 |
| --- | --- | --- |
| `npm ci` | 通過 | 依鎖定檔乾淨安裝。 |
| `npm run check` | 通過 | Apps Script 及網頁 JavaScript 語法、manifest、Sheets 進階服務宣告、台灣時區與欄位。 |
| `npm test` | 12 項通過 | 個人 Gmail DEV 的僅限自己設定與 8 檔 clasp 清單、初始化時核對帳號及專案、重跑沿用附件資料夾、DEV 初始建議量與重跑保留教官團修改、空白搬遷目標、環境綁定、Sheets 資料型別、角色權限、單位隔離、建議量快照與超量理由、跨單位需求彙整、同功能擇一、預算、CSV、採購鎖定、配發歷史、PDF 多對多及刪除重試、備份與失敗復原。 |
| `npm run test:browser` | 通過 | 桌機與 390px 手機尺寸流程。涵蓋教官團設定建議量、分隊帶入及填超量原因、採購超額拒絕、換品牌、CSV 下載、確認及配發、PDF 上傳、編輯、下載、刪除，以及跨預覽實例還原。 |
| `npm run clasp -- status` | 通過 | 用假 ID 檢查 7 個 Apps Script 檔案，忽略 clasp 專案設定檔。 |
| 實際 Google 帳號、Sheets 與 Drive | 待 DEV 端對端驗證 | 本次使用模擬資料、記憶體與 Apps Script 介接測試替身。個人 Gmail 擁有者授權及 Workspace 網域身分、Sheets API 配額、Drive 權限、Web App 下載及跨 Google 帳號搬遷待以獨立 DEV 專案驗證。 |

未執行 Google Apps Script 推送或部署。所有器材、分隊、PDF 與角色測試均使用模擬資料。

2026-11-28 在開發分支重新驗證跨裝置設定指引。以可寫的暫存 npm 快取完成乾淨安裝，靜態檢查、12 項測試及 Chromium 桌機與手機流程均通過。對照 clasp 3.4.1 的終端機提示確認手動貼回網址的流程。該次驗證未使用真實 Google 帳號授權。

2026-11-28 在臨時 Git 儲存庫重現缺少 Git LFS 時，切換到目前分支仍觸發 `post-checkout` 並回傳 1。恢復 Git LFS 後，保留相同鉤子，成功切換分支及以 `git pull --ff-only` 更新。Dev Container CLI 從容器設定解析到 Git LFS 功能套件 1.2.6。乾淨安裝、靜態檢查、12 項測試及桌機與手機瀏覽器流程通過。既有私人 Codespace 的安裝結果待使用者端確認。

GitHub Actions 固定使用 Ubuntu 24.04 執行環境及其內建的 Chrome。首次執行時，Playwright 1.59.1 無法在預設的 Ubuntu 26.04 安裝瀏覽器，已改用上述設定。最新結果可由 [GitHub Actions](https://github.com/WangWeiJyun/hlcfd_equipments/actions/workflows/check.yml) 查閱。
