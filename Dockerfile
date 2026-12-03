# syntax=docker/dockerfile:1
# FurinaIndex 镜像：前端静态资源 + Express API 两部分，用 --target 选择。

# ---------- 构建前端 ----------
FROM node:20-bullseye AS web-build
WORKDIR /app
COPY package.json yarn.lock ./
RUN (command -v yarn >/dev/null 2>&1 || npm install -g yarn@1.22.22 --silent) \
 && yarn install --frozen-lockfile --network-timeout 600000
COPY . .
RUN yarn build

# ---------- 前端静态站点（容器内 nginx，/api 反代给 API） ----------
FROM nginx:1.27-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/dist /usr/share/nginx/html
EXPOSE 80

# ---------- 后端 API ----------
FROM node:20-bullseye AS api
WORKDIR /app/server
COPY server/package.json server/yarn.lock ./
RUN (command -v yarn >/dev/null 2>&1 || npm install -g yarn@1.22.22 --silent) \
 && yarn install --frozen-lockfile --production --network-timeout 600000
COPY server/src ./src
COPY server/db ./db
ENV NODE_ENV=production
EXPOSE 7345
CMD ["node", "src/index.js"]
