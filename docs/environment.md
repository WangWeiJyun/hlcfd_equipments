# 開發環境與跨帳號搬遷

## 資源區分

| 資源 | 開發 DEV | 正式 PROD |
| --- | --- | --- |
| Apps Script | 獨立專案，允許載入模擬清冊 | 獨立專案，初始資料庫為空 |
| Google Sheets | DEV 專用空白試算表 | PROD 專用空白試算表 |
| Google Drive | DEV 專用空白附件資料夾 | PROD 專用空白附件資料夾 |
| Web App | 測試部署或開發部署 | 版本化部署；個人 Gmail 正式版於合併到 `main` 後自動更新 |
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

## 教官團與分隊的 Gmail 試用版

使用已在私人 DEV 驗證的試算表、附件資料夾與模擬清冊。擁有者先在私人 DEV 的「帳號與備份」新增成員 Gmail 並勾選「啟用」。教官選「教官團」，分隊選「單位填報人」，並分別指定帳號使用的單位。名單與試算表留在 Google 帳號內。擁有者自行將試用網址提供給要參與的成員。

1. 在已綁定的原 Codespace 更新 `feat/fire-equipment-mvp`，執行 `npm run deploy:pilot -- 你的Gmail地址`。此指令需要現有的 `fem-dev` clasp 授權。
2. 指令核對帳號及私人 DEV 綁定，建立或更新版本化部署，回讀版本內容與部署清單後印出主系統的 `/exec`。版本化期間工具會暫時更新編輯器中的原始碼，請待指令結束再編輯、同步或使用 `/dev`。結束時會還原發版前的私人 DEV 原始碼。若作業中斷，保留 `.personal-dev/pilot-release/`，從同一個 Codespace 重跑以恢復；遇到其他人的遠端修改時先核對差異。
3. 分享完整試用網址。同仁首次到登入畫面按「申請帳號」，選擇所屬消防單位並填個人 Gmail。驗證信箱後確認單位、填姓名與職稱，再送出申請。預設需由管理員在「帳號與備份」核准。再次登入只需輸入登記信箱及信中的驗證碼。也可使用直接開啟申請畫面的網址，例如 Apps Script 的 `…/exec?signup` 或網頁入口的 `…/?signup#api=部署ID`。驗證碼 10 分鐘內有效，每組最多輸錯 5 次，重寄須間隔 1 分鐘。
4. 用教官帳號確認可維護清冊與建議量，再用分隊帳號確認只能填報與查閱自己的分隊。可用未列入名單的信箱確認收不到驗證碼，或停用已登入的測試帳號，重新載入驗證權限。成員只需 Web App 的網址，試算表與附件資料夾維持擁有者私人權限。

**發布更新與回復**　從同一個 Codespace 更新經測試的原始碼，重跑相同發布指令。部署說明「FEM DEV 教官分隊試用」供工具辨識原部署；內容相同會沿用既有版本。記錄更新前後的版本號與 Git 提交。回復時在 Apps Script「部署 → 管理部署作業」編輯原試用部署，改回先前已驗證的版本。保留原部署 ID 即可沿用網址。改用信箱驗證碼後，舊的「FEM DEV Google 登入」及「FEM PROD Google 登入」部署已不再使用，可在管理部署作業中封存。

網頁部署允許任何人開啟（不需 Google 帳號），以擁有者身分執行。登入時由擁有者的 Gmail 以 MailApp 寄出驗證碼，個人 Gmail 每日約可寄 100 封。登入憑證只以雜湊值存在指令碼屬性，每次業務操作都核對成員名單、角色及單位。程式新增寄信權限時，擁有者須在私人專案編輯器執行一次 `initializePersonalDev` 並同意授權，否則網頁會無法使用。

## 從 GitHub 部署個人 DEV（手機可用）

完成上面的個人 DEV 設定後，可改由 GitHub Actions 的 `Deploy personal DEV` 工作流程同步私人 DEV，並更新教官與分隊試用版。網址與在 Codespace 執行 `npm run deploy:pilot` 相同。工作流程只能手動觸發，會先通過 `npm run check` 與 `npm test` 才部署。

**一次性設定**（在原 Codespace 執行，需已能成功執行 `npm run deploy:pilot`）：

1. 匯出部署設定。內容包含 DEV 擁有者、專案 ID，以及 `clasp fem-dev` 的 Google 長效授權；只會取 `fem-dev` 這組授權，不含其他 clasp 帳號。

   ```sh
   npm run ci:export-deploy
   ```

2. 開啟 `.personal-dev/github-secret.txt`，複製整行內容。
3. 在 GitHub 儲存庫的 **Settings → Secrets and variables → Actions → New repository secret**，名稱填 `FEM_DEV_DEPLOY`，貼上內容後儲存。
4. 刪除 `.personal-dev/github-secret.txt`。

**部署**：在 GitHub 網頁或 GitHub 手機 App 開啟 **Actions → Deploy personal DEV → Run workflow**，選擇分支及部署範圍。`pilot-and-dev` 同步私人 DEV 並更新試用版；`dev-only` 只同步私人 DEV。完成後，記錄中的最後一行是試用版網址。

**安全與撤銷**：這份授權可存取 DEV 帳號的 Apps Script、試算表與雲端硬碟，請只用於專門開發用的 Gmail。能修改此儲存庫工作流程的人都能使用這個 Secret，新增協作者前請先評估。不再使用或懷疑外流時，到該帳號的 [Google 帳號第三方存取權](https://myaccount.google.com/connections) 移除 clasp 的授權，並刪除 `FEM_DEV_DEPLOY`。在 Codespace 重新登入 clasp 後，可重做一次性設定。

## 個人 Gmail 正式版

正式版放在與 DEV 相同的開發用 Gmail，但使用另一份 `FireEquipmentManagement PROD` 試算表、Apps Script 專案及附件資料夾，不載入模擬資料。成員以名單上的信箱收驗證碼登入，由管理員依名單指派角色。正式版沿用 Codespace 中已登入的 `clasp fem-dev` 授權，不需另行登入。

**一次性建立**（在原 Codespace，已能執行 `npm run deploy:pilot` 的環境）：

1. 更新到最新的 `main`，安裝相依套件，再建立正式版專案。指令會建立正式試算表與 Apps Script 專案，並印出編輯器網址。

   ```sh
   git checkout main && git pull --ff-only origin main
   npm ci
   npm run setup:personal-prod -- your-account@gmail.com
   ```

2. 以同一個 Gmail 開啟印出的編輯器網址，執行 `initializePersonalDev` 並完成 Google 授權。成功後執行記錄會顯示「已完成 PROD 環境初始化」。
3. 發布正式版並取得固定網址：

   ```sh
   npm run deploy:prod -- your-account@gmail.com
   ```

4. 匯出正式版部署設定，開啟 `.personal-prod/github-secret.txt` 複製整行，存成 Actions Secret `FEM_PROD_DEPLOY`，再刪除該檔。

   ```sh
   npm run ci:export-prod
   ```

5. 以初始管理員（建立正式版的 Gmail）收驗證碼登入正式版網址，在「帳號與備份」新增你平常使用的帳號為系統管理員，再新增消防單位、教官與分隊成員；在「器材主清冊」與「建議配發量」建立實際資料。

**之後的更新**：PR 合併到 `main` 時，`Deploy production` 工作流程會先執行靜態檢查、單元測試與瀏覽器流程，全部通過才同步私人正式版並更新同一個網址。網址與版本號會寫在該次執行的摘要。尚未設定 `FEM_PROD_DEPLOY` 時只執行測試並略過部署。也可在 **Actions → Deploy production → Run workflow** 手動重跑。

**回復**：發現新版有問題時，在正式版 Apps Script「部署 → 管理部署作業」編輯「FEM PROD 正式版」，改回前一個版本即可立即恢復，網址不變；之後再修正程式並合併。資料不會因部署回復而改變。重要異動前，請在「帳號與備份」下載備份 JSON，保存在有存取管控的位置，勿提交到 Git。

## 用已登入的手機核准電腦登入

1. 電腦開啟正式版或試用版的完整網址，按「用手機掃碼登入」。
2. 使用已登入同一版的手機掃描 QR Code。核對配對碼、登入帳號及環境後，按「核准登入」。
3. 若相機開到另一個瀏覽器，回到手機原先已登入的系統，從「我的帳號 → 核准電腦登入」輸入配對碼。配對碼過期時，可在電腦重新產生。

電腦會在核准後自動進入系統。首次登入手機時，仍可使用原有的信箱驗證碼。

## 一般瀏覽器試用入口（先選 Google 帳號）

Chrome 同時登入多個 Google 帳號時，直接開 Apps Script 的 `/exec` 網址，有時在系統載入前就顯示「無法打開這個檔案」，無痕視窗則可以開啟。試用入口先開 Google 官方的帳號選擇頁，使用者選好自己的 Gmail 後，再返回同一個 `/exec` 網址。這是**待實機驗證**的改善方式：Google 不一定採用所選帳號，若仍失敗，請改用下一節的外部網頁入口或無痕視窗。

- 入口格式為 `https://accounts.google.com/AccountChooser?continue=<編碼後的 /exec 網址>`。沿用現有部署 ID，不需要重新部署，也不改變部署權限；原始 `/exec` 網址照常可用。
- 系統登入使用登記信箱的驗證碼，並依名單檢查角色與單位。目前系統內沒有另外開啟的 Google 驗證分頁，因此只需要處理 `/exec` 這個入口。
- `npm run deploy:pilot` 與 `npm run deploy:prod` 發布後會同時印出「一般瀏覽器試用入口」與「原始 /exec 網址」。
- 已發布的網址可直接產生試用入口，不必為了取得連結重新部署。只接受 Google Apps Script 的 HTTPS `/exec` 網址（含 Workspace 的 `/a/macros/<網域>/s/…/exec`），不接受查詢參數。以下為模擬部署 ID，請換成實際的 `/exec` 網址，實際網址不要寫入 Git：

  ```sh
  npm run entry:link -- https://script.google.com/macros/s/AKfycbSIMULATED-deployment_ID0000000000/exec
  ```

**傳給同仁的測試說明**（請保持平常已登入多個 Gmail 的一般 Chrome 視窗，不開無痕、不登出其他帳號）：

1. 點開管理員提供的「試用入口」連結，在 Google 帳號選擇頁點你自己的 Gmail。
2. 回到器材系統後，輸入同一個 Gmail 收驗證碼並登入。
3. 教官確認能進入「建議配發量」並修改；分隊填報人確認只能填報自己分隊的需求。
4. 若失敗，請截圖並告知卡在哪一步：①開啟連結後就出現 Google 錯誤頁、②Google 帳號選擇頁、③回到系統後無法完成登入。

## 外部網頁入口（不受 Chrome 登入帳號影響）

Chrome 同時登入機關帳號與個人 Gmail 時，直接開 `script.google.com` 的網址會帶著目前的 Google 帳號，可能出現 Google 錯誤頁；手機瀏覽器同時登入多個 Google 帳號時也一樣。外部網頁入口把同樣的畫面放在 GitHub Pages，呼叫正式版時不帶任何 Google 帳號 Cookie，因此不論電腦或手機（iPhone、Android 的各種瀏覽器）登入哪些 Google 帳號，都能進入器材系統，以登記信箱的驗證碼登入。原本的正式版網址照常可用。

網頁只含畫面程式，不含部署網址或任何資料；部署網址由連結的 `#api=` 帶入（`#` 後面的部分不會送到 GitHub），瀏覽器也會記住。網址列會一直保留 `#api=部署ID`，所以書籤、分享連結及手機「加入主畫面」的捷徑都能直接開啟（iPhone 主畫面捷徑不共用 Safari 的儲存，需要網址本身帶著部署 ID）。只接受 `https://script.google.com/macros/s/…/exec` 格式的網址，避免登入憑證被送到其他網站。

**一次性設定**（儲存庫擁有者）：

1. 儲存庫 **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**。免費帳號只有公開儲存庫能使用 Pages；私有儲存庫需要 GitHub Pro 或組織的付費方案。

   改為公開前的確認事項：儲存庫只有程式、文件與模擬資料，估價、採購與配發等實際資料只在正式版的 Google 試算表與雲端硬碟，登入後依角色控管。提交紀錄的作者信箱會公開。部署工作流程已遮蔽執行日誌中的部署網址與專案 ID；改為公開前的舊執行紀錄仍含正式版網址，可在 **Actions** 刪除那些執行紀錄。
2. **Settings → Secrets and variables → Actions → Variables** 新增 `FEM_PAGES`，值為 `true`。未設定時 `Publish web entry` 工作流程會略過。
3. 合併到 `main` 後（或在 **Actions → Publish web entry → Run workflow** 手動執行），網頁會發布到 `https://<帳號>.github.io/<儲存庫>/`。
4. 以 `https://<帳號>.github.io/<儲存庫>/#api=https://script.google.com/macros/s/<部署ID>/exec` 開啟（也可只貼部署 ID），網址列會整理成 `…/#api=<部署ID>`。把這個網址加入書籤，或在手機用「分享 → 加入主畫面」（iPhone Safari）、「⋮ → 加到主畫面」（Android Chrome）建立捷徑；也可把同一個連結傳給名單上的成員。

本機可執行 `npm run build:web` 產生 `dist/web/index.html` 與 `dist/web/favicon.png`。GitHub Pages 與 Apps Script 入口的書籤及分頁使用同一張圖示。若 Chrome 仍顯示地球，開啟原書籤後重新整理，讓瀏覽器更新圖示快取。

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

1. 由來源管理員在「帳號與備份」下載 JSON。備份包含應用程式帳號、表格紀錄、未刪除的 PDF 與器材照片，請放在有存取管控的位置。搬遷期間宜暫停來源資料修改以便核對。
2. 由目標帳號以相同程式版本建立同環境類型的全新 Apps Script、空白試算表、空白 Drive 資料夾。將目標帳號設為初始管理員、設定 `SEED_DEMO=false` 並初始化。
3. 登入目標 Web App，在「帳號與備份」選擇 JSON 並按「驗證並還原」。系統先驗證環境、架構版本、鍵值、業務約束及 PDF 雜湊，再於目標資料夾重建 PDF 與照片，保留資料的業務識別碼。目標管理員仍保有管理權限。備份匯入限空白資料庫。
4. 由目標管理員檢核需求、建議量、採購配發歷史、PDF 檔案及角色。若遷移到另一網域，新增可登入的目標帳號，並按需要停用來源帳號。舊帳號仍可作為歷史操作者名稱。
5. 在需要切換 Web App 時，將目標部署網址提供給獲授權的使用者。這份備份涵蓋應用程式資料，程式碼由 Git 同步，指令碼屬性及部署由目標重新設定。

## 開發工具與測試

此開發分支的 Codespaces 容器會安裝 Git LFS。如果既有 Codespace 在切換分支時顯示 `'git-lfs' was not found on your path`，請在該 Codespace 的終端機執行：

```sh
sudo apt-get update && sudo apt-get install -y git-lfs && git lfs version
```

若目前已在 `feat/fire-equipment-mvp`，接著執行 `git pull --ff-only origin feat/fire-equipment-mvp`，再繼續安裝專案依賴和設定 DEV。

最低需求為 Node.js 22、npm 與 Git，依賴鎖定在 `package-lock.json`，包括 clasp 3.4.1 與 Playwright Core。雲端或本機可直接安裝相依套件。Chromium 可使用環境既有的執行檔，或由 Playwright 安裝。詳見 [測試紀錄](test-results.md)。

## 全局整合的容量規劃

現行 Apps Script Web App 以部署者身分執行。個人 Gmail 的 MailApp 每日寄信配額為 100 個收件人，Google Workspace 一般為 1,500 個。每次寄送與重寄都計入；換信箱需寄給兩個地址。Apps Script 每次執行上限 6 分鐘，單一執行使用者同時最多 30 個執行工作。[Apps Script 配額](https://developers.google.com/apps-script/guides/services/quotas) [執行身分](https://developers.google.com/apps-script/guides/web#permissions)

現行器材系統每次讀取會批次載入業務表，寫入會以指令碼鎖依序處理。Sheets API 預設每個使用者每個專案每分鐘可作 60 次讀取、60 次寫入。即使資料仍在單一試算表的容量內，集中填報時也可能出現等待或超過配額。評估時以尖峰同時登入人數、當日驗證碼寄送量、尖峰讀寫頻率及各模組的資料增量估算。[Sheets API 使用限額](https://developers.google.com/workspace/sheets/api/limits)

全局共用平台可採支援信箱驗證碼的身分服務、PostgreSQL 與各模組的角色權限。先在既有器材系統維護永久帳號識別碼與單位 ID，之後由共用身分服務對應既有帳號及組織權限。Apps Script 可用於報表產生、定期匯出與試算表整合。[Supabase 信箱驗證碼](https://supabase.com/docs/guides/auth/auth-email-passwordless) [PostgreSQL 逐列權限](https://supabase.com/docs/guides/database/postgres/row-level-security)
