const axios = require("axios");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const http = axios.create({
  timeout: 8000,
  headers: { "User-Agent": UA },
  validateStatus: (status) => status >= 200 && status < 400,
});

/**
 * 随机二次元背景图（yppp.net，夜轻 API）
 *
 * 直接用它的 JSON 模式拿「图片直链 + 宽高」：
 *   GET https://api.yppp.net/pc?return=json  → 横图
 *   GET https://api.yppp.net/pe?return=json  → 竖图
 * 返回示例：{ code: "200", acgurl: "https://list.yppp.net/...", width, height, size }
 *
 * 备注：服务有速率限制（10 秒 20 次），这里一次请求就返回直链，不做循环抓取。
 *
 * @param {boolean} isMobile 手机端取竖图（pe），电脑端取横图（pc）
 * @return {Promise<string>} 图片直链
 */
async function getRandomBackground(isMobile) {
  const kinds = isMobile ? ["pe", "pc"] : ["pc", "pe"];
  let lastError = null;
  for (const kind of kinds) {
    try {
      const res = await http.get("https://api.yppp.net/" + kind, {
        params: { return: "json" },
      });
      const body = res.data || {};
      const url = body.acgurl;
      if (body.code === "200" && /^https:\/\//.test(String(url))) {
        return String(url);
      }
      lastError = new Error("unexpected response: " + JSON.stringify(body));
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error("background api failed");
}

module.exports = {
  getRandomBackground,
};
