#!/usr/bin/env bash
# 在服务器上执行：拉最新代码 → 重建镜像 → 滚动重启 → 健康检查
set -euo pipefail

ROOT="${INDEX_ROOT:-/var/www/luna-blog/index-src}"
cd "$ROOT"

echo "[1/4] 拉取最新代码（仓库属主是 deploy，root 执行时切回该用户）"
GIT="git"
if [ "$(id -u)" = "0" ] && id deploy >/dev/null 2>&1; then
  GIT="sudo -n -u deploy git"
fi
$GIT fetch --prune origin
$GIT reset --hard origin/main

echo "[2/4] 构建镜像"
docker compose -f deploy/docker-compose.yml --env-file deploy/index.env build

echo "[3/4] 启动容器"
docker compose -f deploy/docker-compose.yml --env-file deploy/index.env up -d

echo "[4/4] 健康检查（经 web 容器访问 API）"
for i in $(seq 1 30); do
  code=$(docker compose -f deploy/docker-compose.yml --env-file deploy/index.env exec -T index-web \
    wget -q -O /dev/null -S "http://127.0.0.1/api/user/current" 2>&1 | grep -o 'HTTP/[0-9.]* [0-9]*' | tail -1 | awk '{print $2}' || true)
  if [ "$code" = "200" ]; then
    echo "OK: index-web + index-api 正常（/api/user/current -> 200）"
    exit 0
  fi
  sleep 3
done
echo "FAIL: 30 次健康检查未通过，查看日志："
docker compose -f deploy/docker-compose.yml --env-file deploy/index.env logs --tail 40
exit 1
