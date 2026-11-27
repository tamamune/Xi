/**
 * バックグラウンドサービスワーカー (ダウンロード制御 & CORSプロキシ)
 */

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // 1. 単一メディアダウンロード
  if (request.action === "downloadItem") {
    downloadSingle(request.item)
      .then(() => sendResponse({ success: true }))
      .catch((err) => {
        console.error("Download failed:", err);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }

  // 2. 一括ダウンロード
  if (request.action === "downloadBatch") {
    downloadMultiple(request.items)
      .then((count) => sendResponse({ success: true, count }))
      .catch((err) => {
        console.error("Batch download failed:", err);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }

  // 3. サムネイル画像プロキシ (CORS/Referrer制限回避用)
  if (request.action === "fetchImageBase64") {
    fetchImageAsBase64(request.url)
      .then((dataUrl) => sendResponse({ success: true, dataUrl }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

/**
 * 拡張機能の権限で画像を fetch し、Base64 Data URL に変換
 */
async function fetchImageAsBase64(url) {
  const resp = await fetch(url, { referrerPolicy: "no-referrer" });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const blob = await resp.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * X (Twitter) のツイートURLから直接の最高画質MP4 URLを取得
 */
async function resolveTwitterVideoUrl(tweetUrl) {
  try {
    const match = tweetUrl.match(/status\/(\d+)/);
    if (!match) return null;
    const tweetId = match[1];

    const apiUrl = `https://api.vxtwitter.com/Twitter/status/${tweetId}`;
    const res = await fetch(apiUrl);
    if (!res.ok) return null;

    const data = await res.json();
    if (data.media_extended && data.media_extended.length > 0) {
      const vid = data.media_extended.find(m => m.type === "video" || m.type === "gif");
      if (vid && vid.url) {
        return vid.url;
      }
    }
    if (data.mediaURLs && data.mediaURLs.length > 0) {
      const vidUrl = data.mediaURLs.find(u => u.includes(".mp4"));
      if (vidUrl) return vidUrl;
    }
  } catch (e) {
    console.warn("Failed to resolve Twitter video via vxtwitter:", e);
  }
  return null;
}

/**
 * Instagram の投稿URLから直接MP4 (映像+音声完全版) を解決
 */
async function resolveInstagramVideoUrlFromPage(pageUrl) {
  try {
    const match = pageUrl.match(/\/(reel|p)\/([a-zA-Z0-9_-]+)/);
    if (!match) return null;
    const shortcode = match[2];

    const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
    const res = await fetch(embedUrl, { referrerPolicy: "no-referrer" });
    if (!res.ok) return null;
    const html = await res.text();

    // video src または JSON 内の video_url
    const matchUrl = html.match(/class="EmbeddedVideo"[^>]*src="([^"]+)"/) ||
                     html.match(/"video_url":"([^"]+)"/);
    if (matchUrl) {
      return matchUrl[1].replace(/&amp;/g, "&").replace(/\\u0026/g, "&");
    }
  } catch (e) {
    console.warn("Failed to resolve Instagram video via embed:", e);
  }
  return null;
}

/**
 * 単一メディアのダウンロード
 */
async function downloadSingle(item) {
  let downloadUrl = item.url;
  const platformFolder = (item.platform || "SNS").replace(/[^a-zA-Z0-9]/g, "_");
  const subPath = `SNS_Downloads/${platformFolder}/${item.filename}`;

  // 1. X (Twitter) の動画URL解決
  if (item.platform === "X (Twitter)" && item.type === "video") {
    const tweetUrl = item.sourceUrl || item.tweetUrl;
    if (tweetUrl && (!downloadUrl || downloadUrl.startsWith("blob:") || !downloadUrl.includes("video.twimg.com"))) {
      const resolved = await resolveTwitterVideoUrl(tweetUrl);
      if (resolved) {
        downloadUrl = resolved;
      }
    }
  }

  // 2. Instagram の動画URL解決
  if (item.platform === "Instagram" && item.type === "video") {
    // blob URL や分割チャンク (bytestart) の場合は、完全版MP4を再解決
    if (!downloadUrl || downloadUrl.startsWith("blob:") || downloadUrl.includes("bytestart=")) {
      const resolved = await resolveInstagramVideoUrlFromPage(item.sourceUrl || "");
      if (resolved) {
        downloadUrl = resolved;
      }
    }
  }

  // 3. 有効な直リンクがない場合は空ファイル作成を防止
  if (!downloadUrl || downloadUrl.startsWith("blob:")) {
    throw new Error("動画の完全なMP4ファイルを取得できませんでした。画面上で動画を再生してから再度お試しください。");
  }

  // 4. Chrome Downloads API で保存
  return new Promise((resolve, reject) => {
    chrome.downloads.download({
      url: downloadUrl,
      filename: subPath,
      saveAs: false
    }, (downloadId) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        // ダウンロード進捗の監視
        resolve(downloadId);
      }
    });
  });
}

/**
 * 複数メディアの一括ダウンロード
 */
async function downloadMultiple(items) {
  let count = 0;
  for (const item of items) {
    try {
      await downloadSingle(item);
      count++;
      await new Promise(r => setTimeout(r, 400));
    } catch (e) {
      console.warn("Download failed for item:", item, e);
    }
  }
  return count;
}
