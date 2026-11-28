# 測試紀錄

執行日期為 2026-11-28（台灣）。使用 Codex Cloud Linux、Git 2.56.1、Node.js 24.22.3、npm 11.19.1、clasp 3.4.1 與系統 Chromium。工作區已有 Git，clasp 安裝於專案相依套件。

| 測試 | 結果 | 驗證範圍 |
| --- | --- | --- |
| `npm ci` | 通過 | 依鎖定檔乾淨安裝。 |
| `npm run check` | 通過 | Apps Script 及網頁 JavaScript 語法、manifest、Sheets 進階服務宣告、台灣時區與欄位。 |
| `npm test` | 12 項通過 | 個人 Gmail DEV 的僅限自己設定與 8 檔 clasp 清單、初始化時核對帳號及專案、重跑沿用附件資料夾、DEV 初始建議量與重跑保留教官團修改、空白搬遷目標、環境綁定、Sheets 資料型別、角色權限、單位隔離、建議量快照與超量理由、跨單位需求彙整、同功能擇一、預算、CSV、採購鎖定、配發歷史、PDF 多對多及刪除重試、備份與失敗復原。 |
| `npm run test:browser` | 通過 | 桌機與 390px 手機尺寸流程。涵蓋教官團設定建議量、分隊帶入及填超量原因、採購超額拒絕、換品牌、CSV 下載、確認及配發、PDF 上傳、編輯、下載、刪除，以及跨預覽實例還原。 |
| `npm run clasp -- status` | 通過 | 用假 ID 檢查 7 個 Apps Script 檔案，忽略 clasp 專案設定檔。 |
| 個人 Gmail DEV 網頁讀取 Google Sheets | 使用者實機確認 | 擁有者回報初始化成功，並在測試網頁的「建議配發量」看到模擬東區分隊的救援繩 2 條、鉤環 6 個及滑輪 1 個。 |
| 教官與分隊 Gmail 試用版 | 模擬通過，固定網址與不同 Gmail 待擁有者實測 | 共 14 項自動化測試通過。新增登入與發版測試涵蓋綁定實際帳號的一次性驗證、名單、停權、分隊角色、登出、固定部署更新與回應中斷後重試。Chromium 使用模擬的 Apps Script 介面驗證登入、重新整理及登出。 |
| Claude Code 交接 | 已驗證專案指引與檔案 | 核對共同指引匯入、專案技能與 PR 交接格式，並確認 Claude Code CLI 可啟動並回報版本。實際的 Claude 登入及私有儲存庫授權由協作者管理。 |
| Google DEV 後續驗證 | 待實測 | 需求填報寫入與重新載入、Drive 估價單上傳與下載、Workspace 網域身分、Sheets API 配額及跨 Google 帳號搬遷。 |

自動化測試使用模擬資料、記憶體與 Apps Script 介接測試替身。使用者另於個人 DEV 測試部署核對模擬資料。

2026-11-28 在開發分支重新驗證跨裝置設定指引。以可寫的暫存 npm 快取完成乾淨安裝，靜態檢查、12 項測試及 Chromium 桌機與手機流程均通過。對照 clasp 3.4.1 的終端機提示確認手動貼回網址的流程。該次驗證未使用真實 Google 帳號授權。

2026-11-28 在臨時 Git 儲存庫重現缺少 Git LFS 時，切換到目前分支仍觸發 `post-checkout` 並回傳 1。恢復 Git LFS 後，保留相同鉤子，成功切換分支及以 `git pull --ff-only` 更新。Dev Container CLI 從容器設定解析到 Git LFS 功能套件 1.2.6。乾淨安裝、靜態檢查、12 項測試及桌機與手機瀏覽器流程通過。既有私人 Codespace 的安裝結果待使用者端確認。

GitHub Actions 固定使用 Ubuntu 24.04 執行環境及其內建的 Chrome。首次執行時，Playwright 1.59.1 無法在預設的 Ubuntu 26.04 安裝瀏覽器，已改用上述設定。最新結果可由 [GitHub Actions](https://github.com/WangWeiJyun/hlcfd_equipments/actions/workflows/check.yml) 查閱。

2026-11-28 由 Claude Code 接手，以 `c76318a` 為基準在 `claude/hopeful-newton-0h77i7` 分支開發。執行環境為 Claude Code 雲端 Linux、Node.js 22.23.5 與預裝的 Chromium 158。

| 測試 | 結果 | 驗證範圍 |
| --- | --- | --- |
| `npm ci` | 通過 | 依鎖定檔乾淨安裝。 |
| `npm run check` | 通過 | 同上列靜態檢查。 |
| `npm test` | 15 項通過 | 新增刪除帳號測試：限管理員、不可刪除目前登入的管理員、帳號不分大小寫、刪除後無法登入、需求紀錄保留原帳號、異動紀錄 `DELETE_USER`，以及刪除全部示範帳號後的備份可還原至新環境。 |
| `npm run test:browser` | 通過 | 新增管理員刪除示範唯讀帳號，並確認自己的帳號沒有刪除按鈕。 |

未設定語系的環境（`LANG` 空白）中，Chromium 會把中文下載檔名改成 `download`，CSV 檔名檢查因此失敗。瀏覽器測試現在偵測不到 UTF-8 語系時，自動以 `C.UTF-8` 啟動 Chromium。帳號刪除尚待在個人 Gmail DEV 及試用版以實際 Google Sheets 驗證：刪除後 `Users` 表多出的列會清空，且已登入的試用成員下一次操作即被拒絕。
