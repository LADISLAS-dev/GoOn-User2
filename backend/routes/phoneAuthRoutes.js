'use strict';

const express = require('express');
const {
  startPhoneVerification,
  verifyPhoneCode,
} = require('../services/phoneAuthService');

const router = express.Router();

function sendPhoneAuthError(res, error) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({
    success: false,
    error: error?.code || 'PHONE_AUTH_FAILED',
    message: error?.message || 'Phone authentication failed',
  });
}

router.post('/start', async (req, res) => {
  try {
    const data = await startPhoneVerification(req.body?.phoneNumber);
    return res.json({ success: true, ...data });
  } catch (error) {
    return sendPhoneAuthError(res, error);
  }
});

router.post('/verify', async (req, res) => {
  try {
    const data = await verifyPhoneCode(req.body?.phoneNumber, req.body?.code);
    return res.json({ success: true, ...data });
  } catch (error) {
    return sendPhoneAuthError(res, error);
  }
});

module.exports = router;
