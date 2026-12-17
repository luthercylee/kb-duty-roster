# 九龍B中隊 行動報更系統 KB Operational Duty Roster

民安隊九龍區域B中隊（CAS Kowloon Region B Company）行動報更系統，只處理行動報更，不包括訓練及 UA。

- 前台 Front-end：隊員以職位 Title（例：PC-1、M01-21）作登入 ID；首次登入密碼為 CAS No.，登入後須自設 4–6 位 PIN，之後只可用 PIN 登入；可報名行動、查看衣食住行安排、退出報名。
- 後台 Back-end：管理員或 PC 建立行動、管理報名、批核、記錄出席，以及匯出報表。
- 報表 Reports：行動人手表 Nominal Roll、膳食及泊車統計、分隊出勤統計、個人行動時數、缺席及退出紀錄。匯出 Excel，或列印 / 儲存 PDF。

## 架構 Architecture

| 部分 | 技術 |
|---|---|
| 前台網頁 | React + Vite，由 GitHub Pages 託管（`.github/workflows/pages.yml`） |
| 後台 API | Google Apps Script Web App（`apps-script/Code.gs`） |
| 資料庫 | Google Sheet：`Members`、`Operations`、`Registrations`、`Log` 四個工作表 |

未設定 `VITE_API_URL` 時，網頁會以**示範模式 Demo** 運行。示範模式使用虛構資料，在瀏覽器內執行同一套後台邏輯。

> 本 repo 不含任何真實隊員資料。隊員名單及密碼只存放在管理員的 Google Sheet。

## 設定步驟 Setup

### 1. 建立 Google Sheet

1. 在 Google Drive 建立新的 Google Sheet，命名為「KB Duty Roster DB」。
2. 按「擴充功能 Extensions」→「Apps Script」。
3. 刪除預設程式碼，貼上 `apps-script/Code.gs` 的全部內容，然後儲存。
4. 在「專案設定 Project Settings」把時區設為 `(GMT+08:00) Hong Kong`。
5. 在上方函數選單選擇 `setup`，按「執行 Run」，並授權。完成後 Sheet 會出現 4 個工作表。

### 2. 輸入隊員名單

1. 先在 Sheet 的 `Members` 工作表手動加入管理員自己一行：`cas_no`、`name`、`rank`、`title`（例：DC1）、`platoon`（KB0）、`role` = `admin`、`admin_password`（最少 8 個字元）、`active` = `Y`。
2. 以「後台 Admin」登入（ID = CAS No.，密碼 = 後台密碼），到「隊員名單 → 匯入 Excel」，選 `KB_Members_Import.xlsx`（由管理員另行提供，不在此 repo 內）。懸空職位（無 CAS No.）會略過；Platoon 會按職位推斷。
3. 隊員登入：ID = 職位 Title（不分大小寫）。
   - 首次登入：密碼 = CAS No.，系統會要求先自設 4–6 位 PIN（不可全部相同、連續數字或 CAS No. 的任何部分）。
   - 之後：只可用自設 PIN 登入，CAS No. 不再接受。隊員可在首頁「更改 PIN」。
   - 忘記 PIN：中隊管理員到「隊員名單」按「重設」，該隊員再用 CAS No. 登入並重新設定。
   - PIN 以 SHA-256 加鹽雜湊 (salted hash) 存於 Members 的 `pin` 欄，Sheet 內看不到原本的 PIN。
4. 權限設定（直接在 Sheet 修改）：
   - 中隊管理員（OC/DC）：`role` 設為 `admin`，並填 `admin_password`。
   - 分隊主管（PC）：`role` 設為 `pc`，同樣要設定 `admin_password`。PC 可管理報名、出席及報表，但不可建立行動或匯入名單。
   - 後台登入以 CAS No. 作 ID，密碼為後台密碼。
5. 職位調動：匯入新名單時，若某職位已轉給另一人，舊持有人的職位會自動清空，舊職位不能再用來登入。
6. `active` 填 `N` 即停用該隊員。

### 3. 發佈 Apps Script Web App

1. 在 Apps Script 按「部署 Deploy」→「新增部署作業 New deployment」→ 類型選「網頁應用程式 Web app」。
2. 「執行身分 Execute as」選「我 Me」。
3. 「誰可以存取 Who has access」選「所有人 Anyone」。
4. 部署後，複製以 `/exec` 結尾的網址。

### 4. 連接前台

1. 在 GitHub repo 按 Settings → Secrets and variables → Actions → **Variables**。
2. 新增變數 `VITE_API_URL`，內容是上一步複製的網址。
3. 到 Actions 重新執行「Deploy to GitHub Pages」。完成後，網頁會連接真實資料庫。

### 更新後台程式

修改 `Code.gs` 後，在 Apps Script 按「部署」→「管理部署作業」→ 編輯 → 版本選「新版本」。用這個方法，網址會保持不變。

## 保安說明 Security

- 2 位數字密碼只有 100 個組合，所以系統設有防護：同一 CAS No. 連續錯 5 次，會鎖定 15 分鐘。
- 隊員登入後只能看到行動資料及自己的報名紀錄，看不到其他隊員的個人資料。
- 後台登入需要獨立密碼，最少 8 個字元。
- 登入有效期為 6 小時。所有報名及修改都記錄在 `Log` 工作表。
- Google Sheet 只應分享給中隊管理員，以符合《個人資料（私隱）條例》PDPO。

## 本機開發 Development

```bash
npm ci
npm run dev     # 示範模式
npm test        # 測試後台邏輯
VITE_API_URL=https://script.google.com/macros/s/xxx/exec npm run dev   # 連接真實後台
```

## 刪除更份 Delete Operation

- 只限中隊管理員 (role = admin)。PC 不可刪除。
- 可刪除整個更份（連同所有報名），或者刪除單一報名。
- 系統會彈出提醒，必須輸入 `Delete`（大小寫須相同）先可以確認。
- 系統不設備份，刪除後不能復原。後端會將刪除摘要寫入 `Log` 工作表，以便追查 (audit trail)。
- 如果只係行動取消或者隊員缺席，建議改「狀態」，保留紀錄作報表。
- 注意：更新後要將新版 `Code.gs` 貼入 Apps Script，再「管理部署 → 編輯 → 新版本」。

## 分隊名額 Platoon Quota（正選 Main／後備 Reserve）

- 新增或修改行動時，可以為 KB1 至 KB4 分別設定「正選」同「後備」名額。
- 只要設定咗任何分隊名額，系統就按分隊編配：
  - 先填正選，正選滿咗轉後備，後備都滿就唔接受報名。
  - 名額為 0 嘅分隊唔可以報名。
  - KB0 指揮層唔受分隊名額限制。
  - 各分隊正選總和必須等於「所需人數」，唔啱就唔可以儲存。表格會即時顯示多咗定少咗幾多人。
- 正選退出或被刪除，又或者名額有增加，同分隊嘅後備會按報名先後自動補上。如果設定咗「PC 逐一批核」，補上之後會轉做「待批核」。
- 全部留空就沿用舊方式，按「所需人數」計算。
- 升級時要注意：貼上新版 `Code.gs` 之後，請再執行一次 `setup()`，咁 Operations 工作表先會加入 `q_kb1_main` 等新欄位（現有資料唔會受影響），然後再部署一個新版本。

## 正式輸出人手 Finalize Manpower（後備補位）

1. 設定行動時揀「後備補位次序」，例如 `KB1>KB2>KB3>KB4`，可以用 ◀ ▶ 調整次序。後備名額為 0 嘅分隊（例如行動主隊）會用虛線顯示。
2. 正式輸出時，系統會：
   - 先由同分隊後備補上同分隊嘅正選空位；
   - 如果仍然有空位，就按補位次序，由其他分隊後備補上。同一分隊之內按報名先後。後台備註會寫明「後備補上 KBx 空缺」；
   - 停止報名（狀態轉為截止報名），並記錄輸出時間。正選名單就係最終嘅報名名單 (Nominal Roll)。
3. 觸發方式：
   - 報名截止時自動執行。`setup()` 會安裝每 15 分鐘檢查一次嘅觸發器，另外有人使用系統時都會即時檢查；
   - 管理員亦可以喺後台撳「正式輸出人手」手動執行。
4. 如果後備用完都未夠人，系統會提示仲差幾多人，請手動加人。
5. 將狀態改返「接受報名」就可以重新開放；之後可以再正式輸出一次。

## 整體流程 Overall Flow

1. **隊員報更**：登入 → 揀更份 → 睇資料（時地人衣食住行）→ 報名 → 睇結果（我的報更：正選、後備、待批核）。
2. **DC/OC 開行動**：登入後台 → 新增行動，然後填寫以下資料：
   - 時：日期、集合時間、行動開始及結束時間
   - 地：集合地點、行動地點
   - 人：帶隊長官、帶隊副官、招募總人數、各分隊正選及後備人數、後備補位次序
   - 衣：制服類別、另備物品（頭盔、反光袖、反光衣）及其他
   - 食：自備、外賣或總部訂飯
   - 住：夜間逗留
   - 行：交通接送（去車時間、上車地點、車牌及司機）、自駕泊車
   - 報名截止時間
3. **PC/DC/OC 查閱**：可以睇各分隊已編人數同名額，以及報名名單。
4. **報名截止**：系統自動正式輸出人手，正選有空缺就由後備補上，然後生成 Nominal Roll。
5. **WhatsApp 提示**（按中隊格式：‼️標題、日期、地點、性質、時間、集合、制服、膳食、OIC、2nd IC、實力「長官+隊員」、人員名單）：一鍵生成三種文字，分別係招募通告、正式名單同行動前提示，可以複製或者直接用 WhatsApp 傳送。
6. **報告**（待模版）：夜間逗留申請、泊車申請、中隊行動訓令。

## 泊車／夜間逗留申請 Parking & Overnight Forms

後台「行動管理 → 泊車／夜間逗留申請」：

- **臨時泊車 (Annex C)**：隊員報名時填寫車牌、車種及 8 位聯絡電話。系統按總部規則提示（最少 3 個工作天前、不多於一個月、辦公時間須特別批准、凌晨或跨夜不設泊車、星期二晚無私家車位）。長官資料（乙部）只存於瀏覽器。每人生成一份 Word，多於一份會打包成 ZIP（由長官自行簽署及遞交至 aco-go5@cas.gov.hk）。狀態分為：待處理、長官支持（已遞交）、長官不支持、總部已批、總部不批。隊員可在「我的報更」查看。
- **夜間逗留（附件一）**：自動填寫申請人、原因、日期、時段及人員名單，每表 20 人，多於 20 人時自動分表。狀態分為：待處理、已批、不批。
- 範本：`templates-src/`（總部原檔）→ `python3 scripts/prepare_templates.py` → `public/templates/`。總部更新表格時，換上新原檔再執行一次即可。
- 升級：貼上新 Code.gs，重新執行 `setup()`（Registrations 會新增 vehicle_type、contact_phone、park_status、overnight_status 四欄），然後部署新版本。
