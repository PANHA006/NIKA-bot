import { Router } from 'express';
import {
  getGatewaySettingsSync,
  getPaymentMaintenanceSettingsSync,
  getSupportSettingsSync,
  loadSupportSettingsFromDb,
  updateGatewaySettings,
  updatePaymentMaintenanceSettings,
  updateSupportSettings,
} from '../../services/supportSettingsService.js';
import { sendServerError } from '../../utils/httpError.js';

const router = Router();

const buildAdminSettingsPayload = (req) => {
  const support = getSupportSettingsSync();
  const gateway = getGatewaySettingsSync();
  const maintenance = getPaymentMaintenanceSettingsSync();
  return {
    adminUsername: req.admin?.username || process.env.ADMIN_USERNAME || 'admin',
    supportUsername: support.username,
    supportUrl: support.url,
    serviceHours: support.serviceHours,
    gatewayAccountId: gateway.accountId,
    gatewayMerchantName: gateway.merchantName,
    gatewayStoreLabel: gateway.storeLabel,
    paymentMaintenanceEnabled: maintenance.enabled,
  };
};

// GET /api/settings/admin - Get Admin account info + Telegram support & Bakong gateway settings
router.get('/admin', async (req, res) => {
  try {
    await loadSupportSettingsFromDb();
    return res.json({
      success: true,
      data: buildAdminSettingsPayload(req),
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// PUT /api/settings/admin - Update Telegram support & Bakong gateway settings
router.put('/admin', async (req, res) => {
  try {
    const {
      supportUsername,
      serviceHours,
      gatewayAccountId,
      gatewayMerchantName,
      gatewayStoreLabel,
      paymentMaintenanceEnabled,
    } = req.body || {};

    if (supportUsername !== undefined || serviceHours !== undefined) {
      const currentSupport = getSupportSettingsSync();
      await updateSupportSettings({
        supportUsername: supportUsername !== undefined ? supportUsername : currentSupport.username,
        serviceHours: serviceHours !== undefined ? serviceHours : currentSupport.serviceHours,
      });
    }
    if (
      gatewayAccountId !== undefined ||
      gatewayMerchantName !== undefined ||
      gatewayStoreLabel !== undefined
    ) {
      const currentGateway = getGatewaySettingsSync();
      await updateGatewaySettings({
        gatewayAccountId: gatewayAccountId !== undefined ? gatewayAccountId : currentGateway.accountId,
        gatewayMerchantName:
          gatewayMerchantName !== undefined ? gatewayMerchantName : currentGateway.merchantName,
        gatewayStoreLabel: gatewayStoreLabel !== undefined ? gatewayStoreLabel : currentGateway.storeLabel,
      });
    }
    if (paymentMaintenanceEnabled !== undefined) {
      await updatePaymentMaintenanceSettings({
        paymentMaintenanceEnabled: Boolean(paymentMaintenanceEnabled),
      });
    }

    return res.json({
      success: true,
      data: buildAdminSettingsPayload(req),
      message: 'បានរក្សាទុកការកំណត់ Admin, Bot Support និងគណនី Bakong ជោគជ័យ!',
    });
  } catch (error) {
    if (error?.status === 400) {
      return res.status(400).json({ success: false, error: error.message });
    }
    return sendServerError(req, res, error);
  }
});

export default router;
