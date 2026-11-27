/**
 * ポップアップ画面のロジック
 */

let currentMediaList = [];
let currentFilter = "all";

document.addEventListener("DOMContentLoaded", () => {
  const btnRescan = document.getElementById("btnRescan");
  const btnDownloadAll = document.getElementById("btnDownloadAll");
  const filterBtns = document.querySelectorAll(".filter-btn");

  // スキャン開始
  scanCurrentPage();

  btnRescan.addEventListener("click", () => {
    scanCurrentPage();
  });

  btnDownloadAll.addEventListener("click", () => {
    downloadAllMedia();
  });

  filterBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      filterBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.dataset.filter;
      renderMediaList();
    });
  });
});

// 現在のアクティブタブからメディアをスキャン
async function scanCurrentPage() {
  const statusInfo = document.getElementById("statusInfo");
  const container = document.getElementById("mediaContainer");
  const btnDownloadAll = document.getElementById("btnDownloadAll");

  statusInfo.textContent = "ページを解析しています...";
  container.innerHTML = `
    <div class="empty-state">
      <p>🔍 メディアを検出中...</p>
    </div>
  `;
  btnDownloadAll.disabled = true;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      statusInfo.textContent = "アクティブなタブが見つかりません。";
      return;
    }

    const url = tab.url || "";
    if (!url.includes("twitter.com") && !url.includes("x.com") && !url.includes("instagram.com")) {
      statusInfo.textContent = "X (Twitter) または Instagram のページを開いてください。";
      container.innerHTML = `
        <div class="empty-state">
          <p>⚠️ X (Twitter) または Instagram のページでこの拡張機能アイコンをクリックしてください。</p>
        </div>
      `;
      return;
    }

    // コンテンツスクリプトへメッセージ送信
    chrome.tabs.sendMessage(tab.id, { action: "scanMedia" }, async (response) => {
      if (chrome.runtime.lastError || !response) {
        // コンテンツスクリプトがまだ読み込まれていない場合は注入してリトライ
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["content.js"]
          });
          // 再度送信
          chrome.tabs.sendMessage(tab.id, { action: "scanMedia" }, (retryResponse) => {
            handleScanResponse(retryResponse);
          });
        } catch (e) {
          statusInfo.textContent = "ページの読み込みに失敗しました。ページを再読込してください。";
        }
      } else {
        handleScanResponse(response);
      }
    });
  } catch (err) {
    statusInfo.textContent = "エラーが発生しました: " + err.message;
  }
}

function handleScanResponse(response) {
  const statusInfo = document.getElementById("statusInfo");
  const btnDownloadAll = document.getElementById("btnDownloadAll");

  if (!response || !response.success || !response.media || response.media.length === 0) {
    currentMediaList = [];
    statusInfo.textContent = "メディアが見つかりませんでした。";
    document.getElementById("mediaContainer").innerHTML = `
      <div class="empty-state">
        <p>📭 表示可能な写真・動画が見つかりませんでした。</p>
        <p style="font-size:11px; margin-top:6px; color:#536471;">ページを少しスクロールしてから「🔄 再スキャン」を押してみてください。</p>
      </div>
    `;
    btnDownloadAll.disabled = true;
    return;
  }

  currentMediaList = response.media;
  statusInfo.textContent = `${response.media.length} 件のメディアを検出しました`;
  btnDownloadAll.disabled = false;
  renderMediaList();
}

function renderMediaList() {
  const container = document.getElementById("mediaContainer");
  container.innerHTML = "";

  const filtered = currentMediaList.filter(item => {
    if (currentFilter === "image") return item.type === "image";
    if (currentFilter === "video") return item.type === "video";
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <p>該当するメディアがありません。</p>
      </div>
    `;
    return;
  }

  filtered.forEach(item => {
    const card = document.createElement("div");
    card.className = "media-card";

    const badgeClass = item.type === "video" ? "badge video" : "badge image";
    const badgeText = item.type === "video" ? "動画" : "写真";
    const imgSrc = item.previewUrl || item.url;

    card.innerHTML = `
      <div class="thumb-wrap">
        <span class="${badgeClass}">${badgeText}</span>
        <img class="thumb-img" src="${imgSrc}" referrerpolicy="no-referrer" alt="" loading="lazy">
      </div>
      <div class="card-footer">
        <span class="author-name" title="@${item.author || ''}">@${item.author || 'SNS'}</span>
        <div style="display:flex; gap:4px;">
          <button class="btn-card-open" title="原寸表示">↗</button>
          <button class="btn-card-dl" title="ダウンロード">保存</button>
        </div>
      </div>
    `;

    // サムネイルの表示処理
    const wrap = card.querySelector(".thumb-wrap");
    const imgEl = card.querySelector(".thumb-img");
    let isRetrying = false;

    // もしサムネイル画像がなく動画の場合は直接videoタグでプレビュー
    if (!item.previewUrl && item.type === "video" && item.url && !item.url.startsWith("blob:")) {
      showVideoThumbnail();
    } else {
      imgEl.addEventListener("error", () => {
        if (!isRetrying && imgSrc && imgSrc.startsWith("http")) {
          isRetrying = true;
          chrome.runtime.sendMessage({ action: "fetchImageBase64", url: imgSrc }, (res) => {
            if (res && res.success && res.dataUrl) {
              imgEl.src = res.dataUrl;
              return;
            }
            fallbackToVideoOrIcon();
          });
        } else {
          fallbackToVideoOrIcon();
        }
      });
    }

    function fallbackToVideoOrIcon() {
      if (item.type === "video" && item.url && !item.url.startsWith("blob:")) {
        showVideoThumbnail();
      } else {
        showFallbackIcon();
      }
    }

    function showVideoThumbnail() {
      imgEl.style.display = "none";
      if (!wrap.querySelector("video.thumb-img")) {
        const vidEl = document.createElement("video");
        vidEl.className = "thumb-img";
        vidEl.src = item.url + "#t=0.5";
        vidEl.muted = true;
        vidEl.playsInline = true;
        vidEl.preload = "metadata";
        vidEl.style.cssText = "width:100%; height:100%; object-fit:cover; display:block;";
        vidEl.addEventListener("error", () => showFallbackIcon());
        wrap.appendChild(vidEl);
      }
    }

    function showFallbackIcon() {
      imgEl.style.display = "none";
      const vidEl = wrap.querySelector("video.thumb-img");
      if (vidEl) vidEl.style.display = "none";
      if (!wrap.querySelector(".fallback-icon")) {
        const fallback = document.createElement("div");
        fallback.className = "fallback-icon";
        fallback.style.cssText = "color:#71767b; font-size:26px; display:flex; align-items:center; justify-content:center; width:100%; height:100%;";
        fallback.textContent = item.type === "video" ? "🎬" : "🖼️";
        wrap.appendChild(fallback);
      }
    }

    // 原寸表示ボタン
    card.querySelector(".btn-card-open").addEventListener("click", () => {
      chrome.tabs.create({ url: item.url });
    });

    // 個別ダウンロードボタン
    const dlBtn = card.querySelector(".btn-card-dl");
    dlBtn.addEventListener("click", () => {
      dlBtn.disabled = true;
      dlBtn.textContent = "⏳...";
      chrome.runtime.sendMessage({
        action: "downloadItem",
        item: item
      }, (res) => {
        if (res && res.success) {
          dlBtn.textContent = "✅";
          dlBtn.style.background = "#00ba7c";
          setTimeout(() => {
            dlBtn.textContent = "保存";
            dlBtn.style.background = "";
            dlBtn.disabled = false;
          }, 3000);
        } else {
          dlBtn.textContent = "❌";
          dlBtn.style.background = "#f4212e";
          dlBtn.title = res?.error || "ダウンロードに失敗しました";
          setTimeout(() => {
            dlBtn.textContent = "保存";
            dlBtn.style.background = "";
            dlBtn.disabled = false;
          }, 4000);
        }
      });
    });

    container.appendChild(card);
  });
}

// 一括ダウンロード
function downloadAllMedia() {
  const btn = document.getElementById("btnDownloadAll");
  const filtered = currentMediaList.filter(item => {
    if (currentFilter === "image") return item.type === "image";
    if (currentFilter === "video") return item.type === "video";
    return true;
  });

  if (filtered.length === 0) return;

  btn.disabled = true;
  btn.textContent = `⏳ 保存中 (0/${filtered.length})...`;

  chrome.runtime.sendMessage({
    action: "downloadBatch",
    items: filtered
  }, (res) => {
    btn.textContent = `✅ ${filtered.length}件 保存完了!`;
    setTimeout(() => {
      btn.textContent = "⚡ 一括ダウンロード";
      btn.disabled = false;
    }, 3000);
  });
}
