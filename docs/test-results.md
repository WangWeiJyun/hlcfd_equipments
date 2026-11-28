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

同日接續在 `claude/hopeful-newton-0h77i7` 補齊介面編輯功能。擁有者以管理員身分使用個人 DEV 的 `/exec` 網址時，「器材主清冊」與「建議配發量」只限教官團編輯，因此看不到任何編輯按鈕。現在管理員也能編輯這兩頁，並補上未使用清冊、建議量、草稿採購案及配發紀錄的刪除，已確認但未配發的採購案也可退回草稿。

| 測試 | 結果 | 驗證範圍 |
| --- | --- | --- |
| `npm run check` | 通過 | 同上列靜態檢查。 |
| `npm test` | 17 項通過 | 新增：管理員維護清冊與建議量；清冊刪除的角色限制及參照檢查；刪除建議量後保留填報快照；草稿採購案刪除；已配發的採購案不可退回草稿；刪除配發後可退回草稿並重新選品；版本號防止覆寫。 |
| `npm run test:browser` | 通過 | 新增管理員在清冊頁刪除未使用的群組、刪除已使用的群組時看到原因、刪除配發紀錄、退回草稿及刪除採購案。 |

這些操作與其他編輯相同，透過 `write_` 以 Sheets API 寫回試算表。尚待在個人 DEV 以實際 Google Sheets 確認刪除後的列已清空，以及網址更新到新版本後按鈕出現。

同日新增 GitHub Actions 手動部署。`scripts/ci-credentials.mjs` 在 Codespace 只匯出 `clasp fem-dev` 授權與個人 DEV 綁定，在 Actions 還原後沿用既有的 `setup:personal-dev` 與 `deploy:pilot` 指令。

| 測試 | 結果 | 驗證範圍 |
| --- | --- | --- |
| `npm test` | 18 項通過 | 新增：匯出時排除其他 clasp 帳號及短效權杖、缺少設定或授權時拒絕、還原後授權檔權限為 600，且 clasp 3.4.1 可讀取還原的 `fem-dev` 授權。 |
| `Deploy personal DEV` 工作流程 | YAML 語法檢查通過，待實際執行 | 需擁有者設定 `FEM_DEV_DEPLOY`，且工作流程須存在於預設分支才能手動觸發。 |

同日新增個人 Gmail 正式版。Google 帳號登入不再限定 DEV，新增 `setup:personal-prod`、`deploy:prod`、`ci:export-prod` 及合併到 `main` 時自動執行的 `Deploy production` 工作流程。DEV 的部署說明名稱不變，既有試用網址沿用。

| 測試 | 結果 | 驗證範圍 |
| --- | --- | --- |
| `npm run check` | 通過 | 同上列靜態檢查。 |
| `npm test` | 20 項通過 | 新增：PROD 初始化設定 `ENVIRONMENT=PROD`、`SEED_DEMO=false` 與獨立附件資料夾，拒絕綁定 DEV 的屬性；正式版以「FEM PROD」部署名稱發布，拒絕綁定 DEV 的專案並還原私人原始碼；PROD 可用 Google 帳號登入。 |
| `npm run test:browser` | 通過 | 同上列流程。 |
| `Deploy production` 工作流程 | YAML 語法檢查通過，待實際執行 | 需擁有者完成一次性建立及 `FEM_PROD_DEPLOY`。 |

同日新增功能群組標籤及器材拖曳分組。`Groups` 新增最後一欄 `tag`，`Equipment.groupId` 可為空白。

| 測試 | 結果 | 驗證範圍 |
| --- | --- | --- |
| `npm run check` | 通過 | 同上列靜態檢查。 |
| `npm test` | 22 項通過 | 新增：標籤選填與長度限制；未分組器材不得採購、同為未分組不得重複；移入停用群組被拒；移動限教官團與管理員並記錄 `MOVE_EQUIPMENT`；已採購器材不可換群組；含標籤及未分組器材的備份可還原，缺少 `tag` 的舊備份也可還原；舊試算表缺少 `tag` 欄時照常讀取，寫入時自動補上欄名並擴充欄數。 |
| `npm run test:browser` | 通過 | 新增建立含標籤的群組、建立未分組器材，並以滑鼠拖曳到功能群組。 |
| 手機觸控拖曳 | 通過（模擬） | 以 iPhone 13 尺寸及 Chromium 觸控事件拖曳器材到功能群組，畫面無水平捲動。實機待擁有者確認。 |

讀取改為取整張工作表再截取已知欄位。原本以 `A:D` 這類固定範圍讀取，舊試算表的 `Groups` 只有 4 欄，讀 `A:E` 會被 Sheets API 以超出格線拒絕。測試替身已加入同樣的格線檢查，並驗證欄位右側的額外文字不會產生空白資料列。

同日將試用版與正式版的登入改為信箱驗證碼。擁有者回報 iPhone Safari（含無痕模式、手機同時登入多個 Google 帳號）開啟試用版與正式版網址都顯示「目前無法開啟這個檔案」，電腦可正常開啟。網頁部署改為允許匿名開啟、以擁有者身分執行，不再依賴瀏覽器的 Google 登入狀態；只保留一個網頁部署，網址不變。

| 測試 | 結果 | 驗證範圍 |
| --- | --- | --- |
| `npm run check` | 通過 | 同上列靜態檢查。 |
| `npm test` | 22 項通過 | 改寫登入測試：部署為 `ANYONE_ANONYMOUS` 且宣告寄信權限；未登入要求登入；不在名單的信箱不寄信但回應相同；1 分鐘重寄限制；驗證碼錯誤、用過失效、錯 5 次作廢；登入憑證只存雜湊；停用帳號立即拒絕；登出與 30 天到期失效；寄信額度用完；PROD 信件標題。發版測試改為單一網頁部署。 |
| `npm run test:browser` | 通過 | 以模擬的 Apps Script 介面輸入信箱、寄送驗證碼、輸錯後重試、登入、重新整理保持登入及登出。 |
| iPhone 實機 | 待擁有者確認 | 需擁有者先在正式版與 DEV 編輯器執行 `initializePersonalDev` 同意寄信權限。 |

後續確認：手機改點正確的連結後，Safari 可以看到登入畫面。先前手機的「目前無法開啟這個檔案」，最可能是手機上使用的網址與正式版部署網址不一致；Google 對無效的部署代碼也會顯示同一個錯誤頁。信箱驗證碼登入仍保留，成員不需登入 Google，手機同時登入多個 Google 帳號也不受影響。
