import { CommandType } from "../../command";
import { translate } from "./fanYiApi";

/**
 * 翻译命令
 * @author FurinaLuna
 */
const fanyiCommand: CommandType = {
  func: "fanyi",
  name: "翻译",
  alias: [],
  params: [
    {
      key: "word",
      desc: "要翻译的文本",
      required: true,
    },
  ],
  options: [
    {
      key: "from",
      desc: "源语言",
      alias: ["f"],
      type: "string",
      defaultValue: "auto",
    },
    {
      key: "to",
      desc: "目标语言",
      alias: ["t"],
      type: "string",
      defaultValue: "auto",
    },
  ],
  async action(options, terminal) {
    const { _, from, to } = options;
    if (_.length < 1) {
      terminal.writeTextErrorResult("参数不能为空");
      return;
    }
    const keywords = _.join(" ");
    const res: any = await translate(keywords, {
      from,
      to,
    });
    const transResult = res?.data?.trans_result;
    if (res?.code === 0 && Array.isArray(transResult) && transResult.length > 0) {
      terminal.writeTextSuccessResult(
        `翻译结果：${transResult.map((item: any) => item.dst).join("\n")}`
      );
      return;
    }
    // 后端未配置百度翻译时，会把百度的错误码放在 data 里返回
    const baiduMsg = res?.data?.error_msg;
    if (baiduMsg) {
      terminal.writeTextErrorResult(
        "翻译服务不可用（" + baiduMsg + "），请在服务器 index.env 配置 BAIDU_FANYI_APPID / BAIDU_FANYI_KEY 后重启 index-api"
      );
      return;
    }
    terminal.writeTextErrorResult(res?.message ?? "翻译失败");
  },
};

export default fanyiCommand;
