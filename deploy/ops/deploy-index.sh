#!/usr/bin/env bash
# =============================================================================
# deploy-index.sh — 在服务器上更新 FurinaIndex
#
# 两种模式：
#   1) 用 CI 构建好的镜像（推荐，push 后由 GitHub Actions 调用）
#        sudo bash deploy/ops/deploy-index.sh <tag>
#      从 ghcr.io 拉取 <tag> 的 api/web 镜像，写 deploy/images.env，滚动重启，
#      健康检查失败自动回滚到上一组镜像。
#
#   2) 在服务器上就地构建（应急，不需要 CI）
#        sudo bash deploy/ops/deploy-index.sh
#      git 拉取最新代码 → docker compose build → 重启 → 健康检查。
#
# 前置：/var/www/luna-blog/index-src/deploy/index.env（密钥与数据库配置）
# 注意：不碰 80/443（对外由博客的 edge 容器按域名转发 cli → index-web）
# =============================================================================
set -euo pipefail

ROOT="${INDEX_ROOT:-/var/www/luna-blog/index-src}"
COMPOSE_FILE="$ROOT/deploy/docker-compose.yml"
INDEX_ENV="$ROOT/deploy/index.env"
IMAGES_ENV="$ROOT/deploy/images.env"
NETWORK="${INDEX_NETWORK:-deploy_index}"
OWNER="${REGISTRY_OWNER:-furinaluna}"
TAG="${1:-}"

cd "$ROOT"

compose() {
  # images.env 只在镜像模式下存在；就地构建模式没有它，不能让 compose 报 "couldn't find env file"
  local args=(-f "$COMPOSE_FILE" --env-file "$INDEX_ENV")
  if [ -f "$IMAGES_ENV" ]; then
    args+=(--env-file "$IMAGES_ENV")
  fi
  docker compose "${args[@]}" "$@"
}

# 探活：从现有网络里的临时容器 POST /api/user/current（200/401 都算服务活着）
probe() {
  local code
  code=$(docker run --rm --network "$NETWORK" curlimages/curl:8.7.1 \
    -s -o /dev/null -w '%{http_code}' --max-time 5 \
    -X POST -H 'Content-Type: application/json' -d '{}' \
    http://index-api:7345/api/user/current 2>/dev/null || true)
  echo "${code:-000}"
}

wait_healthy() {
  for _ in $(seq 1 40); do
    local code
    code=$(probe)
    if [ -n "$code" ] && [ "$code" != "000" ]; then
      echo "OK: index-api 可达（POST /api/user/current -> $code，401/200 都算正常）"
      return 0
    fi
    sleep 3
  done
  return 1
}

rolling_apply() {
  compose up -d --no-build index-api index-web
  if wait_healthy; then
    return 0
  fi
  return 1
}

# ---------------------------------------------------------------- 模式 1：镜像
if [ -n "$TAG" ]; then
  if [[ ! "$TAG" =~ ^[0-9A-Za-z._-]+$ ]]; then
    echo "invalid tag: $TAG" >&2
    exit 2
  fi

  API_IMG="ghcr.io/${OWNER}/zcwindex-api:${TAG}"
  WEB_IMG="ghcr.io/${OWNER}/zcwindex-web:${TAG}"

  echo "[1/4] 拉取镜像 ${TAG}"
  ok=0
  for attempt in 1 2 3 4 5 6; do
    if docker image inspect "$API_IMG" >/dev/null 2>&1 && docker image inspect "$WEB_IMG" >/dev/null 2>&1; then
      ok=1; break
    fi
    # 只拉缺的那个；GHCR 新包传播延迟时退避重试
    docker image inspect "$API_IMG" >/dev/null 2>&1 || docker pull "$API_IMG" || true
    docker image inspect "$WEB_IMG" >/dev/null 2>&1 || docker pull "$WEB_IMG" || true
    if docker image inspect "$API_IMG" >/dev/null 2>&1 && docker image inspect "$WEB_IMG" >/dev/null 2>&1; then
      ok=1; break
    fi
    echo "  拉取失败，第 $attempt 次，$((attempt * 10))s 后重试"
    sleep $((attempt * 10))
  done
  if [ "$ok" != "1" ]; then
    echo "FAIL: 镜像拉取失败。常见原因："
    echo "  1) 服务器未登录 GHCR（需要 read:packages 的 token）："
    echo "     echo <PAT> | sudo docker login ghcr.io -u FurinaLuna --password-stdin"
    echo "  2) 新推送的包还在传播（等 1-2 分钟重跑）"
    echo "  3) 包是私有的且当前账号无权限（GitHub → Packages → 包设置里加权限或设为 public）"
    exit 1
  fi

  PREV=""
  if [ -f "$IMAGES_ENV" ]; then PREV=$(cat "$IMAGES_ENV"); fi

  echo "[2/4] 写入 deploy/images.env"
  cat > "$IMAGES_ENV" <<EOF
INDEX_API_IMAGE=$API_IMG
INDEX_WEB_IMAGE=$WEB_IMG
EOF

  echo "[3/4] 滚动重启 index-api / index-web（数据库容器不动）"
  if rolling_apply; then
    echo "[4/4] 部署完成：$TAG"
    exit 0
  fi

  echo "FAIL: 健康检查未通过，回滚到上一组镜像"
  if [ -n "$PREV" ]; then
    printf '%s\n' "$PREV" > "$IMAGES_ENV"
    rolling_apply || true
  fi
  compose logs --tail 40 index-api index-web || true
  exit 1
fi

# ---------------------------------------------------------------- 模式 2：就地构建
echo "[1/4] 拉取最新代码（root 执行时切回 deploy 用户）"
GIT="git"
if [ "$(id -u)" = "0" ] && id deploy >/dev/null 2>&1; then
  GIT="sudo -n -u deploy git"
fi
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

echo "[2/4] 构建镜像（就地构建，覆盖 images.env）"
rm -f "$IMAGES_ENV"
compose build

echo "[3/4] 滚动重启（只重建 index-api / index-web，数据库容器不动）"
compose up -d index-api index-web

echo "[4/4] 健康检查（经内网访问 index-api）"
if wait_healthy; then
  exit 0
fi

echo "FAIL: 健康检查未通过，最近日志："
compose logs --tail 40 index-api index-web
exit 1
