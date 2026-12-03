# 部署（生产）

线上地址：<https://cli.furinaluna.top>

## 结构

```
edge (博客那套的 nginx:1.27-alpine，公网 80/443)
  ├── furinaluna.top / www      → luna-blog-web
  ├── myadmin.furinaluna.top    → luna-blog-web（只开后台）
  └── cli.furinaluna.top        → index-web（本项目）
```

本项目自己是完整的三个容器，和博客**不共享**任何进程或数据库：

| 服务 | 镜像 | 说明 |
| --- | --- | --- |
| `index-db` | mysql:8.0 | 独立卷 `deploy_index-mysql-data`，库 `furina_index` |
| `index-api` | 本项目 Dockerfile `api` 阶段 | Express，内网 7345，只连 `index-db` |
| `index-web` | 本项目 Dockerfile `web` 阶段 | nginx 托管前端并反代 `/api`，只暴露给 edge |

唯一共用的东西是 `edge` 容器（入口）和 `edge-net` 网络。停掉博客的 web 容器，`cli` 照常访问；反过来也一样。

## 首次部署（已由 Agent 完成，这里留作记录）

```bash
# 1. 数据库容器
cd /var/www/luna-blog/index-src
docker compose -f deploy/docker-compose.yml --env-file deploy/index.env up -d index-db

# 2. 等 healthy 后导入表结构（DDL 或旧库 dump）
docker exec -i deploy-index-db-1 sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot furina_index' < server/db/ddl.sql

# 3. 起 api + web
docker compose -f deploy/docker-compose.yml --env-file deploy/index.env up -d
```

## 日常更新

**推荐：直接 `git push`。** 服务器上有一个 systemd timer（`luna-index-autodeploy.timer`），每 2 分钟检查一次 `origin/main`：

```text
push → 服务器 fetch 发现新提交 → 就地构建镜像 → 滚动重启 index-api / index-web → 健康检查
```

不需要在 GitHub 里配置任何密钥（SSH key / GHCR token 都不需要）。最多 2 分钟后自动上线，构建失败时旧容器继续跑、不会把站点弄挂。

查看自动部署状态：

```bash
sudo systemctl list-timers luna-index-autodeploy.timer
sudo journalctl -u luna-index-autodeploy.service -n 50 --no-pager
```

**手动 / 应急（与自动部署等价）：**

```bash
ssh ubuntu@43.143.72.12
cd /var/www/luna-blog/index-src
sudo -u deploy git pull
sudo bash deploy/ops/deploy-index.sh      # 不带参数 = 在服务器就地构建
```

部署过程只影响 `index-api` / `index-web`，中间约 5–15 秒 502；`index-db` 不动，数据不会丢；`edge` 不用动。

## 配置

- 环境变量：`/var/www/luna-blog/index-src/deploy/index.env`（600，root），模板见 `deploy/index.env.example`
- 数据库密码：`/var/www/luna-blog/secrets/index-db-password`
- 改完配置后 `docker compose ... up -d` 让 `index-api` 重新读环境变量即可

## 注意

- `index-api` 的登录 session 存在内存里，容器重启后需要重新登录（这是原项目设计，未改）。
- 原 `.env` 里的 Aiven 云数据库已不可用（主机 DNS 不解析），已改为本机独立 MySQL。
- 证书由博客那套的 certbot 统一签发，`cli.furinaluna.top` 已包含在证书 SAN 里，无需单独配置。

<!-- autodeploy: 自检标记 20261203-192421 -->
<!-- autodeploy 复检 192950 -->
