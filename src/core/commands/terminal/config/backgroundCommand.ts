import { CommandType } from "../../../command";
import { useTerminalConfigStore } from "./terminalConfigStore";
import axios from "axios";
import myAxios from "../../../../plugins/myAxios";

/**
 * 切换终端背景
 * @author FurinaLuna
 */
const backgroundCommand: CommandType = {
  func: "background",
  name: "切换终端背景",
  alias: ["bg"],
  params: [
    {
      key: "url",
      desc: "图片地址（不填则随机）",
      required: false,
    },
  ],
  options: [],
  async action(options, terminal) {
    const { _ } = options;
    let url = (_[0] ?? "").trim();
    const { setBackground } = useTerminalConfigStore();
    if (!url) {
      // 随机获取壁纸
      terminal.writeTextResult("正在挑选一张二次元壁纸…");
      const res: any = await myAxios.post("/background/get/random");
      const base = res?.data;
      if (!base || typeof base !== "string") {
        terminal.writeTextErrorResult("获取随机二次元壁纸失败，请稍后重试");
        return;
      }
      // 该接口每次都返回同一个跳转地址，浏览器会命中缓存导致看起来没换图；加随机参数强制换一张
      url = base + (base.includes("?") ? "&" : "?") + "_r=" + Date.now();
      setBackground(url);
      terminal.writeTextSuccessResult("已切换随机二次元壁纸（再执行一次 bg 可换一张）");
      return;
    }
    if (url === "reset" || url === "black") {
      setBackground("black");
      terminal.writeTextSuccessResult("已恢复纯黑背景");
      return;
    }
    setBackground(url);
    terminal.writeTextSuccessResult("背景已切换");
  },
};

export default backgroundCommand;
