-- DB នេះត្រូវបាន baseline ជាមួយ init migration (មិនបានរត់ពិត) ដូច្នេះ "amount" នៅជា
-- double precision ខណៈ schema ចង់បាន DECIMAL(10,2)។ បម្លែងដើម្បីកុំឱ្យលុយខុសពេលបូកសរុប។
ALTER TABLE "payments"
  ALTER COLUMN "amount" SET DATA TYPE DECIMAL(10,2) USING "amount"::numeric(10,2);
