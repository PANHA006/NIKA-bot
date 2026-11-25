# 📋 ផែនការគម្រោង៖ ប្រព័ន្ធទូទាត់ប្រាក់ស្វ័យប្រវត្តិ, អញ្ជើញចូល Telegram Channel និងប្រព័ន្ធផ្សាយពាណិជ្ជកម្ម (Ads)
## Project Plan: Automated Payment, Channel Invite & Ad Broadcast System

---

## ១. គោលបំណងនៃគម្រោង (Project Objective)
បង្កើតប្រព័ន្ធស្វ័យប្រវត្តិកម្ម ១០០% (Fully Automated System) សម្រាប់ Telegram Bot និង Admin Dashboard ក្នុងការ៖
1. **ស្វាគមន៍ & កត់ត្រា User:** ទទួលស្វាគមន៍ និងកត់ត្រាព័ត៌មាន User ចូល PostgreSQL Database តាមរយៈ Prisma ORM។
2. **កញ្ចប់សេវាកម្ម VIP (Pricing Plans):**
   - **Monthly Plan:** **$1.00 / ខែ** (សុពលភាព ៣០ ថ្ងៃ)
   - **Lifetime Plan:** **$5.00 មួយជីវិត** (ប្រើប្រាស់រហូត គ្មានថ្ងៃផុតកំណត់)
3. **ទូទាត់ប្រាក់ស្វ័យប្រវត្តិ (Payment Gateway):** បង្កើត KHQR ដោយស្វ័យប្រវត្តិតាមរយៈ API `https://lorndavid.online/` និងផ្ទៀងផ្ទាត់តាម Webhook / Status Check។
4. **អញ្ជើញចូល Channel (One-Time Invite Link):** បង្កើត Link សុវត្ថិភាពខ្ពស់ (`member_limit: 1`) ផុតកំណត់ក្នុង ២៤ ម៉ោង ផ្ញើជូន User ភ្លាមៗ។
5. **ប្រព័ន្ធការពារពេល Channel "ខូច" (Disaster Recovery):** សមាជិកភាពរក្សាទុកក្នុង Database ធានាថាសមាជិកអាចទាញយក Link ចូល Channel ថ្មីតាមរយៈ `/mychannel` ដោយមិនបាច់បង់ប្រាក់ម្ដងទៀត។
6. **ប្រព័ន្ធផ្សាយពាណិជ្ជកម្ម (Ad & Broadcast System):** ផ្ដល់លទ្ធភាពឱ្យ Admin អាចបាញ់សារផ្សាយពាណិជ្ជកម្ម (Ads/Broadcast) ទៅកាន់ User ទាំងអស់ ឬចាត់ថ្នាក់តាម Target Group (Free vs VIP) តាមរយៈ Admin Dashboard និង Bot Command។
7. **ក្ដារចុចប៊ូតុងខាងក្រោមអេក្រង់ (Persistent Reply Keyboard):** រៀបចំប៊ូតុង Menu ជាប់ខាងក្រោមអេក្រង់ទូរស័ព្ទរហូត (`persistent: true`, `resize_keyboard: true`) ងាយស្រួលចុចដោយមិនបាច់វាយ Command ដោយដៃ។

---

## ២. ស្ថាបត្យកម្មប្រព័ន្ធ និងលំហូរការងារ (System Architecture)

```
[User ចុច /start]
       │
       ▼
[Bot កត់ត្រាព័ត៌មាន User ចូល PostgreSQL (Table: users)]
       │
       ▼
[Bot បង្ហាញជម្រើសកញ្ចប់: "$1/ខែ" ឬ "$5/មួយជីវិត"]
       │
       ▼
[User ជ្រើសរើសកញ្ចប់ ➜ Backend ហៅ API lorndavid.online បង្កើត KHQR]
       │
       ▼
[Bot បង្ហាញរូបភាព KHQR + ប៊ូតុង "🔄 ពិនិត្យការទូទាត់"]
       │
       ▼
[User ស្កេនបង់ប្រាក់តាម App ធនាគារ (ABA, Bakong, etc.)]
       │
       ├─────────────────────────────────────────┐
       ▼ (វិធីទី ១: Webhook)                     ▼ (វិធីទី ២: Check Status)
[Gateway បាញ់ដំណឹងមក Express Backend]    [User ចុចប៊ូតុង "ពិនិត្យការទូទាត់"]
       │                                         │
       └────────────────────┬────────────────────┘
                            │
                            ▼
              [ផ្ទៀងផ្ទាត់ជោគជ័យ (Status: PAID)]
                            │
                            ▼
      [កត់ត្រា Subscription ក្នុង DB: expire_date]
        - Monthly: ថ្ងៃបច្ចុប្បន្ន + 30 ថ្ងៃ
        - Lifetime: expire_date = NULL (អមតៈ)
                            │
                            ▼
     [Bot បង្កើត One-Time Invite Link តាម Telegram API]
                            │
                            ▼
      [ផ្ញើ Link ទៅកាន់ Chat របស់ User ភ្លាមៗដោយស្វ័យប្រវត្តិ]
```

---

## ៣. ប្រព័ន្ធផ្សាយពាណិជ្ជកម្ម (Advertisement & Broadcast System)

ប្រព័ន្ធ Ad នេះជួយឱ្យម្ចាស់ Bot អាចរកចំណូលបន្ថែម ឬផ្សព្វផ្សាយដំណឹងផ្សេងៗទៅកាន់អ្នកប្រើប្រាស់៖

### ក. ប្រភេទនៃការផ្សាយពាណិជ្ជកម្ម (Ad Types)
1. **Broadcast Ads (បាញ់សារពាណិជ្ជកម្មផ្ទាល់):**
   - Admin អាចផ្ញើសារជា អត្ថបទ, រូបភាព, វីដេអូ ឬប៊ូតុង Link (Inline Button) ទៅកាន់ Inbox ផ្ទាល់ខ្លួនរបស់ User។
   - **Targeting Filter:**
     - ផ្ញើទៅ **User ទាំងអស់ (All Users)**
     - ផ្ញើទៅតែ **Free Users** (ដើម្បីផ្សាយពាណិជ្ជកម្មទាក់ទាញឱ្យទិញ VIP Plan)
     - ផ្ញើទៅតែ **VIP Users** (សម្រាប់ Promotion ឬដំណឹងពិសេស)
2. **Footer / Sponsored Ads (ពាណិជ្ជកម្មភ្ជាប់ជាមួយសារ Bot):**
   - ដាក់សារផ្សាយពាណិជ្ជកម្ម ឬ Sponsored Link តូចមួយនៅខាងក្រោមរាល់សារឆ្លើយតបធម្មតារបស់ Bot សម្រាប់ Free Users។

### ខ. ការគ្រប់គ្រងលើ Frontend Admin Dashboard
- បន្ថែម Tab ថ្មី៖ **📢 ផ្សាយពាណិជ្ជកម្ម (Broadcast Ads)** លើ Admin Dashboard
- មានប្រអប់សរសេរសារ, បញ្ចូលរូបភាព (Image Upload), ដាក់ URL ប៊ូតុង
- ប៊ូតុង "Send Broadcast" ជាមួយរបាយការណ៍ Live៖
  - ចំនួនផ្ញើជោគជ័យ (Sent Successfully)
  - ចំនួនដែលបរាជ័យ ឬ User បាន Block Bot (Blocked/Failed)

---

## ៤. ដំណោះស្រាយនៅពេល Channel "ខូច" (Channel Disaster Recovery Plan)

នៅពេល Channel ចាស់ត្រូវបាន Report, Ban ដោយ Telegram ឬជួបបញ្ហាបច្ចេកទេស៖
1. **ទិន្នន័យមានសុវត្ថិភាពក្នុង Database (Centralized Authority):** សមាជិកភាពរបស់ User ទាំងអស់ស្ថិតនៅក្នុង Database របស់យើង មិនបាត់បង់តាម Channel ឡើយ។
2. **ការផ្លាស់ប្ដូរ Channel ថ្មីភ្លាមៗ (Fast Migration):** Admin បង្កើត Channel ថ្មី រួច update `CHANNEL_ID` ថ្មីក្នុងប្រព័ន្ធ (តាមរយៈ Dashboard ឬ Admin Command)។
3. **វិធីសាស្ត្រផ្ដល់ Link ថ្មីជូនសមាជិក (Re-inviting Subscribers):**
   - **Self-Service (`/mychannel`):** User ដែលជាសមាជិកសកម្ម (Active Lifetime ឬ Monthly ដែលមិនទាន់ផុតកំណត់) អាចវាយ `/mychannel` ឬចុចប៊ូតុងក្នុង Bot ដើម្បីទទួល One-Time Link ចូល Channel ថ្មីភ្លាមៗដោយឥតគិតថ្លៃ។
   - **Admin Broadcast (`/migrate_channel`):** Admin អាចបញ្ជាឱ្យ Bot បង្កើត Link ថ្មី និងបាញ់សារជូនដំណឹងទៅកាន់សមាជិក VIP ទាំងអស់ដោយស្វ័យប្រវត្តិ។

---

## ៥. ដ្យាក្រាម ERD (Entity-Relationship Diagram)

```mermaid
erDiagram
    USERS ||--o{ SUBSCRIPTIONS : "has"
    USERS ||--o{ PAYMENTS : "makes"
    USERS ||--o{ BROADCAST_LOGS : "receives"
    
    USERS {
        int id PK "Primary Key"
        string telegram_id UK "Unique Telegram User ID"
        string name "User Display Name"
        string username "Telegram @username"
        datetime created_at
        datetime updated_at
        datetime last_active
    }

    SUBSCRIPTIONS {
        int id PK "Primary Key"
        int user_id FK "Foreign Key -> USERS.id"
        string plan_type "MONTHLY | LIFETIME"
        string status "ACTIVE | EXPIRED | CANCELLED"
        datetime start_date "Start Timestamp"
        datetime expire_date "NULL for LIFETIME, +30d for MONTHLY"
        datetime created_at
        datetime updated_at
    }

    PAYMENTS {
        int id PK "Primary Key"
        string order_id UK "Unique Invoice Number"
        int user_id FK "Foreign Key -> USERS.id"
        float amount "1.00 or 5.00"
        string currency "USD"
        string plan_type "MONTHLY | LIFETIME"
        string status "PENDING | SUCCESS | FAILED"
        string transaction_ref "Gateway Transaction Reference"
        string invite_link "Generated One-Time Invite Link"
        datetime paid_at "Payment Timestamp"
        datetime created_at
        datetime updated_at
    }

    BROADCAST_LOGS {
        int id PK "Primary Key"
        string title "Ad Title / Campaign Name"
        string message "Ad Content"
        string target_group "ALL | FREE | VIP"
        int sent_count "Successfully Sent Count"
        int failed_count "Failed / Blocked Count"
        datetime created_at "Broadcast Time"
    }

    VIDEO_THUMBNAIL {
        int id PK
        string video_title
        string video_thumbnail
        string description
        datetime create_at
        datetime update_at
    }
```

---

## ៦. រចនាសម្ព័ន្ធ Prisma Schema ជាក់ស្ដែង (`prisma/schema.prisma`)

```prisma
model User {
  id            Int            @id @default(autoincrement())
  telegramId    String         @unique @map("telegram_id")
  name          String         @map("name")
  username      String?        @map("username")
  createdAt     DateTime       @default(now()) @map("created_at")
  updatedAt     DateTime       @updatedAt @map("updated_at")
  lastActive    DateTime       @default(now()) @map("last_active")

  payments      Payment[]
  subscriptions Subscription[]

  @@map("users")
}

model Subscription {
  id         Int       @id @default(autoincrement())
  userId     Int       @map("user_id")
  planType   String    @map("plan_type") // "MONTHLY" ឬ "LIFETIME"
  status     String    @default("ACTIVE") @map("status") // "ACTIVE", "EXPIRED", "CANCELLED"
  startDate  DateTime  @default(now()) @map("start_date")
  expireDate DateTime? @map("expire_date") // null ប្រសិនបើជា LIFETIME
  createdAt  DateTime  @default(now()) @map("created_at")
  updatedAt  DateTime  @updatedAt @map("updated_at")

  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("subscriptions")
}

model Payment {
  id             Int       @id @default(autoincrement())
  orderId        String    @unique @map("order_id")
  userId         Int       @map("user_id")
  amount         Float     @map("amount") // 1.00 ឬ 5.00
  currency       String    @default("USD") @map("currency")
  planType       String    @map("plan_type") // "MONTHLY" ឬ "LIFETIME"
  status         String    @default("PENDING") @map("status") // "PENDING", "SUCCESS", "FAILED"
  transactionRef String?   @map("transaction_ref")
  channelId      String?   @map("channel_id")
  inviteLink     String?   @map("invite_link")
  paidAt         DateTime? @map("paid_at")
  createdAt      DateTime  @default(now()) @map("created_at")
  updatedAt      DateTime  @updatedAt @map("updated_at")

  user           User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("payments")
}

model BroadcastLog {
  id          Int      @id @default(autoincrement())
  title       String   @map("title")
  message     String   @map("message")
  targetGroup String   @default("ALL") @map("target_group") // "ALL", "FREE", "VIP"
  sentCount   Int      @default(0) @map("sent_count")
  failedCount Int      @default(0) @map("failed_count")
  createdAt   DateTime @default(now()) @map("created_at")

  @@map("broadcast_logs")
}
```

---

## ៧. ផែនការអនុវត្តជាក់ស្ដែង (Next Action Steps)

- [ ] **ជំហានទី ១ (Database):** Update `prisma/schema.prisma` បញ្ចូល Model `Subscription`, `Payment`, និង `BroadcastLog` រួចរត់ migrate ចូល PostgreSQL។
- [ ] **ជំហានទី ២ (Gateway Service):** បង្កើត Service ភ្ជាប់ទៅកាន់ API `https://lorndavid.online/` (បង្កើត KHQR តាមកញ្ចប់ $1 និង $5)។
- [ ] **ជំហានទី ៣ (Webhook & Auto-Activate):** បង្កើត Route Webhook ទទួលដំណឹង ➜ Update Payment Status ➜ បង្កើត Subscription Record។
- [ ] **ជំហានទី ៤ (Invite Link & Bot Flow):**
  - កែសម្រួល `/start` បង្ហាញប៊ូតុងជ្រើសរើស Plan ($1/mo ឬ $5/Lifetime)
  - បង្កើត One-Time Link និងផ្ញើជូន User
- [ ] **ជំហានទី ៥ (Disaster Recovery Feature):** បង្កើត Command `/mychannel` សម្រាប់ឱ្យ User ចុចទាញយក Link ចូល Channel ថ្មីដោយស្វ័យប្រវត្តិប្រសិនបើ Channel ចាស់មានបញ្ហា។
- [ ] **ជំហានទី ៦ (Ad & Broadcast System):** 
  - បង្កើត API និង Form លើ Admin Dashboard សម្រាប់ Admin បាញ់សារផ្សាយពាណិជ្ជកម្ម (Broadcast Ads)
  - បែងចែក Target Group (ផ្ញើទៅ All, Free Users, ឬ VIP Users)
- [ ] **ជំហានទី ៧ (Subscription Expiration Scheduler):** បង្កើត Cron Job ពិនិត្យ User ផុតកំណត់ ៣០ ថ្ងៃ ដើម្បីដកសិទ្ធិ ឬផ្ញើសាររំលឹកបន្តកញ្ចប់។
