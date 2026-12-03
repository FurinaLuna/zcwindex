# FurinaIndex · Geek Terminal

> A terminal-style browser homepage: search, music, todos, translation and more — turn a link page into an interactive shell.

<p>
  <a href="https://cli.furinaluna.top"><img alt="Live" src="https://img.shields.io/badge/Live-cli.furinaluna.top-4fc08d" /></a>
  <img alt="Vue" src="https://img.shields.io/badge/Vue-3.2-4fc08d?logo=vue.js&logoColor=white" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-2-646cff?logo=vite&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white" />
  <img alt="MySQL" src="https://img.shields.io/badge/MySQL-8.0-4479a1?logo=mysql&logoColor=white" />
  <img alt="Docker" src="https://img.shields.io/badge/Docker-Compose-2496ed?logo=docker&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/License-MIT-blue" />
</p>

**Live** <https://cli.furinaluna.top> · [中文](README.md)

![Terminal](docs/preview.png)

## Commands

| Command | Description |
| --- | --- |
| `search -f github vue` | Search across GitHub / Google / Bing / Zhihu / Bilibili … |
| `goto` / `baidu` / `bing` / `github` | Open or search common sites |
| `music 起风了` | Play music from NetEase Cloud Music inside the terminal |
| `todo` / `todo add -n task` | Todos, synced to the cloud after login |
| `fanyi hello` | Translation (needs Baidu Translate key on the server) |
| `space add -n name -l url` | Personal link spaces: add, list, move, remove |
| `ping` / `hot` / `date` / `shortcut` | Network probe, trending list, time, shortcuts |
| `bg` / `bg <url>` / `bg black` | Random or custom wallpaper (landscape on desktop, portrait on mobile) |
| `hint` / `reset` / `welcome` | Input hints, reset config, welcome message |
| `moyu` | A tiny game hidden in the terminal |

Type `help` for the full list.

## Stack

| Layer | Tech |
| --- | --- |
| Frontend | Vue 3.2 · Vite 2 · TypeScript 4.6 · Pinia · Ant Design Vue 3 · xterm.js · `getopts` shell-style argument parsing |
| Backend | Node.js · Express 4 (all endpoints are `POST /api/*`) · express-session · Sequelize 6 · mysql2 |
| Data | MySQL 8.0 (users, todos, link spaces) |
| Deploy | Multi-stage Docker build · Compose (web / api / db) · Nginx reverse proxy · subdomain |

## Architecture

```mermaid
flowchart LR
  B[Browser] -->|443| E["edge<br/>Nginx (shared with the blog)"]
  E --> W["index-web<br/>static :80"]
  W -->|/api| P["index-api<br/>Express :7345"]
  P --> D[("index-db<br/>MySQL 8.0")]
  P --> N[NetEase Cloud Music API]
  P --> F[Baidu Translate API]
```

- One repo for frontend and backend; every API returns `{ code, data, message }`.
- Commands live in a registry under `src/core`: parse → validate → execute → render.
- `index-db` is an independent container and volume, isolated from the blog database.

## Local development

Requirements: Node.js ≥ 20, MySQL 8.0.

```bash
git clone https://github.com/FurinaLuna/zcwindex.git
cd zcwindex
npm install

cat > .env <<'EOF'
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=furina_index
DB_USER=root
DB_PASSWORD=your_password
BAIDU_FANYI_APPID=
BAIDU_FANYI_KEY=
EOF

mysql -uroot -p furina_index < server/db/ddl.sql

node --env-file=.env server/src/server.js   # API on :7345
npm run dev                                 # Vite dev server
```

The frontend calls `http://localhost:7345/api` directly in development (CORS is enabled server-side).

## Build & deploy

```bash
npm run build          # vue-tsc + vite build → dist/
docker compose -f deploy/docker-compose.yml --env-file deploy/index.env up -d --build
```

`deploy/` contains the Dockerfile, `docker-compose.yml` (`index-db` / `index-api` / `index-web`), `nginx.conf`, `index.env.example` and `ops/deploy-index.sh` (pull → build → up → health check).

In production the server's `edge` container routes the domain to `index-web`; the blog and this site are decoupled, so restarting one does not affect the other.

## Known limitations

- Sessions are kept in memory; restarting `index-api` requires signing in again.
- `fanyi` requires a Baidu Translate `APPID` / `KEY` (the free tier is enough).
- `varbook` depends on a third-party service and fails gracefully when it is unavailable.
- `music` relies on the NetEase Cloud Music API; some licensed tracks cannot be played.

## License

[MIT](LICENSE) © 2024-2026 FurinaLuna
