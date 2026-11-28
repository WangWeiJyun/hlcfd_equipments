# 消防局器材需求管理系統 | FireEquipmentManagement

使用 Google Apps Script Web App、Google Sheets、Google Drive 與原生 HTML/CSS/JavaScript。這是使用模擬資料的初版，支援器材清冊、教官團建議配發量、單位需求、PDF 估價單、採購、配發及備份搬遷。

## 在線上接續開發

初版程式位於 [feat/fire-equipment-mvp 開發分支](https://github.com/WangWeiJyun/hlcfd_equipments/tree/feat/fire-equipment-mvp)。開啟 Codespace 後，先用 `git branch --show-current` 確認分支。若 `npm` 回報找不到 `package.json`，請先確認目前在這個分支的專案根目錄。

使用 Codex 雲端聊天或 Claude Code 時，可直接指定上面的儲存庫與分支來開發及執行模擬測試。若要接續某個 Codespace 裡尚未推送的檔案或使用該處的 clasp 授權，請開啟原來的 Codespace。

本專案使用 [GitHub 私有儲存庫](https://github.com/WangWeiJyun/hlcfd_equipments) 同步。在電腦、筆電或手機上，可開啟 GitHub 的工作分支檢視進度。需要瀏覽器中的編輯器與終端機時，從該分支的 **Code → Codespaces** 建立開發環境。儲存庫內已配置 Node.js、依賴安裝與 3000 埠轉送。實際使用需有帳號的 Codespaces 權限與配額。

- **Codex** 開啟同一儲存庫的工作分支，閱讀 [AGENTS.md](AGENTS.md)。
- **Claude Code** 可在已安裝並登入 Claude Code 的終端機使用同一儲存庫。支援 GitHub 的 Claude Code 網頁版也可選擇同一儲存庫。專案的 [CLAUDE.md](CLAUDE.md) 匯入相同的協作指引。
- 多人或多代理同時改程式時，各自從同一基準提交開分支，用 PR 合併。跨裝置接續時，推送自己的分支並在下一台裝置切換到該分支。

個人 Gmail 可在 Codespaces 以 `npm run setup:personal-dev -- 你的Gmail地址` 建立限擁有者使用的 Google 開發環境。[個人 Gmail 設定](docs/environment.md#個人-gmail-的-dev-設定)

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
- [開發環境設定、clasp 與跨帳號搬遷](docs/environment.md)
- [測試結果及 Google 服務待驗證項目](docs/test-results.md)
