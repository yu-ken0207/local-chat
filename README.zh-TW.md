# local-chat（Local AI）

[English](README.md) | **繁體中文**

[![Tests](https://github.com/yu-ken0207/local-chat/actions/workflows/test.yml/badge.svg)](https://github.com/yu-ken0207/local-chat/actions/workflows/test.yml) [![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE) [![Listed in open-source-ios-apps](https://img.shields.io/badge/listed%20in-open--source--ios--apps-orange)](https://github.com/dkhamsing/open-source-ios-apps#productivity)

跟自己的 AI 聊天的 iPhone App，App 名稱「Local AI」。可以直接在手機上跑小模型，也可以連到自己電腦上更大的模型（Ollama、LM Studio）。對話只存在手機，只會送到你自己的電腦。用 Expo / React Native 寫。

- 📱 第一次打開就能用：按「在這支手機上開始」，App 會下載小模型（Qwen3 4B，約 2.5 GB），之後不用網路也能在 iPhone 上跑。想用更強的模型再連電腦

- ✅ AI 可以幫你加行程、設提醒，但要你按下確認才會動手，做完也能復原
- 👥 多個 AI 可以在同一段對話裡討論，自己決定誰接話
- 📊 [用 5 個本地模型實測](eval/tools/README.zh-TW.md)：最常錯的是日期計算，不是選錯工具；在提示裡加一張日期表，Gemma 4 12B 的完全正確率從 68% 升到 88%

<p>
  <img src="docs/screenshots/demo.gif" width="300" alt="示範：先問一個問題，再請 AI 把午餐加進行事曆；AI 跳出確認卡片，按下新增才加進去">
</p>

<p>
  <img src="docs/screenshots/chat.jpg" width="240" alt="聊天：回答有排版、程式碼可以複製，右上角是用量">
  <img src="docs/screenshots/models.jpg" width="240" alt="選模型：深入思考開關、選電腦和模型">
  <img src="docs/screenshots/agents.jpg" width="240" alt="多 AI 討論：三個角色各給建議">
</p>

## 快速開始

App 還沒上架 App Store。

**只用手機**：手機上的模型用到 Expo Go 沒有的原生模組，要自己打包：有 Xcode 就跑 `npx expo run:ios`，或用 `eas build -p ios`（`.github/workflows/ios-build.yml` 會在 GitHub Actions 打包出 .ipa）。iPhone 要有約 3.5 GB 的空間（模型 2.5 GB 再多留一點），在 iPhone 14 Pro（6 GB 記憶體）上測過。打開 App 按「在這支手機上開始」。

**連電腦，在 Expo Go 裡跑**：除了手機上的模型，其他功能都能在 Expo Go 裡用。需要：iPhone 上的 [Expo Go](https://apps.apple.com/app/expo-go/id982107779)、一台裝了 Node.js（LTS 版）的電腦，以及一台跑著 Ollama 或 LM Studio 的電腦（可以是同一台）。

```bash
git clone https://github.com/yu-ken0207/local-chat.git
cd local-chat
npm install
npx expo start
```

1. 用 iPhone 的相機掃終端機上的 QR code，會用 Expo Go 打開 App（手機和電腦要在同一個 Wi-Fi）。
2. 在跑 AI 的電腦上開 [Local AI 小幫手](https://github.com/yu-ken0207/local-ai-helper)（Windows、Linux 版在[這裡下載](https://github.com/yu-ken0207/local-ai-helper/releases)），App 裡按「連接你的電腦」，掃小幫手管理頁上的 QR code。不裝小幫手也可以直接連 Ollama，App 裡有各系統的設定步驟。

   <a href="https://github.com/yu-ken0207/local-ai-helper"><img src="https://raw.githubusercontent.com/yu-ken0207/local-ai-helper/main/docs/images/admin-main-zh.png" height="300" alt="小幫手管理頁：已配對一支手機"></a> <a href="https://github.com/yu-ken0207/local-ai-helper"><img src="https://raw.githubusercontent.com/yu-ken0207/local-ai-helper/main/docs/images/admin-pair-zh.png" height="300" alt="小幫手管理頁上配對手機：掃 QR code 或輸入 6 位數配對碼"></a>

## 功能

設計原則：第一次打開、不看說明也能上手（不做教學頁，讓介面本身夠直覺）。

- **跟電腦配對**：電腦裝 Local AI 小幫手（另一個專案 [local-ai-helper](https://github.com/yu-ken0207/local-ai-helper)），手機掃電腦畫面上的 QR code 就配對（也可以自動尋找後輸入 6 位數配對碼）；權杖放 iOS 鑰匙圈、不進資料庫與備份；小幫手換位址也認得；電腦上移除這支手機時會提示重新配對。不用小幫手也能直接連 Ollama（進階用法）
- **手機上的模型**：用 llama.cpp（[llama.rn](https://github.com/mybigday/llama.rn)）在 iPhone 上跑 Qwen3 4B Instruct，也能用加行程、設提醒這些功能，iPhone 14 Pro 上設一個提醒約 12 秒。下載前先檢查空間，不夠就說還要清多少。中文介面時用 [opencc-js](https://github.com/nk2028/opencc-js) 把回答轉成台灣繁體用語，因為小模型常混用簡體字。對話太長、模型放不下時，會請你開一段新對話
- **第一次打開就能用**：空白畫面主按鈕是「在這支手機上開始」，下面是「想用更強的模型？連接你的電腦」；自動尋找同一個 Wi-Fi 的 Ollama，也能手動輸入位址；連上就自動選好模型
- **連不上時告訴你怎麼辦**：先找出原因再說明，例如手機沒連 Wi-Fi、跟電腦不在同一個網路、小幫手沒開、電腦睡著或被防火牆擋、Tailscale 沒開，並附上 Mac／Windows／Linux 的設定步驟和可以複製的指令。小幫手換了位址會自己找到。送出訊息時也會先確認連不連得到，連不到幾秒內就告訴你，不用等到逾時
- **等第一個字時說明在等什麼**：模型還沒載入時顯示「正在載入模型」並說明第一次要等 30 秒到 1 分鐘；已載入但很久才回時說電腦在讀前面的對話；超過 90 秒說可能記憶體不夠
- **對話清單是左邊的側邊欄**：手指往右滑打開（畫面跟著手指走，輕撥也行）、往左滑或點旁邊關上；搜尋、長按或 ⋯ 改名／刪除，設定固定在最下面
- **聊天**：回答逐字出現、Markdown 排版、程式碼可複製、照片（拍照、相簿多張）；點標題可以改名或刪除這段對話；「開新對話」放在對話清單最上面，右上角改放用量，讓你習慣在同一段對話裡繼續聊
- **快滿了自動整理**：一般聊天用到八成時，在背景把前面的對話整理成摘要，不會跳提示叫你開新對話。之後送給 AI 的是摘要加上最近大約三成的原文，手機上的訊息都還在；點對話裡「前面的內容已整理成摘要」那一條可以看摘要，用量面板也能按「現在整理」。改過或刪掉已整理的訊息，下次會重新整理
- **輸入框**：一整塊圓角框，上面打字，下面一排是「＋」（附照片）、模型按鈕和送出。模型按鈕同時顯示思考有沒有開（開著時寫「思考」或程度），點了選模型，深入思考的開關在面板最上面
- **用量**：右上角的小儀表和百分比，顯示這段對話用掉 AI 能記住的內容多少，快滿變橘、滿了變紅，回答時即時更新。點開是用量面板：各部分各佔多少（對話、系統說明、工具說明、角色與筆記、摘要、照片）、電腦上載入的模型（顯示卡記憶體、最多能記多少、多久後卸載），以及今天和這 7 天的用量。紀錄只存數字，保留 90 天
- **從手機下載模型**：在選模型面板按「下載更多模型」，App 會依電腦的記憶體和顯示卡推薦一個，並標出每個跑不跑得動。透過小幫手下載時是電腦在下載，手機關掉也會繼續，回來會接著顯示進度。下載好時，如果這段對話還沒選模型，就直接用它。也可以輸入名稱下載其他模型（推薦清單在 `src/lib/catalog.ts`）
- **模型可以預先載入／卸載**：選模型清單的 ⋯，載入時那一列顯示進度；相容 OpenAI API 的伺服器不支援這個功能，就不會出現這個選項；模型來自好幾個引擎時標出是哪個（例如 LM Studio）
- **好懂**：模型名稱寫成好讀的樣子（Gemma 4 · 12B），按鈕都有文字，進階資訊（速度、原始名稱、資料庫位置）收在「詳細資訊」和設定的「進階」
- **不怕按錯**：刪除直接做、可以「復原」；寫到一半按取消會先問；花時間的動作（連線、載入模型）有進度；刪掉的對話在「最近刪除」保留 30 天；重新產生保留舊回答（‹ 1/2 ›）；編輯重送可以復原
- **傳訊息、打電話、導航、找聯絡人**：AI 可以找聯絡人的電話和地址、寫好訊息、撥電話、打開 Apple 地圖導航。傳訊息和打電話會打開 iOS 自己的畫面，要你自己按送出、撥出，所以不再多跳確認卡；地圖一打開就會切過去，所以導航會先跳確認卡。名字對到好幾個人時，AI 會先問是哪一個
- **語言與備份**：介面語言跟著系統，也能在 App 裡切換（繁中／English，AI 也會用這個語言回答）；可以備份與還原
- **隱私**：對話只存在手機（SQLite），只會送到你自己的電腦

## Agent 怎麼運作

模型在手機上或使用者自己的電腦上跑，Agent 的流程控制在手機上，所以每個設計都要讓本地的小模型也能用。

- **呼叫工具做事，先確認、可以復原**：AI 能用的手機工具（行事曆、提醒事項、`ask_user` 反問）照 MCP 格式定義。每次呼叫先檢查輸入格式和 App 規則，再照 Claude Code 的順序分四種處理：不允許的直接擋掉、標記一定要人確認的每次都問、只讀的直接做、其他會改資料的也要確認。要改資料時跳出確認卡，AI 自己猜的欄位用淡色標出來；一次要做好幾件時合成一張清單；每個動作都有紀錄、可以復原。使用者按「不要」或改了內容時，會在最後明確告訴模型哪件沒做、實際做了哪件，因為只放在工具結果裡，模型還是常說「已經做好了」。[設計](docs/設計_手機上動手做事.md)
- **用題目實測**：準備 25 句日常說法，用 App 實際的工具定義和提示詞測每個本地模型。結果發現主要錯在算日期，不是選錯工具：提示詞加上日期對照表後，Gemma 4 12B 全對的比例從 68% 升到 88%，31B 從 92% 升到 100%。[評測](eval/tools/README.zh-TW.md)
- **多 AI 討論**：同一段對話裡可以有好幾個 Agent。每有人說完一句，每個 Agent 用 JSON 回報想不想發言（0–10 分）、想回誰，分數最高的發言；剛講過的會扣分，你說一句之後 AI 最多連續講 12 則。也可以改成主持人點名、輪流發言，或只有被 @ 的才回。要收尾時列出方案、每個人投票並說理由，最後出一張結論卡；每個 Agent 有自己的筆記，下次討論會帶著。[設計](docs/設計_多AI討論.md)
- **上下文管理**：送給每個 Agent 的內容（角色說明、筆記、共用的前情摘要、最近幾則訊息）會依電腦上模型實際能記住的長度來組合。一般聊天用到八成時，在背景把前面整理成摘要，加上最近大約三成的原文。記憶測驗（Gemma 4 31B、32K：先講 12 個關鍵事實，再貼長文件把用量撐過八成，最後考 15 題、各考 3 次）答對 41/45；整段原文都給是 45/45，照 Codex 的做法、同樣留三成是 36/45。
- **不限引擎**：[Local AI 小幫手](https://github.com/yu-ken0207/local-ai-helper) 會在 Ollama 和相容 OpenAI API 的伺服器（LM Studio、llama.cpp、vLLM）之間轉換工具呼叫的格式，串流回來分段的工具呼叫也會先拼完整再轉。

## 開發

```bash
npm test            # 單元測試＋元件測試
npm run typecheck   # 型別檢查
npm run test:live   # 連到真的模型主機測試（要設 LIVE_HOSTS 等環境變數，見 test/live/ollama.live.test.ts）
npx expo start      # 開發伺服器，iPhone 用 Expo Go 打開
```

- 每次 push 到 main 或開 PR，GitHub Actions 會跑型別檢查和全部測試（`.github/workflows/test.yml`）。
- 新增套件一律用 `npx expo install <套件>`（會挑跟 Expo SDK 58 相容的版本）。
- 除了手機上的模型，其他功能只用 Expo Go 內建的原生模組。手機上的模型（llama.rn）要開發版或正式版才有，在 Expo Go 裡 App 會直接不顯示「在這支手機上開始」。
- iOS 打包要設 `EXPO_NO_CAPABILITY_SYNC=1`，不然 EAS 會把手機上的模型需要的 Increased Memory Limit、Extended Virtual Addressing 兩個權限關掉。
- 介面遵循 Apple 的設計原則，外觀參考 Codex 的終端介面（等寬字、› 是使用者、• 是 AI）。

## 結構

```
App.tsx            進入點
src/lib/           純邏輯（Ollama 連線、串流解析、掃描區網、格式化…），都有單元測試
src/store/         手機資料庫（對話、訊息、照片、主機、設定；templates 表是舊版留下的，只為了舊備份能還原）
src/components/    畫面元件
test/              測試；test/live/ 是連到真的模型主機的測試，不在 npm test 裡跑
```

## 進度

| 階段 | 內容 | 狀態 |
|---|---|---|
| 0–6 | 骨架、連線層、資料庫、聊天畫面、對話管理、訊息操作與範本、回歸 | 完成 |
| B | 第一次打開就能用：連接電腦、連線說明、自動選模型、白話錯誤與重試 | 完成 |
| C | 看得懂：白話模型名稱、按鈕加文字、左滑刪除、進階資訊收起來 | 完成 |
| D | 不怕按錯：復原、最近刪除 30 天、回答版本 | 完成 |
| E | 設定頁、備份與還原、中英雙語（跟著系統或自訂） | 完成 |
| F | 對話清單改成側邊欄（右滑打開）、App 名稱 Local AI、各頁互動細節 | 完成 |
| G | 功能精簡：拿掉 9 項少用的功能，再拿掉範本與自訂指示 | 完成 |
| H | 跟 Local AI 小幫手配對（掃 QR code、配對碼、權杖、換位址） | 完成 |
| I | 從手機下載模型（依配備推薦）、依引擎隱藏做不到的功能 | 完成 |
| J | 連不到時說出原因（含自動找回換了位址的電腦）、第一次載入模型的等待說明 | 完成 |
| K | 手機上動手做事（加行程、設提醒，先確認、能復原），設計見 [docs/設計_手機上動手做事.md](docs/設計_手機上動手做事.md) | 第一版完成（2026-10-29）：K1 小幫手轉送工具、K2 做事框架（做事循環、確認卡、動作紀錄與復原）、K3 行事曆與提醒事項（看行事曆、加行程、加提醒，沒權限給「打開設定」，設定頁「AI 可以做的事」與「做過的事」）、K4 反問選擇題與清單卡（一次好幾件，可以取消勾選、修改其中一件）、K5 題庫評測（`eval/tools/`：提示詞加日期對照表後 31b 100%、12b 88%、qwen3:4b 88%、e4b／e2b 68%）、K6 iPhone 實測 10 項全過（測試主機的 31B，找到的 4 個問題已修，見設計文件第 14 節）。2026-10-30 第二輪：「修改」改用時間選擇器、沒按卡片直接打字寫「跳過」，iPhone 實測 13 項全過（再修 3 個） |
| L | 多 AI 討論（一段對話裡好幾個 Agent 自己搶話討論、圖鑑 788 個、像素頭像、投票與結論卡、每個 Agent 的筆記），設計見 [docs/設計_多AI討論.md](docs/設計_多AI討論.md) | 第一版完成（2026-10-30）：M1 資料層與圖鑑、M2 設定的 Agent 頁、M3 討論引擎（自由搶話／主持人／輪流／只回 @、插話、暫停、AI 自己加入、前情摘要）、M4 聊天氣泡與成員面板、M5 收尾投票結論卡與筆記、M6 討論串多人、M7a 頭像生產線與換頭像、M7b 788 張像素頭像（C 細緻陰影風，共 1.3 MB）、M8a 真模型實測（測試主機，31B、12B）。還沒做：iPhone 驗收 |
| M | 用量（右上角小儀表、用量面板、每次叫模型的紀錄）、快滿了自動整理成前情摘要、輸入框改版（模型與思考合成一顆） | 完成（2026-10-31），iPhone 看過右上角、用量面板、新輸入框 |
| N | 手機上跑模型（打開就能用，不用連電腦）：llama.rn、Qwen3 4B Instruct、空間檢查、轉繁體、GitHub Actions 打包上 TestFlight | 完成（2026-12-22），iPhone 14 Pro 實測：設提醒約 12 秒（思考版要 3 分半，所以改用不思考版）、日期正確、簡體已轉繁體 |

功能精簡（10/28）的細節：拿掉朗讀、AI 回答語言、自動取標題開關（固定開）、剪貼簿照片、匯出 Markdown、電腦改名與在線狀態；之後再拿掉範本功能與每段對話的自訂指示（舊資料裡的自訂指示不再送出）

審查清單（UI/UX 與鍵盤、資安、多 AI 討論）與手機驗收清單是內部文件，不放在 repo 裡（2026-10-31 整理公開前移出）。

手機驗收：2026-10-29 透過開發機上的小幫手（iPhone 用 4G＋Tailscale）實機測過：配對、聊天與第一次載入、從手機下載、預先載入／卸載（含 LM Studio、看圖）、連不到的說明（小幫手沒開、手機 Tailscale 沒開）、側邊欄與對話管理、訊息操作與照片、設定／語言／備份還原。還沒在 iPhone 上測：同一個 Wi-Fi 直接連（自動尋找、手動輸入位址、電腦換位址自動改好、不在同一個網路）、直接連 Ollama（沒有小幫手）。
測試中修掉：配對成功後畫面卡住（兩層畫面同時關）、一定會思考的模型（qwen3:4b）思考混在回答裡、用名稱下載打錯沒馬上說、透過 Tailscale 時把「小幫手沒開」說成 Tailscale 的問題。

## 翻譯

畫面文字一律寫成 `t('繁體中文原文')`，英文在 `src/i18n/en.ts`（key 是中文原文）。`test/i18n.test.ts` 會檢查：程式裡沒有漏包的中文、每個 key 都有英文且參數一致。給 AI 的指示（指定回答語言、幫對話取標題）不跟著介面翻譯，標上 `i18n-ignore`。

## 授權（License）

程式碼採 [Apache-2.0](LICENSE)。圖鑑的 Agent 角色內容來自 lobehub/lobe-chat-agents 與 msitarzewski/agency-agents（都是 MIT 授權），授權全文見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
