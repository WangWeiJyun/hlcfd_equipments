# Google Sheets 資料庫架構

應用程式資料表各對應一個工作表，首列為欄名。所有列存入字串、布林或整數。主鍵在應用程式建立後固定，時間欄使用 ISO 8601 UTC 字串。配發日期是台灣日期 `YYYY-MM-DD`。

| 工作表 | 欄位 | 主鍵、參照與約束 |
| --- | --- | --- |
| `_FEM` | version, binding | 隱藏環境資訊，記錄架構版及專案、試算表、附件資料夾綁定。 |
| `Units` | id, name, active, staffQuota, staffActual, parentId, lat, lng | `id`。`lat`、`lng` 為管理員在戰力地圖標定的緯度與經度（小數第 5 位，須同時填寫或同時空白，限緯度 21～27、經度 118～123）；空白時地圖依單位名稱對應消防署開放資料的位置。停用以保留歷史。`staffQuota`、`staffActual` 為選填的編制與實際人數（0 至 100000），供依人數配發計算。`parentId` 為選填的上級單位（例如分隊隸屬大隊），須參照存在的單位且不可形成循環；有下轄單位的單位不可刪除。工作表的列順序即畫面順序，管理員可拖拉調整（`saveUnitOrder` 須送出全部單位；拖到其他單位底下時一併送出 `parents`，全部套用後檢查循環，失敗則整批不套用）。 |
| `Users` | email, role, unitId, active | `email` 不分大小寫。單位填報人須參照 `Units.id`。刪除帳號只移除此表的列，其他表的 `updatedBy`、`createdBy`、`by` 保留帳號文字，不參照 `Users`。 |
| `Groups` | id, name, measure, active, tag, note, baseName, refillName, perPerson, personalSet | `id`。同功能多廠牌的替代關係及共用計量單位。工作表列順序即功能群組順序，備份保留此順序。個人裝備共用每人配發量 `perPerson`（0～100000 整數，空白為未設定）；`personalSet` 為選填的個人裝備組合名稱（最多 40 字），同名的品項在配發標準中歸成一組。兩欄由 `savePersonalStandards` 一次儲存，修改群組其他欄位時保留。舊試算表及備份缺少此欄時讀作空白。`tag` 為選填標籤，可複選，以「、」串接，每個最多 60 字、最多 10 個。`baseName`、`refillName` 為選填的主件與耗材名稱（例如膠帶台、膠帶），須同時填寫或同時空白，最多 40 字；設定後該群組的需求與選品可分為全套、只買耗材或只買主件。已有只買耗材或只買主件的需求或選品時不可取消。 |
| `Equipment` | id, groupId, name, brand, model, price, active, note, tag, colors, basePrice, refillPrice, category, spec | 「品牌＋型號」與 `name` 擇一必填：有品牌與型號時以兩者為識別與主要顯示，`name` 可空白；副廠或沒有正式品牌型號時填 `name`。`spec` 為選填規格，最多 200 字。採購品項名稱為「品牌 型號（名稱）」或只有名稱。 `id`。`groupId` 為所屬功能群組，可多個，以「、」串接；空白代表未分組。共用任一群組（或同為未分組）的器材，品牌＋型號不可重複；只填名稱的器材名稱不可重複。`PlanItems` 已使用的群組不可從該器材移除。。`tag` 為型號自己的標籤（格式同 `Groups.tag`），篩選時與所屬功能群組的標籤合併；`colors` 為選填顏色清單，以「、」串接、最多 20 種，順序即第 1、2、3…色。`basePrice`、`refillPrice` 為選填的主件與耗材參考單價（整數或空白），採購選「只買主件」或「只買耗材」時帶入。`category` 為種類：`PROPERTY` 財產、`CONSUMABLE` 物品－消耗品、`DURABLE` 物品－非消耗品，空白為未分類；`price` 1 萬元以上一律存為 `PROPERTY`，1～9,999 元不可選 `PROPERTY`，`price` 為 0 時可先手動選。顯示時依單價判定（舊資料單價 1 萬元以上直接顯示財產）；採購選品與 CSV 依實際採購單價判定。 |
| `Kits` | id, name, active, tag, note, desc1, desc2, desc3 | `id`。系統，例如繩索救援系統；名稱唯一，`tag` 為選填用途標籤。固定分三級，`desc1`～`desc3` 為選填的各級定義（每級最多 500 字），由 `saveKitLayout` 的 `descriptions`（三個字串）一次儲存；未送出時保留原說明。 |
| `KitParts` | id, kitId, groupId, name, q1, q2, q3, length, colorCoded, basis, perPeople, note | `id`。系統內容，參照 `Kits`；工作表中的列順序即大清冊的顯示順序。`groupId` 有值時為固定功能群組（`name` 空白）；空白時為組合（`name` 為組合名稱，同系統不重複）。`q1`～`q3` 為第一至三級的數量（組合為組數，設 `length` 時為條數），0 至 10000，至少一級大於 0。`length` 為選填的每條長度（以功能群組計量單位計，1 至 100000），需要量為條數×長度；同系統同功能群組以長度區分不可重複。`colorCoded` 為布林值，表示各條依序以第 1、2、3…色區分；組合列不使用長度與顏色。`basis` 為空白、`QUOTA`（編制人數）或 `ACTUAL`（實際人數），設定時各級數量為每 `perPeople` 人的數量，單位需要量無條件進位；功能群組與組合列皆可使用。 |
| `KitOptions` | id, partId, name, active, note | `id`。組合的選項，參照 `KitParts` 中的組合列；同組合內名稱唯一。只有一個選項的組合為「套組」：大清冊可連同列一起送出每組內容，存成與組合同名的唯一選項（沿用既有選項 ID）；填報與採購未指定選項時自動採用唯一的啟用選項，CSV 不列出套組的選項名稱。有兩個以上選項時為擇一組合，各選項另行編輯。 |
| `KitOptionItems` | optionId, groupId, quantity | 複合主鍵 `optionId`＋`groupId`，參照 `KitOptions`、`Groups`；`quantity` 為每組需要的數量。 |
| `Recommendations` | id, unitId, groupId, quantity, updatedAt, updatedBy, kitId, sets | `id`。參照 `Units`，`groupId` 與 `kitId` 二擇一；系統列的 `quantity` 為建議等級 1～3，`sets` 為套數 1～99（例如訓練中心第三級 3 套；空白視為 1），功能群組列的 `sets` 空白。單位與項目組合唯一。建議配發大清冊以 `saveKitRecommendations` 一次送出多筆「單位＋系統＋等級」，等級 0 刪除該筆建議，整批驗證通過才套用。 |
| `Demands` | id, year, unitId, groupId, quantity, recommendedQuantity, exceptionReason, note, updatedAt, updatedBy, kitId, choices, scope, owned, sets, onHand | `id`。`sets` 為系統列的套數 1～99（申請等級 0 時空白）；等級與建議相同但套數較多時也須填理由。`onHand` 為功能群組全套需求的選填現有數量。系統列的 `owned` 與功能群組列的 `onHand` 儲存時同步寫入 `Stocks`（來源 `DEMAND`）。`owned` 為系統列的選填已有數量（各套合計），JSON 文字 `{"系統內容ID":數量}`（功能群組列為條數或個數，組合列為組數），填報時不可超過該級標準×套數；需補＝標準－已有，最少 0；空白代表全部需要。`scope` 為購買內容：空白為全套，`REFILL` 只買耗材，`BASE` 只買主件；只限設定主件與耗材的功能群組，系統列一律空白。只買耗材或主件的需求不比對建議配發量。`groupId` 與 `kitId` 二擇一。系統列的 `quantity` 為申請等級 0～3（0 為取消），`recommendedQuantity` 為當時建議等級，`choices` 為 JSON 文字 `{"組合ID":"選項ID"}`，須剛好涵蓋該級數量大於 0 的組合；功能群組列的 `choices` 為空白。年度、單位、項目與購買內容組合唯一。保留填報時的建議快照。每筆超量或高於建議等級的需求須有理由。 |
| `Quotes` | id, name, driveId, size, sha256, createdAt, createdBy, deletedAt | `id`。Drive ID 僅供伺服器端使用。軟刪除後保留檔名和稽核資訊。 |
| `QuoteEquipment` | quoteId, equipmentId | 複合主鍵，參照 `Quotes`、`Equipment`。 |
| `PlanKits` | id, planId, kitId, level, choices, quantity, unitId, owned, partIds, personalNeeds | `id`。`owned` 格式同 `Demands.owned`，依需求帶入時複製該單位的已有數量，系統需要量依需補計算；顏色代號視已有的條數為前幾色，需補從下一色開始。採購案選用的系統，參照 `Plans`、`Kits`；`level` 為 1～3，`choices` 格式同 `Demands`，`quantity` 為套數（依需求帶入時取需求的 `sets`），`owned` 為各套合計，需要量＝標準×套數－已有；同一採購案同一 `unitId` 的不同系統之間，同一功能群組的需要量取最大值（器材跨系統共用），同系統多列相加。新增或依需求帶入的列一律須有 `unitId`（`savePlanKits` 可一次為多個單位各加一列，整批驗證後套用）；舊資料中 `unitId` 空白的列仍可讀取，各自相加；`unitId` 為選填的單位（含依人數配發內容時必填）。採購頁「依單位補足系統」以該單位最新數量推算 `owned` 後加入。同採購案的「系統＋等級＋選項＋單位＋已有數量＋品項範圍」組合唯一。 |
| `Plans` | id, year, name, budget, status, version, updatedAt | `id`。草稿或已確認。版本號避免覆蓋他人的採購修改。 |
| `PlanItems` | id, planId, groupId, equipmentId, quantity, unitPrice, itemLabel, measure, scope, spare | `id`。`spare` 為其中備品數量（多買的部分），含在 `quantity` 內，0 至 `quantity`；系統需要量只計 `quantity − spare`。同案、同群組、同購買內容唯一（`scope` 格式同 `Demands`）；系統需要量只計全套選品；`itemLabel` 會附上購買內容，例如「（只買耗材：膠帶）」；`groupId` 必須是該器材所屬的群組之一。保留採購品項名稱及計量單位。 |
| `Allocations` | id, planItemId, unitId, quantity, date, unitName, createdAt, createdBy, kind, stockKey | `stockKey` 記錄這筆配發同步到 `Stocks` 的哪一列：空白為未同步（舊紀錄或存入局倉庫），`M` 為以計量單位計的列，數字為該每條長度的列（以條數計）。刪除配發時扣回；若之後已有調查或填報覆寫該列，則不再扣除。`id` 同時為重試交易鍵，僅可參照已確認的選品。保留單位名稱。`kind` 為用途：空白為一般配發（到分隊）、`SPARE` 備品發到分隊、`STORE` 備品存入局倉庫（`unitId` 空白、`unitName` 為「局倉庫」）、`TRANSFER` 局倉庫備品調撥到分隊。每項選品的一般配發不超過 `quantity − spare`，`SPARE`＋`STORE` 不超過 `spare`，`TRANSFER` 不超過 `STORE`；已有調撥時，存入紀錄不可刪到少於調撥量。 |
| `Stocks` | unitId, groupId, length, quantity, updatedAt, updatedBy, source | 複合主鍵 `unitId`＋`groupId`＋`length`，參照 `Units`、`Groups`。各單位器材的最新數量：`length` 空白時 `quantity` 以功能群組計量單位計，有每條長度時以條數計。`source` 為 `SURVEY`（調查回報，覆寫）、`DEMAND`（需求填報的已有或現有數量，覆寫）或 `ALLOCATION`（配發增減）。配發時若該單位系統標準中此器材只有一種每條長度且可整除，改記到該長度的列。 |
| `Surveys` | id, title, kits, groups, unitIds, dueDate, status, note, createdBy, createdAt, creatorUnitId | `id`。調查：`kits`、`groups` 為範圍內的系統與功能群組 ID（以「、」串接），範圍內器材為系統內所有功能群組（含組合選項的器材，依每條長度分列）與指定功能群組，須為 1～300 項。`unitIds` 為調查對象。`status` 為 `OPEN` 或 `CLOSED`。`creatorUnitId` 為大隊帳號發起時的大隊，只能調查轄下單位。發起人或管理員可結束、重新開放或刪除。 |
| `SurveyReplies` | surveyId, unitId, answeredAt, answeredBy | 複合主鍵 `surveyId`＋`unitId`。單位回報時須填範圍內每一項，數量寫入 `Stocks`（來源 `SURVEY`），可在調查進行中修改；管理員可代填。刪除調查時一併刪除回覆，`Stocks` 保留。 |
| `Audit` | id, action, entityId, by, at | `id`。保留主要資料異動時間、動作、資料識別碼及帳號。 |

`Groups`、`Equipment`、`Kits`、`KitParts`、`KitOptions` 的 `note` 為選填備註，最多 500 字。

**採購範圍**：`PlanKits.partIds` 是排序後的系統內容 ID 陣列（JSON），空白代表整套系統，舊資料沿用。組合以整列納入。個人裝備以同表記錄，每採購案每單位一列；`kitId`、`level`、`choices`、`owned` 與 `partIds` 為空，`quantity` 為 1。`personalNeeds` 保存功能群組 ID 對應採購數量的 JSON，每項為加入當時的實際人數乘以每人配發量。兩個新增欄位依下述方式自動補入試算表及舊備份。

**欄位新增與搬遷**：架構版 1 之後新增的欄位一律加在表格最後，並列於 `Domain.js` 的 `addedColumns`。讀取舊試算表時，缺少的新增欄位視為空白；該表下次寫入時會自動補上欄名與欄位，不需手動搬遷。匯入舊備份時也會先補上空白欄位再驗證。目前新增的欄位為各層級的 `note`、`Recommendations.sets`、`Demands.sets`、`Demands.onHand`、`Allocations.stockKey`、`Kits.desc1`～`Kits.desc3`、`Units.lat`、`Units.lng`、`Groups.personalSet`、`Equipment.tag`、`Equipment.colors`、`Equipment.basePrice`、`Equipment.refillPrice`、`Groups.baseName`、`Groups.refillName`、`Demands.scope`、`PlanItems.scope`、`Demands.owned`、`PlanKits.owned`、`PlanItems.spare`、`Allocations.kind`、`Equipment.category`、`Equipment.spec`、`Units.parentId`、`Units.staffQuota`、`Units.staffActual`、`Groups.tag`、`KitParts.basis`、`KitParts.perPeople`、`PlanKits.unitId`、`KitParts.length`、`KitParts.colorCoded`、`Recommendations.kitId`、`Demands.kitId` 與 `Demands.choices`。後來新增的資料表 `Kits`、`KitParts`、`KitOptions`、`KitOptionItems`、`PlanKits`、`Stocks`、`Surveys`、`SurveyReplies` 列於 `addedTables`：舊試算表沒有這些工作表時視為空表，第一次寫入時自動建立；舊備份缺少時以空表匯入。

介面上的刪除直接移除對應的列，並寫入 `Audit`。清冊列被其他表參照時拒絕刪除；刪除採購案時一併移除其 `PlanItems`。

`Domain.js` 定義資料欄位及規則，`Application.js` 執行角色範圍、PDF 寫入及備份格式驗證。`Code.js` 使用 `LockService` 將同一專案的操作序列化，並將每次業務操作變更的表格資料送入單次 Sheets API `batchUpdate`。資料以明確的 Sheets 數值類型寫入，使用者文字保持字面值。

Drive 與 Sheets 分別提交。PDF 上傳或還原遇到提交錯誤時，應用程式會確認檔案是否已綁定，再嘗試回收未關聯的檔案。刪除先在 Sheets 標記，再嘗試移至 Drive 垃圾桶。讀取或刪除附件時會核對專用資料夾。請用應用程式管理資料，直接編輯後端試算表會繞過應用程式驗證。

備份版本為 1，包含 `environment`、時間、所有業務表列與 PDF Base64 內容。備份捨去 Drive ID。驗證與還原成功後重建附件 ID，其他業務主鍵保留。
