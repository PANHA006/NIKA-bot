# Bakong Verify Relay

សេវាកម្ម Relay តូចមួយសម្រាប់បញ្ជូន Request `POST /v1/check_transaction_by_md5` ទៅកាន់ `https://api-bakong.nbc.gov.kh`។

---

## ជម្រើសទី ១៖ Deploy លើ Vercel (សម្រាប់សាកល្បង)
```bash
cd scripts/bakong-relay
npx vercel --prod
```
*(សម្គាល់៖ Vercel `sin1` នៅ Singapore ប្រសិនបើ CloudFront របស់ Bakong បិទ IP ក្រៅកម្ពុជា វាអាចត្រឡប់ `403` ដដែល។)*

---

## ជម្រើសទី ២៖ Run លើម៉ាស៊ីន/VPS នៅកម្ពុជា (ណែនាំ — IP កម្ពុជា 100%)
1. ចាប់ផ្ដើម Relay Server៖
   ```bash
   cd scripts/bakong-relay
   node server.mjs
   ```
   *(ដំណើរការលើ Port `8787`)*

2. បើ Run លើកុំព្យូទ័រផ្ទាល់ខ្លួននៅផ្ទះ ភ្ជាប់តាម Cloudflare Tunnel ឥតគិតថ្លៃ៖
   ```bash
   cloudflared tunnel --url http://localhost:8787
   ```
   វានឹងផ្ដល់ URL `https://xxxx.trycloudflare.com`។

---

## ការភ្ជាប់ទៅ AWS Backend
នៅក្នុង `.env` លើ AWS Server កែបន្ទាត់ `BAKONG_API_URL` ទៅ URL របស់ Relay៖
```env
BAKONG_API_URL=https://your-relay-url
```
រួច Restart Backend៖
```bash
docker compose up -d backend
```
