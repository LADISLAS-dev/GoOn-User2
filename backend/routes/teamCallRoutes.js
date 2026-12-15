const express = require('express');
const mongoose = require('mongoose');
const Employee = require('../models/Employee');
const TeamCallRoom = require('../models/TeamCallRoom');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { logAuditEvent } = require('../services/auditLogService');
const { notificationEngine } = require('../services/notificationEngine');
const { getUserNotificationLanguage } = require('../utils/notificationLocalization');
const {
  getActiveTeamCallRoom,
  getOrCreateTeamCallRoom,
  serializeTeamCallRoom,
} = require('../services/teamCallService');

const router = express.Router();
router.use(authMiddleware);

const SHARE_COPY = {
  fr: {
    title: 'Visio d’équipe',
    message: (senderName, companyName) => `${senderName} vous invite à la visio d’équipe de ${companyName}.`,
    fallbackSender: 'Votre entreprise',
    fallbackCompany: 'l’équipe',
  },
  en: {
    title: 'Team video call',
    message: (senderName, companyName) => `${senderName} invites you to the team video call of ${companyName}.`,
    fallbackSender: 'Your business',
    fallbackCompany: 'the team',
  },
};

async function getTeamCallAccess(req, res, companyId) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId || ''))) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }

  const access = await resolveCompanyAccess({
    firebaseUid: req.user?.uid,
    companyId: String(companyId),
    anyEmployee: true,
  });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  return access;
}

router.post('/', async (req, res) => {
  try {
    const access = await getTeamCallAccess(req, res, req.body?.companyId);
    if (!access) return;

    const { room, created } = await getOrCreateTeamCallRoom(access.company._id, access.user._id);
    const payload = serializeTeamCallRoom(room);
    if (!payload) {
      return res.status(500).json({ error: 'Impossible de créer la salle de visio.' });
    }

    if (created) {
      await logAuditEvent(req, {
        companyId: access.company._id,
        actorId: access.user._id,
        action: 'team_call.room_create',
        entityType: 'team_call_room',
        entityId: payload._id,
        changedFields: ['teamCallRoom'],
      });
    }

    return res.json({ success: true, data: payload });
  } catch (error) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    return res.status(500).json({ error: 'Impossible de créer la salle de visio.' });
  }
});

router.get('/current', async (req, res) => {
  try {
    const access = await getTeamCallAccess(req, res, req.query?.companyId);
    if (!access) return;

    const room = await getActiveTeamCallRoom(access.company._id);
    return res.json({ success: true, data: serializeTeamCallRoom(room) });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger la visio d’équipe.' });
  }
});

router.post('/current/notify', async (req, res) => {
  try {
    const access = await getTeamCallAccess(req, res, req.body?.companyId);
    if (!access) return;

    const room = await getActiveTeamCallRoom(access.company._id);
    const payload = serializeTeamCallRoom(room);
    if (!payload) {
      return res.status(409).json({ error: 'Aucune salle de visio active.' });
    }

    const rawCompanyName = String(access.company.name || '').trim();
    const rawSenderName = String(access.user.name || '').trim();

    const employees = await Employee.find({ companyId: access.company._id, status: 'active' })
      .select('userId')
      .lean();
    const receiverIds = new Set();
    if (access.company.ownerId) receiverIds.add(String(access.company.ownerId));
    employees.forEach((employee) => {
      if (employee.userId) receiverIds.add(String(employee.userId));
    });
    receiverIds.delete(String(access.user._id));

    const receivers = receiverIds.size
      ? await User.find({ _id: { $in: [...receiverIds] } })
      : [];

    let sent = 0;
    for (const receiver of receivers) {
      const copy = SHARE_COPY[getUserNotificationLanguage(receiver)] || SHARE_COPY.en;
      const companyName = rawCompanyName || copy.fallbackCompany;
      const senderName = rawSenderName || copy.fallbackSender;
      const delivered = await notificationEngine.notify({
        receiver,
        notification: {
          companyId: access.company._id,
          senderId: access.user._id,
          senderType: 'user',
          senderName,
          title: copy.title,
          message: copy.message(senderName, companyName),
          type: 'team_call',
          priority: 'high',
          read: false,
          status: 'pending',
          metadata: {
            meetingUrl: payload.meetingUrl,
            roomCode: payload.roomCode,
            roomLabel: companyName,
          },
        },
        data: {
          type: 'team_call',
          companyId: String(access.company._id),
          meetingUrl: payload.meetingUrl,
          roomCode: payload.roomCode,
          roomLabel: companyName,
        },
      });
      if (delivered) sent += 1;
    }

    payload.lastSharedAt = new Date();
    await TeamCallRoom.updateOne(
      { _id: room._id },
      { $set: { lastSharedAt: payload.lastSharedAt, lastSharedBy: access.user._id } }
    );
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'team_call.share',
      entityType: 'team_call_room',
      entityId: payload._id,
      changedFields: ['teamCallRoom'],
    });

    return res.json({ success: true, data: { sent, room: payload } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de partager la visio d’équipe.' });
  }
});

module.exports = router;
