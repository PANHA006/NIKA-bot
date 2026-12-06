/**
 * Pure payment & subscription domain policies (no DB or Telegram dependencies).
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * គណនាកាលបរិច្ឆេទផុតកំណត់ថ្មីសម្រាប់ Subscription ពេលបង់ប្រាក់ជោគជ័យ
 */
export const calculateSubscriptionOutcome = ({
  planType,
  existingSubscription = null,
  now = new Date(),
}) => {
  if (existingSubscription) {
    if (existingSubscription.planType === 'LIFETIME' || planType === 'LIFETIME') {
      return {
        action: 'UPDATE',
        planType: 'LIFETIME',
        expireDate: null,
      };
    }

    const baseDate =
      existingSubscription.expireDate && new Date(existingSubscription.expireDate) > now
        ? new Date(existingSubscription.expireDate)
        : now;

    return {
      action: 'UPDATE',
      planType: existingSubscription.planType === 'TRIAL' ? planType : existingSubscription.planType || planType,
      expireDate: new Date(baseDate.getTime() + 30 * DAY_MS),
    };
  }

  return {
    action: 'CREATE',
    planType,
    expireDate: planType === 'MONTHLY' ? new Date(now.getTime() + 30 * DAY_MS) : null,
  };
};

/**
 * ផ្ទៀងផ្ទាត់ចំនួនទឹកប្រាក់ដែល Gateway រាយការណ៍ជាមួយតម្លៃក្នុង DB
 */
export const isPaymentAmountValid = (expectedAmount, reportedAmount, tolerance = 0.009) => {
  if (reportedAmount === undefined || reportedAmount === null) return true;
  const expected = Number(expectedAmount);
  const received = Number(reportedAmount);
  return Number.isFinite(expected) && Number.isFinite(received) && Math.abs(received - expected) <= tolerance;
};
