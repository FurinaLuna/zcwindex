const axios = require("axios");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const http = axios.create({
  timeout: 8000,
  headers: { "User-Agent": UA },
  validateStatus: (status) => status >= 200 && status < 400,
});

/** 图片池：每次批量拉一批候选，避免每次切换都打第三方接口（也避开限频） */
const POOL_MAX_AGE = 30 * 60 * 1000;
const pool = [];
let poolFetchedAt = 0;

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * 校验图片地址可用（HEAD，避免把 404 给前端）
 * @param url
 * @return {Promise<boolean>}
 */
async function isImageAlive(url) {
  if (!url || !/^https:\/\//.test(url)) {
    return false;
  }
  try {
    const res = await http.head(url, { timeout: 3000, maxRedirects: 3 });
    const type = String(res.headers["content-type"] || "");
    return res.status === 200 && type.startsWith("image/");
  } catch (e) {
    return false;
  }
}

/** 公开站点用的敏感标签黑名单（r18=0 仍可能有擦边图） */
const SENSITIVE_TAGS = [
  "lingerie", "underwear", "panties", "bikini", "swimsuit", "cleavage",
  "nude", "topless", "bra", "see-through", "wet clothes", "bondage", "pov", "bed",
  "leotard", "ass", "thighs", "lying",
];

function hasSensitiveTag(item) {
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const text = (tags.join(",") + "," + String(item.title || "")).toLowerCase();
  return SENSITIVE_TAGS.some((tag) => text.includes(tag));
}

/**
 * Lolicon（Pixiv 图库，数量大、画质高；R18 已过滤、排除 AI），一次取一批
 * @return {Promise<string[]>}
 */
async function fetchLoliconBatch() {
  const res = await http.get("https://api.lolicon.app/setu/v2", {
    params: { r18: 0, num: 20, size: "regular", excludeAI: true },
  });
  const body = res.data || {};
  if (body.error) {
    throw new Error("lolicon: " + body.error);
  }
  const list = Array.isArray(body.data) ? body.data : [];
  const withUrl = list.filter((item) => item && item.urls && item.urls.regular && !hasSensitiveTag(item));
  const wide = withUrl.filter((item) => item.width >= 1200 && item.width >= item.height * 1.05);
  const squarish = withUrl.filter((item) => item.width >= 1000 && item.width >= item.height);
  const chosen = wide.length >= 3 ? wide : squarish.length ? squarish : withUrl;
  return chosen.map((item) => item.urls.regular);
}

/**
 * Safebooru（大量动漫图，按 landscape 标签筛选横图），一次取一批
 * @return {Promise<string[]>}
 */
async function fetchSafebooruBatch() {
  const res = await http.get("https://safebooru.org/index.php", {
    params: { page: "dapi", s: "post", q: "index", json: 1, limit: 100, tags: "1girl landscape rating:safe" },
  });
  const list = Array.isArray(res.data) ? res.data : [];
  return list
    .filter((item) => item && item.file_url && item.width >= 1600 && item.width >= item.height * 1.2)
    .map((item) => item.file_url);
}

/**
 * 解析重定向接口（alcy / loliapi / xjh 这类 302 到随机图的接口）
 * @param url
 * @param fallbackBase
 * @return {Promise<string|null>}
 */
async function resolveRedirect(url, fallbackBase) {
  const res = await http.get(url, { maxRedirects: 0 });
  const location = res.headers && res.headers.location;
  return location ? new URL(location, fallbackBase || url).toString() : null;
}

/**
 * yppp.net：精选二次元壁纸（官方图/高质量同人），302 到 cdn.yppp.net 的 webp 大图
 * 数量约 450 张（id 1-450），每次请求随机给一张，所以这里多取几次攒一批
 * @return {Promise<string[]>}
 */
async function fetchYpppBatch() {
  const found = new Set();
  for (let i = 0; i < 12; i++) {
    try {
      const url = await resolveRedirect("https://api.yppp.net/pc", "https://api.yppp.net");
      if (url && /^https:\/\/.+\.(webp|jpg|jpeg|png)/i.test(url)) {
        found.add(url);
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
    } catch (e) {
      // 单个失败忽略
    }
  }
  return Array.from(found);
}

/**
 * 国内 CDN 单图源（alcy / loliapi / xjh），作为兜底
 * @return {Promise<string[]>}
 */
async function fetchCdnBatch() {
  const candidates = [];
  const apis = [
    ["https://t.alcy.cc/pc", "https://t.alcy.cc"],
    ["https://t.alcy.cc/moe", "https://t.alcy.cc"],
    ["https://www.loliapi.com/acg/", "https://www.loliapi.com"],
    ["https://img.xjh.me/random_img.php?type=bg&ctype=acg&return=302", "https://img.xjh.me"],
  ];
  for (const [api, base] of apis) {
    try {
      const url = await resolveRedirect(api, base);
      if (url) {
        candidates.push(url);
      }
    } catch (e) {
      // 忽略单个源失败
    }
  }
  return candidates;
}

/**
 * 补货：优先 Pixiv(Lolicon) 批量，失败再用 Safebooru，最后国内 CDN
 * @return {Promise<void>}
 */
async function refillPool() {
  // Safebooru 有强制的 rating:safe，适合放在公开展示站点的第一位
  const batches = [
    fetchYpppBatch,
    fetchSafebooruBatch,
    async () => {
      // Lolicon 有频率限制，失败等几秒再试一次
      try {
        return await fetchLoliconBatch();
      } catch (e) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        return fetchLoliconBatch();
      }
    },
    fetchCdnBatch,
  ];
  for (const batch of batches) {
    try {
      const urls = await batch();
      const trusted = batch !== fetchCdnBatch;
      const fresh = urls
        .filter((url) => url && !pool.some((item) => item.url === url))
        .map((url) => ({ url, trusted }));
      if (fresh.length) {
        pool.push(...shuffle(fresh));
        poolFetchedAt = Date.now();
        return;
      }
    } catch (e) {
      console.warn("background source failed:", e && e.message);
    }
  }
  poolFetchedAt = Date.now();
}

/**
 * 随机获取二次元背景图（多源兜底 + 图片池，返回可直接引用的 https 图片地址）
 * @return {Promise<string|null>}
 */
async function getRandomBackground() {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (!pool.length || Date.now() - poolFetchedAt > POOL_MAX_AGE) {
      await refillPool();
      if (!pool.length) {
        return null;
      }
    }
    const item = pool.pop();
    if (item.trusted || (await isImageAlive(item.url))) {
      return item.url;
    }
  }
  return null;
}

// 启动后预热图片池（失败不影响服务，首次请求会再补）
setTimeout(() => {
  refillPool().catch((e) => console.warn("background pool warmup failed:", e && e.message));
}, 3000);

module.exports = {
  getRandomBackground,
};
