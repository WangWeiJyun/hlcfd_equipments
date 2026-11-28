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

## 個人 Gmail 的 DEV 設定

這個流程會在選定的 Gmail 帳號建立一份名為 `FireEquipmentManagement DEV` 的試算表及其繫結的 Apps Script 專案。Web App 限擁有者存取，以存取者身分執行。本人使用初始管理員角色。教官團與分隊等多角色操作可在模擬預覽中測試。

1. 在 DEV 工作分支開啟同一個 Codespace。以選定帳號開啟個人設定，啟用 Google Apps Script API。[Apps Script 使用者設定](https://script.google.com/home/usersettings)
2. 在 Codespaces 終端機輸入下列指令，並將範例 email 換成選定的地址。工具會啟動 clasp 授權並核對電子郵件。Google 授權結束後，若 clasp 要求貼上重新導向網址，請貼回發起授權的終端機。

   ```sh
   npm run setup:personal-dev -- your-account@gmail.com
   ```

   當終端機顯示 `After authorizing, copy the URL from your browser and paste it here:`，代表 clasp 正等候你手動帶回 Google 的授權結果。完成 Google 授權後，即使瀏覽器顯示 `localhost` 拒絕連線，仍可從網址列複製完整網址，只貼回發起授權的 clasp 終端機。這個步驟僅適用於上述 Google 授權提示。平常在 Codex 雲端聊天開發及跑模擬測試，可以直接使用 GitHub 開發分支。

3. 以同一個 Google 帳號開啟指令印出的 DEV 編輯器網址，執行 `initializePersonalDev` 並完成首次 Google 授權。此步驟建立專用 PDF 資料夾、設定台北時區及載入模擬資料。成功後執行記錄會顯示「已完成 DEV 環境初始化」。
4. 在 Apps Script 編輯器選「部署 → 測試部署作業」，選擇網頁應用程式並開啟測試網址。以擁有者確認首頁顯示開發環境，並在「建議配發量」查閱東區分隊的 2 條救援繩、6 個鉤環及 1 個滑輪。

**換裝置接續**時，使用同一個 Codespace。更新工作分支後，重跑步驟 2 會同步同一份 DEV 專案。個人版產物、帳號及專案 ID 保存在 Git 忽略的 `.personal-dev/`。如需更換 Codespace，可私下保留其中的 `.clasp.json` 及 `owner.json`，在新 Codespace 的同一路徑還原後重新授權。

**若建立時中斷**且僅有 `owner.json`，先到選定帳號的 Drive 核對是否已產生上述試算表。若確定沒有產生，再移除這個未完成的本機 `owner.json` 並重跑。若已有試算表，從該表「擴充功能 → Apps Script」取得指令碼 ID，從試算表網址取得試算表 ID。將以下內容存成 `.personal-dev/.clasp.json`，替換兩個 ID 並重跑步驟 2。

```json
{ "scriptId": "該份DEV的指令碼ID", "parentId": "該份DEV試算表ID", "rootDir": "source" }
```

## Google Workspace 網域的 DEV 設定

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

此開發分支的 Codespaces 容器會安裝 Git LFS。如果既有 Codespace 在切換分支時顯示 `'git-lfs' was not found on your path`，請在該 Codespace 的終端機執行：

```sh
sudo apt-get update && sudo apt-get install -y git-lfs && git lfs version
```

若目前已在 `feat/fire-equipment-mvp`，接著執行 `git pull --ff-only origin feat/fire-equipment-mvp`，再繼續安裝專案依賴和設定 DEV。

最低需求為 Node.js 22、npm 與 Git，依賴鎖定在 `package-lock.json`，包括 clasp 3.4.1 與 Playwright Core。雲端或本機可直接安裝相依套件。Chromium 可使用環境既有的執行檔，或由 Playwright 安裝。詳見 [測試紀錄](test-results.md)。
