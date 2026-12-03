# FurinaIndex · 极客终端

> 一个终端风格的浏览器主页：用命令完成搜索、听歌、待办、翻译、导航空间…把「导航站」做成可交互的 shell。

<p>
  <a href="https://cli.furinaluna.top"><img alt="Live" src="https://img.shields.io/badge/在线-cli.furinaluna.top-4fc08d" /></a>
  <img alt="Vue" src="https://img.shields.io/badge/Vue-3.2-4fc08d?logo=vue.js&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-2-646cff?logo=vite&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white" />
  <img alt="MySQL" src="https://img.shields.io/badge/MySQL-8.0-4479a1?logo=mysql&logoColor=white" />
  <img alt="Docker" src="https://img.shields.io/badge/Docker-Compose-2496ed?logo=docker&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/License-MIT-blue" />
</p>

**在线体验** <https://cli.furinaluna.top> · [English](README_EN.md)

![终端界面](docs/preview.png)

## 能做什么

| 命令 | 作用 |
| --- | --- |
| `search -f github vue` | 多引擎搜索（GitHub / Google / 百度 / 知乎 / B 站…），可指定引擎 |
| `goto` / `baidu` / `bing` / `github` | 直接打开或搜索常用站点 |
| `music 起风了` | 接入网易云音乐，终端内播放 |
| `todo` / `todo add -n 任务` | 待办事项，登录后云端同步 |
| `fanyi hello` | 中英互译（需在服务端配置百度翻译密钥） |
| `space add -n 名称 -l 链接` | 个人导航空间：增删改查、按目录组织 |
| `ping` / `hot` / `date` / `shortcut` | 网络探测、热点榜单、时间、快捷键 |
| `bg` / `bg <url>` / `bg black` | 随机或指定壁纸（电脑横图 / 手机竖图自动切换） |
| `hint` / `reset` / `welcome` | 输入提示、重置配置、问候语 |
| `moyu` | 内置摸鱼小游戏 |

输入 `help` 查看完整命令与用法。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | Vue 3.2 · Vite 2 · TypeScript 4.6 · Pinia · Ant Design Vue 3 · xterm.js · `getopts` 实现 shell 风格参数解析 |
| 后端 | Node.js · Express 4（统一 `POST /api/*`）· express-session · Sequelize 6 · mysql2 |
| 数据 | MySQL 8.0（用户、待办、导航空间） |
| 部署 | Docker 多阶段构建 · Compose（web / api / db）· Nginx 反代 · 独立子域名 |

## 架构

```mermaid
flowchart LR
  B[浏览器] -->|443 cli.furinaluna.top| E["edge 入口<br/>Nginx（与博客共用）"]
  E --> W["index-web<br/>静态资源 :80"]
  W -->|/api| P["index-api<br/>Express :7345"]
  P --> D[("index-db<br/>MySQL 8.0")]
  P --> N[网易云音乐 API]
  P --> F[百度翻译 API]
```

- 前后端同仓，后端所有接口都是 `POST`，统一 `{ code, data, message }` 响应。
- 前端命令由 `src/core` 注册表管理：解析 → 校验 → 执行 → 渲染成终端输出。
- `index-db` 独立容器与卷，和博客的数据库互不影响。

## 本地运行

要求：Node.js ≥ 20、MySQL 8.0。

```bash
git clone https://github.com/FurinaLuna/zcwindex.git
cd zcwindex
npm install

# 配置环境变量（后端通过进程环境变量读取）
cat > .env <<'EOF'
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=furina_index
DB_USER=root
DB_PASSWORD=你的密码
BAIDU_FANYI_APPID=
BAIDU_FANYI_KEY=
EOF

# 建表
mysql -uroot -p furina_index < server/db/ddl.sql

# 起后端（:7345）与前端（Vite）
node --env-file=.env server/src/server.js
npm run dev
```

前端开发环境直接请求 `http://localhost:7345/api`（服务端已开启 CORS），无需代理配置。

## 构建与部署

```bash
npm run build          # vue-tsc + vite build → dist/
docker compose -f deploy/docker-compose.yml --env-file deploy/index.env up -d --build
```

仓库自带 `deploy/`：Dockerfile、`docker-compose.yml`（`index-db` / `index-api` / `index-web`）、`nginx.conf`、`index.env.example` 与 `ops/deploy-index.sh`（拉代码 → 构建 → 启动 → 健康检查）。

线上由服务器上的 `edge` 容器按域名转发到 `index-web`，与博客站点解耦：任一方容器重启不影响另一方。

## 已知限制

- 会话存内存，`index-api` 重启后需重新登录。
- `fanyi` 需要百度翻译开放平台的 `APPID` / `KEY`（免费版够用），未配置时给出明确提示。
- `varbook` 依赖第三方服务，对方不可用时命令会提示稍后再试。
- `music` 依赖网易云音乐接口，部分版权曲目不可播。

## License

[MIT](LICENSE) © 2024-2026 FurinaLuna
