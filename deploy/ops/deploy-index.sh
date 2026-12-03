#!/usr/bin/env bash
# =============================================================================
# deploy-index.sh - 在服务器上更新 FurinaIndex（拉代码 → 重建镜像 → 滚动重启 → 健康检查）
#
# 用法：
#   sudo bash /var/www/luna-blog/index-src/deploy/ops/deploy-index.sh
#
# 说明：
#   * 代码在 /var/www/luna-blog/index-src（仓库属主是 deploy，root 执行时切回该用户 git）
#   * 对外由博客那套的 edge 容器按域名转发（cli.furinaluna.top -> index-web:80），
#     本脚本不碰 80/443，也不影响博客；只有 edge 容器是两边共用的入口
#   * 数据库是独立的 deploy-index-db-1（compose 服务 index-db），与博客的 MySQL 无关
# =============================================================================
set -euo pipefail

ROOT="${INDEX_ROOT:-/var/www/luna-blog/index-src}"
COMPOSE=(docker compose -f "$ROOT/deploy/docker-compose.yml" --env-file "$ROOT/deploy/index.env")

cd "$ROOT"

echo "[1/4] 拉取最新代码（root 执行时切回 deploy 用户）"
GIT="git"
if [ "$(id -u)" = "0" ] && id deploy >/dev/null 2>&1; then
  GIT="sudo -n -u deploy git"
fi
# 目录属主是 deploy，避免 git 的 dubious ownership 检查
$GIT config --global --add safe.directory "$ROOT" >/dev/null 2>&1 || true
fetched=0
for attempt in 1 2 3; do
  if $GIT fetch --prune origin && $GIT reset --hard origin/main; then
    fetched=1
    break
  fi
  echo "  git 网络失败，第 $attempt 次重试…"
  sleep 5
done
if [ "$fetched" != "1" ]; then
  echo "FAIL: 拉取代码失败（检查服务器到 GitHub 的网络），已中止，避免构建旧代码"
  exit 1
fi
echo "当前部署提交：$($GIT log --oneline -1)"

echo "[2/4] 构建镜像"
"${COMPOSE[@]}" build

echo "[3/4] 滚动重启（只重建 index-api / index-web，数据库容器不动）"
"${COMPOSE[@]}" up -d index-api index-web

echo "[4/4] 健康检查（index-web 通过内网访问 index-api）"
for i in $(seq 1 40); do
  code=$(docker run --rm --network deploy_index curlimages/curl:8.7.1 \
    -s -o /dev/null -w '%{http_code}' --max-time 5 \
    -X POST -H 'Content-Type: application/json' -d '{}' \
    http://index-api:7345/api/user/current 2>/dev/null || true)
  if [ -n "$code" ] && [ "$code" != "000" ]; then
    echo "OK: index-api 可达（POST /api/user/current -> $code，401/200 都算正常）"
    exit 0
  fi
  sleep 3
done

echo "FAIL: 健康检查未通过，最近日志："
"${COMPOSE[@]}" logs --tail 40 index-api index-web
exit 1
