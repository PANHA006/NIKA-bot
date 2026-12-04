/**
 * Application Use Case: Fulfill an activated payment
 * បញ្ជូន Invite Link និង Receipts (Service Channel + User DM) ដោយមិនពឹងផ្ទាល់លើ Prisma ឬ Telegraf។
 */
export const createFulfillActivatedPaymentUseCase = ({
  userRepo,
  stateStore,
  notifier,
}) => {
  return async ({ userId, payment, subscription, orderId }) => {
    const user = await userRepo.findById(userId);
    if (!user || !user.telegramId) {
      return { fulfilled: false, reason: 'user_not_found' };
    }

    await Promise.resolve(stateStore.clearPendingOrder(user.id, 'VIP_ACTIVE')).catch(() => {});

    const inviteResult = await notifier.sendInviteLink(
      user.telegramId,
      payment.planType,
      orderId
    );

    await Promise.allSettled([
      notifier.sendServiceReceipt({ user, payment, orderId }),
      notifier.sendUserReceipt({
        user,
        payment,
        subscription,
        orderId,
        inviteLink: inviteResult?.inviteLink,
      }),
    ]);

    return {
      fulfilled: true,
      inviteLink: inviteResult?.inviteLink || null,
    };
  };
};
