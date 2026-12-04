# 消防局器材需求管理系統 | FireEquipmentManagement

使用 Google Apps Script Web App、Google Sheets、Google Drive 與原生 HTML/CSS/JavaScript。這是使用模擬資料的初版，支援器材清冊、教官團建議配發量、單位需求、PDF 估價單、採購、配發及備份搬遷。

## 在線上接續開發

初版程式位於 [feat/fire-equipment-mvp 開發分支](https://github.com/WangWeiJyun/hlcfd_equipments/tree/feat/fire-equipment-mvp)。開啟 Codespace 後，先用 `git branch --show-current` 確認分支。若 `npm` 回報找不到 `package.json`，請先確認目前在這個分支的專案根目錄。

使用 Codex 雲端聊天或 Claude Code 時，可直接指定上面的儲存庫與分支來開發及執行模擬測試。若要接續某個 Codespace 裡尚未推送的檔案或使用該處的 clasp 授權，請開啟原來的 Codespace。

本專案使用 [GitHub 儲存庫](https://github.com/WangWeiJyun/hlcfd_equipments) 同步，儲存庫只含程式、文件與模擬資料。在電腦、筆電或手機上，可開啟 GitHub 的工作分支檢視進度。需要瀏覽器中的編輯器與終端機時，從該分支的 **Code → Codespaces** 建立開發環境。儲存庫內已配置 Node.js、依賴安裝與 3000 埠轉送。實際使用需有帳號的 Codespaces 權限與配額。

- **Codex** 開啟同一儲存庫的工作分支，閱讀 [AGENTS.md](AGENTS.md)。
- **Claude Code** 可在已安裝並登入 Claude Code 的終端機使用同一儲存庫。支援 GitHub 的 Claude Code 網頁版也可選擇同一儲存庫。專案的 [CLAUDE.md](CLAUDE.md) 匯入相同的協作指引。
- 多人或多代理同時改程式時，各自從同一基準提交開分支，用 PR 合併。跨裝置接續時，推送自己的分支並在下一台裝置切換到該分支。

### 讓 Claude Code 接手

在 Claude Code 開啟 `WangWeiJyun/hlcfd_equipments`，選擇 `feat/fire-equipment-mvp` 作為開發基準。也可以在已有 Claude Code 的終端機從本專案根目錄執行 `claude`。在 Claude Code 輸入 `/fem-handoff` 可整理目前進度。將工作交給另一個工具時，把目前的 PR 網址與待辦一起交給它。下列指令可直接貼給 Claude Code：

> 請讀 CLAUDE.md、AGENTS.md、目前 PR 的差異與 docs/test-results.md。核對 PR 的最新提交後，從該提交開自己的工作分支。先接手 PR 交接欄中的下一項工作，用模擬資料執行專案測試。交回時附上基準與最新提交、測試結果和仍待 Google 實機驗證的項目。

同一個 Codespace 需要同時開 Codex 和 Claude Code 時，可用 `git worktree add ../hlcfd-claude -b claude/工作名稱 HEAD` 建立另一份工作目錄，讓兩者各自修改自己的分支。後續功能 PR 指向目前整合分支；發版紀錄另外註明已上線的版本，方便追查與回復。

個人 Gmail 可在 Codespaces 以 `npm run setup:personal-dev -- 你的Gmail地址` 建立限擁有者使用的 Google 開發環境。[個人 Gmail 設定](docs/environment.md#個人-gmail-的-dev-設定)

已完成個人 DEV 初始化後，在原 Codespace 以 `npm run deploy:pilot -- 你的Gmail地址` 發布教官團與分隊的固定試用網址。擁有者管理名單，成員用個人登記信箱收驗證碼登入，手機也可使用；後續更新沿用同一個網址。[試用版發布、帳號與回復](docs/environment.md#教官團與分隊的-gmail-試用版)

完成一次性設定後，可在 GitHub 網頁或手機 App 執行 **Actions → Deploy personal DEV** 更新同一個網址，不必開啟 Codespace。[從 GitHub 部署個人 DEV](docs/environment.md#從-github-部署個人-dev手機可用)

正式版存放實際資料，與 DEV 分開。建立後，PR 合併到 `main` 並通過全部測試，就會自動更新正式版網址。[個人 Gmail 正式版](docs/environment.md#個人-gmail-正式版)

## 啟動模擬預覽

需要 Node.js 22 以上、npm 與 Git。在專案根目錄執行：

```sh
npm ci
npm run dev
```

本機開啟 `http://localhost:3000`。Codespaces 使用 **Ports** 裡的私人 3000 埠轉送網址。可切換系統管理員、教官團、採購承辦人、單位填報人及唯讀查詢人。預覽使用記憶體資料，每個瀏覽器工作階段獨立，服務重啟或工作階段逾時會失去操作結果。以 `FEM_EMPTY=1 npm run dev` 可啟動空白的搬遷測試目標。

模擬東區分隊的繩索救援器材建議量為救援繩 2 條、鉤環 6 個、滑輪 1 個。救援繩的兩個模擬品牌共用 2 條建議量。可在教官團角色調整數量，再切換單位填報人驗證帶入建議量與超量理由。

## 驗證方式

```sh
npm run check
npm test
npx playwright-core install chromium
npm run test:browser
```

若環境已安裝 Chromium，可用 `FEM_CHROMIUM=/path/to/chromium npm run test:browser` 指定。GitHub Actions 使用乾淨環境執行這些檢查。

## 專案文件

- [需求規格與角色權限](docs/requirements.md)
- [Google Sheets 資料庫架構](docs/database.md)
- [消防局共用核心與分隊系統接入規格](docs/fire-department-core.md)
- [開發環境設定、clasp 與跨帳號搬遷](docs/environment.md)
- [測試結果及 Google 服務待驗證項目](docs/test-results.md)
