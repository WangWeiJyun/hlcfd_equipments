# Google Sheets 資料庫架構

應用程式資料表各對應一個工作表，首列為欄名。所有列存入字串、布林或整數。主鍵在應用程式建立後固定，時間欄使用 ISO 8601 UTC 字串。配發日期是台灣日期 `YYYY-MM-DD`。

| 工作表 | 欄位 | 主鍵、參照與約束 |
| --- | --- | --- |
| `_FEM` | version, binding | 隱藏環境資訊，記錄架構版及專案、試算表、附件資料夾綁定。 |
| `Units` | id, name, active | `id`。停用以保留歷史。 |
| `Users` | email, role, unitId, active | `email` 不分大小寫。單位填報人須參照 `Units.id`。刪除帳號只移除此表的列，其他表的 `updatedBy`、`createdBy`、`by` 保留帳號文字，不參照 `Users`。 |
| `Groups` | id, name, measure, active, tag | `id`。同功能多廠牌的替代關係及共用計量單位。`tag` 為選填的用途標籤，最多 60 字。 |
| `Equipment` | id, groupId, name, brand, model, price, active | `id`。`groupId` 空白代表未分組，否則參照 `Groups`。同群組（或同為未分組）品牌與型號不可重複。已被 `PlanItems` 使用的器材不可變更 `groupId`。 |
| `Kits` | id, name, active, tag | `id`。功能需求，以套計；名稱唯一，`tag` 為選填用途標籤。 |
| `KitSets` | id, kitId, name, active | `id`。功能需求的方案，參照 `Kits`；同功能需求內名稱唯一，所屬功能需求固定。 |
| `KitSetItems` | setId, groupId, quantity | 複合主鍵 `setId`＋`groupId`，參照 `KitSets`、`Groups`；`quantity` 為每套需要的數量。方案已用於 `PlanSets` 後內容不可更改。 |
| `Recommendations` | id, unitId, groupId, quantity, updatedAt, updatedBy, kitId | `id`。參照 `Units`，`groupId` 與 `kitId` 二擇一，分別參照 `Groups`、`Kits`；單位與項目組合唯一。 |
| `Demands` | id, year, unitId, groupId, quantity, recommendedQuantity, exceptionReason, note, updatedAt, updatedBy, kitId, setId | `id`。`groupId` 與 `kitId` 二擇一；填報功能需求時 `setId` 必須是該功能需求的方案，填報功能群組時為空白。年度、單位與項目組合唯一。保留填報時的建議量快照。空白建議量表示當時沒有設定，整數 0 表示建議不配發。每筆超量需求須有理由。 |
| `Quotes` | id, name, driveId, size, sha256, createdAt, createdBy, deletedAt | `id`。Drive ID 僅供伺服器端使用。軟刪除後保留檔名和稽核資訊。 |
| `QuoteEquipment` | quoteId, equipmentId | 複合主鍵，參照 `Quotes`、`Equipment`。 |
| `PlanSets` | id, planId, setId, quantity | `id`。採購案選用的方案及套數，參照 `Plans`、`KitSets`；同採購案同方案唯一，同功能需求可有多個方案。 |
| `Plans` | id, year, name, budget, status, version, updatedAt | `id`。草稿或已確認。版本號避免覆蓋他人的採購修改。 |
| `PlanItems` | id, planId, groupId, equipmentId, quantity, unitPrice, itemLabel, measure | `id`。同案同群組唯一。保留採購品項名稱及計量單位。 |
| `Allocations` | id, planItemId, unitId, quantity, date, unitName, createdAt, createdBy | `id` 同時為重試交易鍵，僅可參照已確認的選品。保留單位名稱。 |
| `Audit` | id, action, entityId, by, at | `id`。保留主要資料異動時間、動作、資料識別碼及帳號。 |

**欄位新增與搬遷**：架構版 1 之後新增的欄位一律加在表格最後，並列於 `Domain.js` 的 `addedColumns`。讀取舊試算表時，缺少的新增欄位視為空白；該表下次寫入時會自動補上欄名與欄位，不需手動搬遷。匯入舊備份時也會先補上空白欄位再驗證。目前新增的欄位為 `Groups.tag`、`Recommendations.kitId`、`Demands.kitId` 與 `Demands.setId`。後來新增的資料表 `Kits`、`KitSets`、`KitSetItems`、`PlanSets` 列於 `addedTables`：舊試算表沒有這些工作表時視為空表，第一次寫入時自動建立；舊備份缺少時以空表匯入。

介面上的刪除直接移除對應的列，並寫入 `Audit`。清冊列被其他表參照時拒絕刪除；刪除採購案時一併移除其 `PlanItems`。

`Domain.js` 定義資料欄位及規則，`Application.js` 執行角色範圍、PDF 寫入及備份格式驗證。`Code.js` 使用 `LockService` 將同一專案的操作序列化，並將每次業務操作變更的表格資料送入單次 Sheets API `batchUpdate`。資料以明確的 Sheets 數值類型寫入，使用者文字保持字面值。

Drive 與 Sheets 分別提交。PDF 上傳或還原遇到提交錯誤時，應用程式會確認檔案是否已綁定，再嘗試回收未關聯的檔案。刪除先在 Sheets 標記，再嘗試移至 Drive 垃圾桶。讀取或刪除附件時會核對專用資料夾。請用應用程式管理資料，直接編輯後端試算表會繞過應用程式驗證。

備份版本為 1，包含 `environment`、時間、所有業務表列與 PDF Base64 內容。備份捨去 Drive ID。驗證與還原成功後重建附件 ID，其他業務主鍵保留。
