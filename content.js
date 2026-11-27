/**
 * SNS メディア抽出コンテンツスクリプト (X & Instagram)
 */

(() => {
  function extractMediaFromPage() {
    const hostname = window.location.hostname;
    const mediaList = [];
    const seenUrls = new Set();

    if (hostname.includes("twitter.com") || hostname.includes("x.com")) {
      extractTwitterMedia(mediaList, seenUrls);
    } else if (hostname.includes("instagram.com")) {
      extractInstagramMedia(mediaList, seenUrls);
    }

    return mediaList;
  }

  // --- X (Twitter) のメディア抽出 ---
  function extractTwitterMedia(mediaList, seenUrls) {
    // 1. 画像 (twimg.com/media)
    const images = document.querySelectorAll('img[src*="pbs.twimg.com/media/"]');
    images.forEach((img, idx) => {
      let src = img.src;
      if (!src || src.includes("profile_images") || src.includes("hashflags") || src.includes("emoji")) {
        return;
      }

      let origUrl = src;
      try {
        const urlObj = new URL(src);
        if (urlObj.searchParams.has("format")) {
          const format = urlObj.searchParams.get("format");
          origUrl = `${urlObj.origin}${urlObj.pathname}?format=${format}&name=orig`;
        } else {
          origUrl = src.replace(/name=[a-zA-Z0-9_]+/, "name=orig");
        }
      } catch (e) {
        origUrl = src;
      }

      if (!seenUrls.has(origUrl)) {
        seenUrls.add(origUrl);

        const article = img.closest("article");
        let user = "twitter_media";
        let tweetUrl = "";
        if (article) {
          const userElem = article.querySelector('[data-testid="User-Name"]');
          if (userElem) {
            const handleMatch = userElem.innerText.match(/@(\w+)/);
            if (handleMatch) user = handleMatch[1];
          }
          const timeLink = article.querySelector("time")?.closest("a");
          if (timeLink && timeLink.href) tweetUrl = timeLink.href;
        }

        mediaList.push({
          id: `tw_img_${mediaList.length + 1}`,
          platform: "X (Twitter)",
          type: "image",
          url: origUrl,
          previewUrl: src,
          filename: `${user}_${Date.now()}_${idx + 1}.jpg`,
          author: user,
          sourceUrl: tweetUrl || window.location.href
        });
      }
    });

    // 2. 動画 (video要素)
    const videos = document.querySelectorAll("video");
    videos.forEach((vid, idx) => {
      const article = vid.closest("article");
      let user = "twitter_video";
      let tweetUrl = "";
      if (article) {
        const userElem = article.querySelector('[data-testid="User-Name"]');
        if (userElem) {
          const handleMatch = userElem.innerText.match(/@(\w+)/);
          if (handleMatch) user = handleMatch[1];
        }
        const timeLink = article.querySelector("time")?.closest("a");
        if (timeLink && timeLink.href) tweetUrl = timeLink.href;
      }

      if (!tweetUrl && window.location.href.includes("/status/")) {
        tweetUrl = window.location.href;
      }

      // サムネイル画像
      let poster = vid.poster || "";
      if (!poster && article) {
        const posterImg = article.querySelector('img[src*="pbs.twimg.com/media/"]');
        if (posterImg) poster = posterImg.src;
      }

      const key = tweetUrl || vid.src || `tw_vid_${idx}`;
      if (!seenUrls.has(key)) {
        seenUrls.add(key);

        mediaList.push({
          id: `tw_vid_${mediaList.length + 1}`,
          platform: "X (Twitter)",
          type: "video",
          url: tweetUrl || vid.src,
          tweetUrl: tweetUrl,
          previewUrl: poster,
          filename: `${user}_video_${Date.now()}_${idx + 1}.mp4`,
          author: user,
          sourceUrl: tweetUrl || window.location.href
        });
      }
    });
  }

  // --- Instagram の動画サムネイルを100%確実に特定する関数 ---
  function resolveInstagramVideoPoster(vidElement) {
    // 1. videoタグの現在の描画フレームをCanvasで直接キャプチャ
    try {
      if (vidElement && vidElement.videoWidth > 0 && vidElement.videoHeight > 0) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.min(vidElement.videoWidth, 320);
        canvas.height = Math.min(vidElement.videoHeight, 320);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(vidElement, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
        if (dataUrl && dataUrl.length > 200) {
          return dataUrl;
        }
      }
    } catch (e) {}

    // 2. vid.poster 属性
    if (vidElement.poster && !vidElement.poster.startsWith("blob:")) {
      return vidElement.poster;
    }

    // 3. meta[property="og:image"] (Instagram投稿の公式カバー画像)
    const ogImg = document.querySelector('meta[property="og:image"]');
    if (ogImg && ogImg.content && ogImg.content.startsWith("http")) {
      return ogImg.content;
    }

    // 4. script タグ内の "thumbnail_src" または "display_url"
    try {
      const scripts = document.querySelectorAll("script");
      for (const s of scripts) {
        const text = s.textContent || "";
        if (text.includes("thumbnail_src")) {
          const match = text.match(/"thumbnail_src":"([^"]+)"/);
          if (match) {
            return match[1].replace(/\\u0026/g, "&").replace(/\\/g, "");
          }
        }
        if (text.includes("display_url")) {
          const match = text.match(/"display_url":"([^"]+)"/);
          if (match) {
            return match[1].replace(/\\u0026/g, "&").replace(/\\/g, "");
          }
        }
      }
    } catch (e) {}

    // 5. 近くの img 要素
    const container = vidElement.closest("article") || vidElement.closest('div[role="dialog"]') || vidElement.parentElement;
    if (container) {
      const imgs = container.querySelectorAll("img");
      for (const img of imgs) {
        if (img.src && !img.src.includes("150x150") && img.width > 80) {
          return img.src;
        }
      }
    }

    return "";
  }

  // --- Instagram の完全な動画URL (音声+映像一体型 MP4) を解決 ---
  function resolveInstagramFullVideoUrl(vidElement) {
    let src = vidElement.src || vidElement.querySelector("source")?.src;
    if (src && src.startsWith("http") && !src.startsWith("blob:") && src.includes(".mp4") && !src.includes("&bytestart=")) {
      return src;
    }

    const ogVideo = document.querySelector('meta[property="og:video"], meta[property="og:video:secure_url"]');
    if (ogVideo && ogVideo.content && ogVideo.content.startsWith("http")) {
      return ogVideo.content;
    }

    try {
      const scripts = document.querySelectorAll("script");
      for (const s of scripts) {
        const text = s.textContent || "";
        if (text.includes("progressive_download_url")) {
          const match = text.match(/"progressive_download_url":"([^"]+)"/);
          if (match) {
            return match[1].replace(/\\u0026/g, "&").replace(/\\/g, "");
          }
        }
        if (text.includes("video_versions")) {
          const match = text.match(/"video_versions":\s*\[\s*\{[^}]*"url":"([^"]+)"/);
          if (match) {
            return match[1].replace(/\\u0026/g, "&").replace(/\\/g, "");
          }
        }
      }
    } catch (e) {}

    return null;
  }

  // --- Instagram のメディア抽出 ---
  function extractInstagramMedia(mediaList, seenUrls) {
    // 1. 画像 (img)
    const images = document.querySelectorAll("article img, main img, div[role='dialog'] img");
    images.forEach((img, idx) => {
      let src = img.src;
      if (!src || src.includes("150x150") || src.includes("s150x150") || img.width < 120) {
        return;
      }

      let author = "Instagram";
      let postUrl = "";
      const article = img.closest("article") || img.closest('div[role="dialog"]');
      if (article) {
        const headerLink = article.querySelector('header a[role="link"], a.notranslate, span._ap3a a');
        if (headerLink && headerLink.innerText) {
          author = headerLink.innerText.trim().replace(/^@/, "");
        }
        const aLink = article.querySelector('a[href*="/p/"], a[href*="/reel/"]');
        if (aLink && aLink.href) postUrl = aLink.href;
      }

      if (img.srcset) {
        try {
          const candidates = img.srcset.split(",").map(part => {
            const [url, width] = part.trim().split(" ");
            return { url, w: parseInt(width) || 0 };
          });
          candidates.sort((a, b) => b.w - a.w);
          if (candidates.length > 0 && candidates[0].url) {
            src = candidates[0].url;
          }
        } catch (e) {}
      }

      if (!seenUrls.has(src)) {
        seenUrls.add(src);
        mediaList.push({
          id: `ig_img_${mediaList.length + 1}`,
          platform: "Instagram",
          type: "image",
          url: src,
          previewUrl: src,
          filename: `${author}_${Date.now()}_${idx + 1}.jpg`,
          author: author,
          sourceUrl: postUrl || window.location.href
        });
      }
    });

    // 2. 動画 (video要素)
    const videos = document.querySelectorAll("video");
    videos.forEach((vid, idx) => {
      let author = "Instagram";
      let postUrl = "";
      const article = vid.closest("article") || vid.closest('div[role="dialog"]');
      if (article) {
        const headerLink = article.querySelector('header a[role="link"], a.notranslate, span._ap3a a');
        if (headerLink && headerLink.innerText) {
          author = headerLink.innerText.trim().replace(/^@/, "");
        }
        const aLink = article.querySelector('a[href*="/reel/"], a[href*="/p/"]');
        if (aLink && aLink.href) postUrl = aLink.href;
      }

      if (!postUrl && (window.location.href.includes("/reel/") || window.location.href.includes("/p/"))) {
        postUrl = window.location.href;
      }

      // 完全なMP4動画URLを解決
      const fullMp4 = resolveInstagramFullVideoUrl(vid);

      // サムネイル画像の確実な取得
      const poster = resolveInstagramVideoPoster(vid);

      const finalUrl = fullMp4 || postUrl || vid.src;
      const key = finalUrl || `ig_vid_${idx}`;

      if (finalUrl && !seenUrls.has(key)) {
        seenUrls.add(key);
        mediaList.push({
          id: `ig_vid_${mediaList.length + 1}`,
          platform: "Instagram",
          type: "video",
          url: finalUrl,
          previewUrl: poster, // Canvasキャプチャ / og:image / thumbnail_src
          filename: `${author}_video_${Date.now()}_${idx + 1}.mp4`,
          author: author,
          sourceUrl: postUrl || window.location.href
        });
      }
    });
  }

  // メッセージリスナー
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "scanMedia") {
      const results = extractMediaFromPage();
      sendResponse({
        success: true,
        count: results.length,
        media: results,
        pageUrl: window.location.href,
        title: document.title
      });
      return true;
    }
  });
})();
