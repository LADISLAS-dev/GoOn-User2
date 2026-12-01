const express = require('express');
const router = express.Router();
const { getCompanyNotificationAnalytics } = require('../controllers/notificationAnalyticsController');
const authMiddleware = require('../middleware/authMiddleware');

const {
  sendNotification,
  getNotifications,
  markAsRead,
  markAllAsRead,
  recordNotificationInteraction,
  getNotificationById,
  deleteNotification,
} = require('../controllers/notificationController');

// GET ONE APPOINTMENT / NOTIFICATION
router.get('/details/:id', authMiddleware, getNotificationById);

// SEND
router.post('/', authMiddleware, sendNotification);

// AGGREGATED BUSINESS ANALYTICS
router.get('/analytics/companies/:companyId', authMiddleware, getCompanyNotificationAnalytics);

// GET USER NOTIFICATIONS
router.get('/:userId', authMiddleware, getNotifications);

// MARK AS READ
router.patch('/read-all', authMiddleware, markAllAsRead);
router.post('/:id/interactions', authMiddleware, recordNotificationInteraction);
router.patch('/:id/read', authMiddleware, markAsRead);

// DELETE
router.delete('/:id', authMiddleware, deleteNotification);

module.exports = router;