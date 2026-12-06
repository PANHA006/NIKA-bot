import {
  sendInviteLinkToUser,
  sendPaymentReceiptToServiceChannel,
  sendPaymentReceiptToUser,
} from '../../services/channelService.js';

/**
 * Telegram Notifier Gateway Adapter សម្រាប់បញ្ជូន Invite Link & Receipts
 */
export const telegramPaymentNotifier = {
  sendInviteLink: (telegramId, planType, orderId) =>
    sendInviteLinkToUser(telegramId, planType, orderId, { sendDm: false }),
  sendServiceReceipt: ({ user, payment, orderId }) =>
    sendPaymentReceiptToServiceChannel({ user, payment, orderId }),
  sendUserReceipt: ({ user, payment, subscription, orderId, inviteLink }) =>
    sendPaymentReceiptToUser({ user, payment, subscription, orderId, inviteLink }),
};
