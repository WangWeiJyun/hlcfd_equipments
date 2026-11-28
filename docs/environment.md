# 開發環境與跨帳號搬遷

## 資源區分

| 資源 | 開發 DEV | 正式 PROD |
| --- | --- | --- |
| Apps Script | 獨立專案，允許載入模擬清冊 | 獨立專案，初始資料庫為空 |
| Google Sheets | DEV 專用空白試算表 | PROD 專用空白試算表 |
| Google Drive | DEV 專用空白附件資料夾 | PROD 專用空白附件資料夾 |
| Web App | 測試部署或開發部署 | 取得明確授權並另行建立的版本化部署 |
| Git 與 CI | 同一來源儲存庫及模擬測試 | 依已核准版本管理，CI 無部署步驟 |

應用程式會為專案、試算表及資料夾寫入綁定。請用獨立的資源初始化每個環境。若用標準 Google Cloud 專案，須在相應專案啟用 Google Sheets API。Apps Script 的進階 Sheets 服務已宣告於 manifest。

## 開發 Web App 設定

本機與 Codespaces 模擬預覽可以直接啟動。如需驗證 Google 服務，使用有測試權限的 Google Workspace 帳號及模擬資料執行下列步驟：

1. 先由系統建置者選擇 DEV 資源擁有者，在 Google 帳號選擇畫面核對電子郵件地址。以該帳號在 Google Apps Script 建立 DEV 專案，並建立專用空白試算表和專用空白 Drive 資料夾。試算表時區設為台北。部署者需有試算表與資料夾的管理權限。
2. 啟用登入帳號的 [Apps Script API](https://script.google.com/home/usersettings)。於專案根目錄執行下列指令。遠端終端機可使用 `npm run clasp -- --user fem-dev login --no-localhost` 完成 OAuth 流程。

   ```sh
   npm ci
   cp config/clasp.dev.example.json apps-script/.clasp.dev.json
   npm run clasp -- --user fem-dev login
   npm run clasp -- --user fem-dev show-authorized-user
   ```

3. 核對 clasp 顯示的電子郵件與選定的 DEV 帳號相同，再將 `apps-script/.clasp.dev.json` 的 `scriptId` 設為 DEV 專案 ID。此設定及 OAuth 憑證透過 Git 忽略規則保留在使用者環境。用下列指令核對檔案範圍，再將程式同步至已確認的 DEV 專案：

   ```sh
   npm run clasp -- status
   npm run clasp -- --user fem-dev push
   ```

4. 在 Apps Script 專案設定的 **指令碼屬性** 設定以下值。

   | 屬性 | DEV 設定 |
   | --- | --- |
   | `ENVIRONMENT` | `DEV` |
   | `SPREADSHEET_ID` | DEV 專用試算表的 ID |
   | `ATTACHMENT_FOLDER_ID` | DEV 專用資料夾的 ID |
   | `BOOTSTRAP_ADMIN_EMAIL` | 初始化者本人的 Workspace 帳號 |
   | `SEED_DEMO` | `true` 載入模擬清冊、角色帳號及東區分隊繩索救援器材的建議配發量。空白還原目標使用 `false`。 |

5. 由初始化者在 Apps Script 編輯器執行 `initializeEnvironment`，完成 Google 授權。初始化會設定 `FEM_BINDING`，可在同一組資源重跑確認。範例帳號使用 `example.invalid`，在 DEV Web App 測試角色時，請由管理員加入已核准的測試 Workspace 帳號。
6. 以 Web App 建立開發部署，執行身分選擇部署者，存取範圍限同 Google Workspace 網域。Apps Script 依 `Session.getActiveUser().getEmail()` 辨識查詢者，無法取得 email 時會拒絕操作。用開發版本實測不同角色，確認網域政策會提供身分。測試不同角色時，可使用網域內的版本化 DEV 部署網址，Apps Script 的「測試部署」網址僅提供給有專案編輯權限的測試者。

Google 試算表及 Drive 資料夾存取限維護人員，操作人員透過 Web App 工作。OAuth Scope 涵蓋 Apps Script 存取試算表與附件所需的 Google 服務。切換裝置或 Claude Code 工作階段時，由各自的環境透過 Google OAuth 登入，需要時重建 DEV 的本機設定。

## 跨帳號搬遷

1. 由來源管理員在「帳號與備份」下載 JSON。備份包含應用程式帳號、表格紀錄與未刪除的 PDF，請放在有存取管控的位置。搬遷期間宜暫停來源資料修改以便核對。
2. 由目標帳號以相同程式版本建立同環境類型的全新 Apps Script、空白試算表、空白 Drive 資料夾。將目標帳號設為初始管理員、設定 `SEED_DEMO=false` 並初始化。
3. 登入目標 Web App，在「帳號與備份」選擇 JSON 並按「驗證並還原」。系統先驗證環境、架構版本、鍵值、業務約束及 PDF 雜湊，再於目標資料夾重建附件，保留資料的業務識別碼。目標管理員仍保有管理權限。備份匯入限空白資料庫。
4. 由目標管理員檢核需求、建議量、採購配發歷史、PDF 檔案及角色。若遷移到另一網域，新增可登入的目標帳號，並按需要停用來源帳號。舊帳號仍可作為歷史操作者名稱。
5. 在需要切換 Web App 時，將目標部署網址提供給獲授權的使用者。這份備份涵蓋應用程式資料，程式碼由 Git 同步，指令碼屬性及部署由目標重新設定。

## 開發工具與測試

最低需求為 Node.js 22、npm 與 Git，依賴鎖定在 `package-lock.json`，包括 clasp 3.4.1 與 Playwright Core。雲端或本機可直接安裝相依套件。Chromium 可使用環境既有的執行檔，或由 Playwright 安裝。詳見 [測試紀錄](test-results.md)。
