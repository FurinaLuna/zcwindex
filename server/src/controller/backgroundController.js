const { getRandomBackground } = require("../thirdpart/backgroundApi");
const MyError = require("../exception");
const { THIRD_PART_SERVICE_ERROR_CODE } = require("../exception/errorCode");

/**
 * 随机获取背景
 * @param event
 * @param req
 * @param res
 */
async function getRandomBackgroundApi(event, req, res) {
  // 手机上取竖图（yppp 的 /pe），电脑上取横图（/pc）
  const ua = String((req && req.headers && req.headers["user-agent"]) || "");
  const isMobile = /Mobile|Android|iPhone|iPad|iPod|HarmonyOS/i.test(ua);
  const result = await getRandomBackground(isMobile);
  if (!result) {
    throw new MyError(THIRD_PART_SERVICE_ERROR_CODE);
  }
  return result;
}

module.exports = {
  getRandomBackgroundApi,
};
