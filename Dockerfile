# syntax=docker/dockerfile:1

# ---------- Stage 1: ติดตั้ง dependencies ----------
FROM node:20-alpine AS deps
WORKDIR /app

# copy เฉพาะไฟล์ dependency ก่อน เพื่อใช้ layer cache
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev

# ---------- Stage 2: image สำหรับรันจริง ----------
FROM node:20-alpine
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# เอา node_modules จาก stage แรก (ไม่พาเครื่องมือ build ติดมาด้วย)
COPY --from=deps /app/node_modules ./node_modules
COPY app/ .

# รันด้วย user ธรรมดา ไม่ใช่ root
USER node

EXPOSE 3000
CMD ["node", "server.js"]
