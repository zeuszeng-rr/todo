# Build หน้าแอป React
FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build

# Server
FROM node:22-alpine
WORKDIR /app/server
ENV NODE_ENV=production TZ=Asia/Bangkok DB_FILE=/data/tracker.db
RUN apk add --no-cache tzdata
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/*.js ./
COPY --from=web /app/dist /app/dist
VOLUME /data
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "index.js"]
