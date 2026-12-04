FROM node:22-alpine

# ដំឡើង OpenSSL និង postgresql16-client (pg_dump សម្រាប់ On-Demand Backup)
RUN apk add --no-cache openssl postgresql16-client

WORKDIR /app

# ចម្លង package.json និង schema មុនគេ ដើម្បីទាញយកប្រយោជន៍ពី Docker Layer Caching
COPY package*.json ./
COPY prisma ./prisma/

# ដំឡើង dependencies និង generate Prisma Client
RUN npm install
RUN npx prisma generate

# ចម្លង Source Code ទាំងអស់
COPY . .

# កំណត់បរិស្ថាន Production
ENV NODE_ENV=production

# ដំណើរការ Prisma migrations (មិនប្រើ db push) រួច Launch Bot
# ⚠️ បើ Database មានស្រាប់ (បង្កើតដោយ db push ពីមុន) ត្រូវ Baseline ម្ដង៖
#    docker compose exec backend npx prisma migrate resolve --applied 20261201100000_init
CMD ["sh", "-c", "npx prisma migrate deploy && node src/index.js"]
