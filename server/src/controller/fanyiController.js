const { translate } = require("../thirdpart/baiduFanYi/baiduFanYiApi");
const MyError = require("../exception");
const {
  REQUEST_PARAMS_ERROR_CODE,
  THIRD_PART_SERVICE_ERROR_CODE,
} = require("../exception/errorCode");

/**
 * 翻译接口
 * @param event
 * @param req
 * @param res
 */
async function translateApi(event, req, res) {
  const { keywords, config } = event;
  if (!keywords) {
    throw new MyError(REQUEST_PARAMS_ERROR_CODE, "请输入关键词");
  }
  const result = await translate(keywords, config);
  if (!result) {
    throw new MyError(THIRD_PART_SERVICE_ERROR_CODE);
  }
  // 百度翻译未授权/参数错误时会返回 error_code，这里转成业务错误，避免前端当成成功
  if (result.error_code) {
    throw new MyError(
      THIRD_PART_SERVICE_ERROR_CODE,
      "翻译服务不可用（" + (result.error_msg || result.error_code) + "），请检查服务器 BAIDU_FANYI_APPID / BAIDU_FANYI_KEY"
    );
  }
  return result;
}

module.exports = {
  translateApi,
};
