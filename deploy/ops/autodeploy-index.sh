#!/usr/bin/env bash
# =============================================================================
# autodeploy-index.sh — 服务器侧自动发布（由 systemd timer 每 2 分钟拉起）
#
# 用途：不需要在 GitHub 里配置任何密钥。推送 origin/main 后，最多 2 分钟
#       服务器自动拉代码 → 构建镜像 → 滚动重启 → 健康检查。
#
# 由 luna-index-autodeploy.timer 调用；也可手动执行：
#   sudo bash /var/www/luna-blog/index-src/deploy/ops/autodeploy-index.sh
#
# 行为：
#   * 只比较 index-src 的 HEAD 与 origin/main；一致就直接退出（零开销）
#   * 有变化才调用 deploy-index.sh（拉取 → 构建 → 重启 api/web → 健康检查）
#   * flock 防止与手动部署并发；构建失败不会动线上容器（deploy-index.sh 里处理）
# =============================================================================
set -euo pipefail

ROOT="${INDEX_ROOT:-/var/www/luna-blog/index-src}"
LOCK_FILE="${AUTODEPLOY_LOCK:-/var/lock/luna-index-autodeploy.lock}"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "another deploy is running, skip"
  exit 0
fi

cd "$ROOT"

GIT="git"
if [ "$(id -u)" = "0" ] && id deploy >/dev/null 2>&1; then
  GIT="sudo -n -u deploy git"
fi
$GIT config --global --add safe.directory "$ROOT" >/dev/null 2>&1 || true

if ! $GIT fetch --prune origin >/dev/null 2>&1; then
  echo "git fetch failed (network?), skip this round"
  exit 0
fi

LOCAL_HEAD=$($GIT rev-parse HEAD)
REMOTE_HEAD=$($GIT rev-parse origin/main)

if [ "$LOCAL_HEAD" = "$REMOTE_HEAD" ]; then
  exit 0
fi

echo "detected new commit: ${LOCAL_HEAD:0:7} -> ${REMOTE_HEAD:0:7}"
echo "commit: $($GIT log -1 --format='%h %s' origin/main)"
bash "$ROOT/deploy/ops/deploy-index.sh"
