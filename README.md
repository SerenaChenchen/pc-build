# 組電腦配單助手

選每個零件的等級、設定預算，自動配出 3–5 組相容的電腦組合。價格比對原價屋、PChome、光華三個來源。

整個網站只有一個檔案 `index.html`，零件資料都包在裡面。

## 檔案

| 檔案 | 用途 |
|---|---|
| `index.html` | 網站本體，放在 GitHub Pages |
| `worker.js` | AI 中繼服務，放在 Cloudflare Workers（不用放 GitHub Pages） |

## 一、放上 GitHub Pages

1. 在 GitHub 建立一個新的 repo，把 `index.html` 上傳到根目錄。
2. 到 repo 的 **Settings → Pages**，Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾選 `/ (root)`，按 Save。
3. 等一兩分鐘，網址會是 `https://你的帳號.github.io/repo名稱/`。

到這一步，配單、資料庫、規格比對（關鍵字比對）、下載 PDF、匯出 Excel 都能用。

## 二、開啟 AI 功能（AI 詢問、圖片／手寫規格辨識）

AI 需要 Claude API 金鑰。金鑰**不能**寫在 `index.html` 裡，放在 GitHub 上任何人都看得到，被盜用會產生費用。所以由 Cloudflare Worker 保管金鑰，網頁透過它呼叫 AI。

### 1. 申請 Claude API 金鑰

1. 到 <https://console.anthropic.com> 註冊並儲值（按使用量計費）。
2. 在 **API Keys** 建立一把金鑰，先複製起來（只會顯示一次）。
3. **建議**在 Console 的用量限制設定每月花費上限，避免網站被大量使用時費用失控。

### 2. 建立 Cloudflare Worker

1. 到 <https://dash.cloudflare.com> 註冊（免費方案就夠用）。
2. 進入 **Workers & Pages → Create → Create Worker**，取個名字（例如 `pc-ai`），先按 Deploy。
3. 按 **Edit code**，把 `worker.js` 的內容整段貼上取代原本的程式，再按 Deploy。
4. 到這個 Worker 的 **Settings → Variables and Secrets**，新增：

   | 名稱 | 類型 | 值 |
   |---|---|---|
   | `ANTHROPIC_API_KEY` | Secret | 剛才複製的 Claude API 金鑰 |
   | `ALLOWED_ORIGIN` | Text | `https://你的帳號.github.io`（不要加 repo 名稱和結尾的 `/`） |
   | `DAILY_LIMIT` | Text | 選填，每個訪客每天可呼叫幾次，預設 100 |
   | `MODEL` | Text | 選填，預設 `claude-sonnet-5-5` |

5. 設定每日次數上限（建議）：
   1. 到 **Storage & Databases → KV**，建立一個命名空間，例如 `pc-ai-limit`。
   2. 回到 Worker 的 **Settings → Bindings → Add → KV namespace**，變數名稱填 `LIMIT`，選剛建立的命名空間。

   沒有綁定 KV 時，次數不受限制。

6. 記下 Worker 的網址，例如 `https://pc-ai.你的帳號.workers.dev`。

### 3. 把 Worker 網址填進網頁

打開 `index.html`，在最上面找到這一行：

```html
<meta name="ai-endpoint" content="">
```

把 Worker 網址填進 `content`：

```html
<meta name="ai-endpoint" content="https://pc-ai.你的帳號.workers.dev">
```

存檔後重新上傳到 GitHub，等一兩分鐘重新整理網站，AI 詢問和圖片辨識就能用了。

## 常見問題

- **AI 沒有反應，或顯示「沒有取得 AI 使用許可」**：檢查 `ALLOWED_ORIGIN` 是否和網站網址的開頭完全一樣（`https://`、帳號名稱，結尾不要有 `/`）。
- **顯示「AI 使用次數暫時達上限」**：訪客當天次數用完（`DAILY_LIMIT`），或 Claude API 暫時忙碌。AI 詢問每問一題可能會呼叫好幾次（查資料庫、改設定各算一次）。
- **想在自己電腦上測試**：在 `ALLOWED_ORIGIN` 加上本機網址，用逗號分開，例如 `https://你的帳號.github.io, http://localhost:8000`。
- **查看錯誤**：在 Cloudflare 的 Worker 頁面開啟 **Logs**，可以看到 Claude API 回傳的錯誤訊息。
