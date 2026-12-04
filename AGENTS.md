# FireEquipmentManagement 協作指引

- 對使用者顯示的文字、文件與提交說明使用繁體中文及台灣消防用語。程式識別碼沿用英文。
- GitHub 儲存庫是跨裝置的共同來源，只放程式、文件與模擬資料；估價、採購、配發等實際資料只存在正式版的 Google 試算表與雲端硬碟。先同步目標分支，再開工作分支。Codex 和 Claude Code 各用工作分支或依序接手同一分支，交接時附分支、提交、測試結果及尚待驗證的事項。
- 用功能 PR 的描述交接目前負責人、下一項工作和實測進度，格式見 [.github/pull_request_template.md](.github/pull_request_template.md)。接手方先比對 PR 的最新提交；原分支有未推送變更時，由原工作環境先完成交接。
- 儲存庫、測試與 DEV 只使用模擬資料；實際資料只存在正式版的 Google 試算表與雲端硬碟。勿提交公務資料、真實估價單、OAuth 憑證、Script Properties、試算表或資料夾 ID、正式部署設定或備份。
- 開始使用 Google 帳號前，先告知用途，讓使用者選擇帳號。已選定的帳號可接續同一次 DEV 作業。切換帳號時重新確認。
- 保持開發與正式 Apps Script 專案、試算表、Drive 資料夾及部署分離。擁有者已授權：合併到 `main` 後由 `Deploy production` 自動更新個人 Gmail 正式版，因此只有擁有者決定何時合併。其他正式環境變更（資料、指令碼屬性、資源搬遷）仍須擁有者明確授權。
- 先查閱 [需求規格](docs/requirements.md) 與 [資料庫架構](docs/database.md)。資料權限在伺服器端執行。教官團維護品項、器材及單位建議配發量，管理員也可維護這些資料。管理員管理帳號與消防單位。
- 介面依 [人因工程準則](docs/ux-guidelines.md) 設計：手機觸控目標至少 44px、每個手勢（長按、右鍵、拖曳）都要有看得到的按鈕替代、錯誤在輸入時提示並一次列出。新增或修改功能時逐項檢查準則末的清單。所有容器與控制項必須對齊，`npm run test:browser` 會執行版面對齊稽核（`scripts/layout-audit.mjs`），不通過不得交付；新增可開啟的畫面時一併加入稽核。
- 優先修改既有功能。涉及資料表欄位、鍵值或備份格式的變更，同步更新架構文件、驗證與搬遷方式。
- 交付前執行 `npm ci`、`npm run check`、`npm test` 與 `npm run test:browser`，更新 [測試紀錄](docs/test-results.md)。GitHub Actions 自動執行驗證。部署只透過兩個工作流程：手動觸發的 `Deploy personal DEV`（個人 DEV 與試用版），以及合併到 `main` 時自動執行、須先通過全部測試的 `Deploy production`（個人 Gmail 正式版）。
