FROM node:22-alpine

# ដំឡើង OpenSSL, postgresql-client (pg_dump សម្រាប់ On-Demand Backup) និង font-dejavu សម្រាប់ KHQR Card
RUN apk add --no-cache openssl postgresql-client font-dejavu

WORKDIR /app

# ចម្លង package.json និង schema មុនគេ ដើម្បីទាញយកប្រយោជន៍ពី Docker Layer Caching
COPY package*.json ./
COPY prisma ./prisma/

# ដំឡើង dependencies តាម lockfile និង generate Prisma Client
RUN npm ci
RUN npx prisma generate

# ចម្លង Source Code ទាំងអស់
COPY . .

# កំណត់បរិស្ថាន Production
ENV NODE_ENV=production

EXPOSE 5000

# ដំណើរការ Prisma migrations រួចប្រើ exec ដើម្បីបញ្ជូន SIGTERM ទៅ Node.js ត្រឹមត្រូវ
CMD ["sh", "-c", "npx prisma migrate deploy && exec node src/index.js"]
