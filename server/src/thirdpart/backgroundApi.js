const axios = require("axios");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const http = axios.create({
  timeout: 8000,
  headers: { "User-Agent": UA },
  validateStatus: (status) => status >= 200 && status < 400,
});

/**
 * 图片池：按端分池（pc = 电脑横图，pe = 手机竖图）
 * 每次批量拉一批候选，避免每次切换都打第三方接口（也避开限频）
 */
const POOL_MAX_AGE = 30 * 60 * 1000;
const pools = {
  pc: { list: [], fetchedAt: 0 },
  pe: { list: [], fetchedAt: 0 },
};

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
 * 解析重定向接口（alcy / loliapi / xjh / yppp 这类 302 到随机图的接口）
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
 * yppp.net：精选二次元壁纸（官方图/高质量同人）
 * /pc = 电脑横图（约 450 张），/pe = 手机竖图（更多）
 * 每次请求 302 给一张，所以这里多取几次攒一批
 * @param {"pc"|"pe"} kind
 * @return {Promise<string[]>}
 */
async function fetchYpppBatch(kind) {
  const found = new Set();
  for (let i = 0; i < 12; i++) {
    try {
      const url = await resolveRedirect(
        "https://api.yppp.net/" + kind,
        "https://api.yppp.net"
      );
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
 * Lolicon（Pixiv 图库，数量大、画质高；R18 已过滤、排除 AI），一次取一批
 * @param {"pc"|"pe"} kind
 * @return {Promise<string[]>}
 */
async function fetchLoliconBatch(kind) {
  const res = await http.get("https://api.lolicon.app/setu/v2", {
    params: { r18: 0, num: 20, size: "regular", excludeAI: true },
  });
  const body = res.data || {};
  if (body.error) {
    throw new Error("lolicon: " + body.error);
  }
  const list = Array.isArray(body.data) ? body.data : [];
  const withUrl = list.filter(
    (item) => item && item.urls && item.urls.regular && !hasSensitiveTag(item)
  );
  if (kind === "pe") {
    // 手机端要竖图
    const tall = withUrl.filter((item) => item.height >= item.width * 1.3);
    return tall.map((item) => item.urls.regular);
  }
  const wide = withUrl.filter(
    (item) => item.width >= 1200 && item.width >= item.height * 1.05
  );
  const squarish = withUrl.filter(
    (item) => item.width >= 1000 && item.width >= item.height
  );
  const chosen = wide.length >= 3 ? wide : squarish.length ? squarish : withUrl;
  return chosen.map((item) => item.urls.regular);
}

/**
 * Safebooru（大量动漫图，按 landscape 标签筛选横图），一次取一批
 * @return {Promise<string[]>}
 */
async function fetchSafebooruBatch() {
  const res = await http.get("https://safebooru.org/index.php", {
    params: {
      page: "dapi",
      s: "post",
      q: "index",
      json: 1,
      limit: 100,
      tags: "1girl landscape rating:safe",
    },
  });
  const list = Array.isArray(res.data) ? res.data : [];
  return list
    .filter(
      (item) =>
        item && item.file_url && item.width >= 1600 && item.width >= item.height * 1.2
    )
    .map((item) => item.file_url);
}

/**
 * 国内 CDN 单图源（alcy / loliapi / xjh），作为兜底
 * @param {"pc"|"pe"} kind
 * @return {Promise<string[]>}
 */
async function fetchCdnBatch(kind) {
  const candidates = [];
  const apis =
    kind === "pe"
      ? [
          ["https://t.alcy.cc/mobile", "https://t.alcy.cc"],
          ["https://www.loliapi.com/acg/", "https://www.loliapi.com"],
          ["https://img.xjh.me/random_img.php?type=bg&ctype=acg&return=302", "https://img.xjh.me"],
        ]
      : [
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
 * 补货：yppp 精选优先，其次 Safebooru / Lolicon，最后国内 CDN
 * @param {"pc"|"pe"} kind
 * @return {Promise<void>}
 */
async function refillPool(kind) {
  const poolState = pools[kind] || pools.pc;
  const batches = [];
  batches.push([fetchYpppBatch, true]);
  if (kind !== "pe") {
    batches.push([fetchSafebooruBatch, true]);
  }
  batches.push([
    async (k) => {
      // Lolicon 有频率限制，失败等几秒再试一次
      try {
        return await fetchLoliconBatch(k);
      } catch (e) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        return fetchLoliconBatch(k);
      }
    },
    true,
  ]);
  batches.push([fetchCdnBatch, false]);

  for (const [batch, trusted] of batches) {
    try {
      const urls = await batch(kind);
      const fresh = urls
        .filter((url) => url && !poolState.list.some((item) => item.url === url))
        .map((url) => ({ url, trusted }));
      if (fresh.length) {
        poolState.list.push(...shuffle(fresh));
        poolState.fetchedAt = Date.now();
        return;
      }
    } catch (e) {
      console.warn("background source failed (" + kind + "):", e && e.message);
    }
  }
  poolState.fetchedAt = Date.now();
}

/**
 * 随机获取二次元背景图（按端取竖/横图，多源兜底 + 图片池）
 * @param {boolean} isMobile 是否移动端
 * @return {Promise<string|null>}
 */
async function getRandomBackground(isMobile) {
  const kind = isMobile ? "pe" : "pc";
  const poolState = pools[kind];
  for (let attempt = 0; attempt < 6; attempt++) {
    if (!poolState.list.length || Date.now() - poolState.fetchedAt > POOL_MAX_AGE) {
      await refillPool(kind);
      if (!poolState.list.length) {
        return null;
      }
    }
    const item = poolState.list.pop();
    if (item.trusted || (await isImageAlive(item.url))) {
      return item.url;
    }
  }
  return null;
}

// 启动后预热两端图片池（失败不影响服务，首次请求会再补）
setTimeout(() => {
  refillPool("pc").catch((e) =>
    console.warn("background pool (pc) warmup failed:", e && e.message)
  );
  refillPool("pe").catch((e) =>
    console.warn("background pool (pe) warmup failed:", e && e.message)
  );
}, 3000);

module.exports = {
  getRandomBackground,
};
