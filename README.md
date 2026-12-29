# 九龍B中隊 行動報更系統 KB Operational Duty Roster

民安隊九龍區域B中隊（CAS Kowloon Region B Company）行動報更系統，只處理行動報更，不包括訓練及 UA。

正式網站：https://luthercylee.github.io/kb-duty-roster/

- 前台：隊員以隊員編號 CAS No. 登入。首次登入的密碼亦為本人隊員編號，登入後須自行設定剛好 6 位數字秘碼，之後只可用該秘碼登入。隊員可報名行動、查看衣食住行安排、修改報名選項及退出。
- 管理登入：中隊指揮官（OC、DC1、DC2）、PC、SSL，以及獲委派為行動指揮官、2nd-IC 或 3rd-IC 的人員，使用同一套登入規則進入管理功能。
- 報表：行動人手表 Nominal Roll、膳食及泊車統計、分隊出勤統計、個人行動時數、缺席及退出紀錄。可匯出 Excel，或列印／儲存 PDF。

## 架構 Architecture

| 部分 | 技術 |
|---|---|
| 前台網頁 | React + Vite，由 GitHub Pages 託管（`.github/workflows/pages.yml`） |
| 後台 API | Google Apps Script Web App（`apps-script/Code.gs`） |
| 資料庫 | Google Sheet「KB Duty Roster DB」：`Members`、`Operations`、`Registrations`、`Log`、`Notices` |

正式網站已連接真實資料庫。`src/api.ts` 在未設定 `VITE_API_URL` 時，使用已部署的 Apps Script `/exec` 網址。只有在該網址亦為空白時，網頁才會以示範模式運行。示範模式使用虛構資料，在瀏覽器內執行同一套後台邏輯。

> 本 repo 不含真實隊員資料。隊員名單及秘碼只存放在管理員的 Google Sheet。

## 登入及秘碼 Login

1. 登入 ID 為隊員編號 CAS No.。
2. 首次登入，或秘碼被重設之後：密碼為本人隊員編號。系統會要求設定剛好 6 位數字秘碼。
3. 秘碼不可全部相同、不可為連續數字，亦不可使用隊員編號或其任何部分。
4. 設定秘碼之後，只接受該 6 位秘碼。隊員編號及職位 Title 都不可再用作密碼。
5. 忘記秘碼：只限中隊指揮官重設，可重設指定人員或全部人員，包括指揮官本人。重設後，該人員再次以隊員編號作為首次密碼登入，並重新設定 6 位秘碼。
6. 秘碼以加鹽雜湊存於 `Members` 的 `pin` 欄。`admin_password` 不再用作登入密碼，亦不應保存明文。

## 權限 Roles

直接在 `Members` 的 `role` 欄設定：

- 中隊指揮官 OC、DC1、DC2：`admin`
- 分隊主管 PC：`pc`
- 分隊副主管 SSL：`ssl`
- 其他隊員：`member`

`active` 填 `N` 即停用該帳號。

## 設定步驟 Setup

### 1. 準備 Google Sheet

1. 使用名為「KB Duty Roster DB」的 Google Sheet。
2. 工作表應包括 `Members`、`Operations`、`Registrations`、`Log`、`Notices`。
3. 將分享設為「限制」。目前只有擁有者 `luther.cy.lee`，以及執行後台的 `lutherlee.it`（可編輯）。
4. 隊員資料應直接寫入 `Members`，以保留 `role`。不要依賴會把新帳號一律寫成 `member` 的匯入方式。

### 2. 安裝 Apps Script

目前的後台是 `lutherlee.it` 擁有的獨立 Apps Script 專案「KB Duty Roster API」，不是從試算表選單開啟的綁定專案。程式以試算表編號開啟「KB Duty Roster DB」。

1. 貼上 `apps-script/Code.gs`。若使用獨立專案，須把 `SpreadsheetApp.getActiveSpreadsheet()` 改為以該試算表編號開啟。
2. 時區設為 `(GMT+08:00) Hong Kong`。
3. 執行 `setup()` 並授權。`setup()` 會補齊工作表及欄位，並安裝每 15 分鐘檢查一次的觸發器，不會刪除現有隊員。
4. 部署為網頁應用程式：執行身分選「我」，存取權選「所有人」。複製以 `/exec` 結尾的網址。

### 3. 連接前台

1. 可在 GitHub repo 的 Settings → Secrets and variables → Actions → Variables 設定 `VITE_API_URL`。
2. 若未設定該變數，正式建置會使用 `src/api.ts` 內已寫入的 `/exec` 網址。
3. 推送到 `main` 後，「Deploy to GitHub Pages」會重新發佈網站。

### 更新後台程式

修改 `Code.gs` 後，在 Apps Script 選擇「部署」→「管理部署作業」→ 編輯 → 版本選「新版本」。這樣 `/exec` 網址會保持不變。

## 保安說明 Security

- 同一隊員編號連續登入失敗 5 次，會鎖定 15 分鐘。
- 隊員登入後只能看到行動資料及自己的報名紀錄。
- 登入有效期為 6 小時。報名、修改及刪除會記錄在 `Log` 工作表。
- Google Sheet 分享應保持「限制」，只開放給擁有者及執行後台所需的帳戶。

## 本機開發 Development

```bash
npm ci
npm run dev
npm test
VITE_API_URL=https://script.google.com/macros/s/xxx/exec npm run dev
```

## 刪除更份 Delete Operation

- 只限中隊指揮官（`role` = `admin`）。
- 可刪除整個更份（連同所有報名），或者刪除單一報名。
- 系統會彈出提醒，必須輸入 `Delete`（大小寫須相同）才可確認。
- 系統不設備份，刪除後不能復原。後端會將刪除摘要寫入 `Log`。
- 如果只是行動取消或隊員缺席，建議更改狀態，保留紀錄作報表。

## 分隊名額 Platoon Quota（正選 Main／後備 Reserve）

- 新增或修改行動時，可為 KB1 至 KB4 分別設定正選及後備名額。
- 已報名的正選按報名先後編配。正選人數達到招募實力後，其後報名者列為後備。
- 「1+20」表示 1 名長官加 20 名隊員，隊員上限為 20。KB0 長官由中隊指揮官選定。
- 各分隊名額不可全部留空。

## 最終名單 Final Roster

1. 報名截止後，系統按補位規則生成名單草稿，交由中隊指揮官修改及確認。
2. 中隊指揮官亦可提早輸出名單草稿。提早輸出後，報名即時停止。
3. 確認後的正選名單即為最終名單 Nominal Roll。
4. 截止後，隊員仍可修改報名選項。確認之後，修改及退出只限集合時間 48 小時以前；不足 48 小時，系統會提示以 WhatsApp 通知行動指揮官。
5. 將狀態改回接受報名，可以重新開放。

## 整體流程 Overall Flow

1. **隊員報更**：以隊員編號登入 → 首次登入設定 6 位秘碼 → 選擇行動 → 查看時、地、人、衣、食、住、行 → 報名 → 查看結果。
2. **中隊指揮官開行動**：登入管理功能 → 新增行動，並填寫日期、時間、地點、人員、制服、膳食、夜間逗留、交通、泊車及報名截止時間。
3. **PC、SSL 及行動指揮官**：按各自權限查閱及管理報名。
4. **截止或提早輸出**：系統生成名單草稿，由中隊指揮官修改及確認最終名單。
5. **通知**：系統可生成招募通告、正式名單及行動前提示，供複製或經 WhatsApp 傳送。
6. **中隊行動訓令**：屬其後階段，現時未納入。

## 泊車／夜間逗留申請 Parking & Overnight Forms

後台「行動管理 → 泊車／夜間逗留申請」：

- **臨時泊車 (Annex C)**：隊員報名時填寫車牌、車種及聯絡電話。系統按總部規則提示。每人生成一份 Word，多於一份會打包成 ZIP。狀態分為待處理、長官支持（已遞交）、長官不支持、總部已批、總部不批。
- **夜間逗留（附件一）**：自動填寫申請人、原因、日期、時段及人員名單，每表 20 人。狀態分為待處理、已批、不批。
- 範本：`templates-src/` → `python3 scripts/prepare_templates.py` → `public/templates/`。
