FROM node:20-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ENV NODE_ENV=production
ENV FFMPEG_PATH=/usr/bin/ffmpeg

COPY package*.json ./
RUN npm install --omit=dev

COPY . .
RUN test -f assets/aurora-matrix-ssr.mp4 || node scripts/generate-loops.mjs

EXPOSE 3100

CMD ["node", "src/server.mjs"]
