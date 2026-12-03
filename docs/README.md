# Docs — Telegram Bot NIKA

ថតនេះផ្ទុកច្បាប់ចម្លងឯកសារផែនការ និងលទ្ធផលត្រួតពិនិត្យ (read-only reference)។

| ឯកសារ | ខ្លឹមសារ |
| --- | --- |
| [`FIX_PLAN.md`](./FIX_PLAN.md) | ផែនការកែ production hardening — ស្ថានភាព, commit log, លទ្ធផលផ្ទៀងផ្ទាត់, ចំណុចនៅសល់ |

## ការប្រើប្រាស់

- **ឯកសារធ្វើការ** គឺ `../FIX_PLAN.md` នៅ root — កែនៅទីនោះ។
- ពេលកែរួច copy មកទីនេះវិញ ដើម្បីកុំឱ្យឃ្លាតគ្នា៖

  ```bash
  cp FIX_PLAN.md docs/FIX_PLAN.md
  ```

## ឯកសារផ្សេងទៀតនៅ root

| ឯកសារ | ខ្លឹមសារ |
| --- | --- |
| `PROJECT_ANALYSIS.md` | លទ្ធផលស្កេនដើម (ជាមូលដ្ឋាននៃផែនការកែ) |
| `PROJECT_PLAN.md` | ផែនការអភិវឌ្ឍន៍មុន hardening |
| `SPEC.md` / `FIX_SPEC.md` | លក្ខណៈបច្ចេកទេស |
| `DEPLOY_WEBHOOK_SECRET.md` | របៀបកំណត់ `PAYMENT_WEBHOOK_HMAC_SECRET` |

## ស្ថានភាពសង្ខេប (៣ ធ្នូ ២០២៦)

- Branch៖ `fix/production-hardening`
- P0 ✅ · P1 ✅ · P2 🟡 ៦.៥/៨
- Backend tests៖ ១៩៥/១៩៥ · Frontend tests៖ ១៣/១៣ · Lint៖ ស្អាត
- Stack៖ `backend`, `frontend`, `postgres` healthy; `backup` ដំណើរការ
