const express = require('express');
const mongoose = require('mongoose');
const BusinessPublicEvent = require('../models/BusinessPublicEvent');
const BusinessPublicEventView = require('../models/BusinessPublicEventView');
const BusinessPublicEventAttendance = require('../models/BusinessPublicEventAttendance');
const Company = require('../models/company');
const Employee = require('../models/Employee');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { createBusinessPublicEventService } = require('../services/businessPublicEventService');
const { isEventEngineEnabled } = require('../utils/envFlags');
const { businessEventEngine } = require('../services/businessEventEngine');

const router = express.Router();
const businessPublicEventService = createBusinessPublicEventService();

function isPublicCompany(company) {
  return Boolean(company && (company.setupStatus === 'ready' || company.profileValidatedAt));
}

function sendError(res, error) {
  const status = Number.isInteger(error?.status) ? error.status : 400;
  return res.status(status).json({ error: error.message || 'Impossible de traiter cet événement.' });
}

router.get('/public/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    const company = await Company.findById(req.params.companyId).select('setupStatus profileValidatedAt isVerified isDraft carouselImages services');
    if (!isPublicCompany(company)) return res.status(404).json({ error: 'Entreprise introuvable.' });
    const now = new Date();
    const data = await BusinessPublicEvent.find({
      companyId: company._id,
      status: 'published',
      startsAt: { $gte: new Date(now.getTime() - (60 * 60 * 1000)) },
      $or: [{ endsAt: null }, { endsAt: { $gte: now } }],
    }).sort({ startsAt: 1, _id: 1 }).limit(50).lean();
    const eventIds = data.map((event) => event._id);
    const attendeeGroups = eventIds.length ? await BusinessPublicEventAttendance.aggregate([
      { $match: { eventId: { $in: eventIds }, status: 'attending' } },
      { $group: { _id: '$eventId', attendeeCount: { $sum: 1 }, userIds: { $push: '$userId' } } },
      { $project: { attendeeCount: 1, userIds: { $slice: ['$userIds', 3] } } },
    ]) : [];
    const userIds = [...new Set(attendeeGroups.flatMap((group) => group.userIds.map(String)))];
    const attendeeUsers = userIds.length ? await User.find({ _id: { $in: userIds } }).select('_id avatar').lean() : [];
    const avatarByUserId = new Map(attendeeUsers.map((user) => [String(user._id), String(user.avatar || '')]));
    const attendanceByEventId = new Map(attendeeGroups.map((group) => [String(group._id), {
      attendeeCount: Number(group.attendeeCount) || 0,
      attendeeAvatars: group.userIds.map((id) => avatarByUserId.get(String(id)) || '').filter(Boolean),
    }]));
    const eventsWithAttendance = data.map((event) => ({
      ...event,
      attendeeCount: attendanceByEventId.get(String(event._id))?.attendeeCount || 0,
      attendeeAvatars: attendanceByEventId.get(String(event._id))?.attendeeAvatars || [],
    }));
    return res.json({ success: true, data: eventsWithAttendance });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les événements.' });
  }
});

router.get('/company/:companyId', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId: req.params.companyId, permission: 'events:manage' });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const events = await BusinessPublicEvent.find({ companyId: access.company._id })
      .sort({ startsAt: -1, _id: -1 }).limit(100).lean();
    const eventIds = events.map((event) => event._id);
    const viewCounts = eventIds.length ? await BusinessPublicEventView.aggregate([
      { $match: { eventId: { $in: eventIds } } },
      { $group: { _id: '$eventId', count: { $sum: 1 } } },
    ]) : [];
    const viewsByEventId = new Map(viewCounts.map((row) => [String(row._id), Number(row.count) || 0]));
    const data = events.map((event) => ({ ...event, viewCount: viewsByEventId.get(String(event._id)) || 0 }));
    return res.json({ success: true, data, capabilities: { canManage: true } });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les événements.' });
  }
});

router.get('/company/:companyId/my-attendance', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const rows = await BusinessPublicEventAttendance.find({ companyId: req.params.companyId, userId: user._id, status: 'attending' }).select('eventId').lean();
    return res.json({ success: true, data: rows.map((row) => String(row.eventId)) });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger vos participations.' });
  }
});

router.post('/:eventId/view', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.eventId)) return res.status(400).json({ error: 'Identifiant d’événement invalide.' });
    const now = new Date();
    const [user, event] = await Promise.all([
      User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean(),
      BusinessPublicEvent.findOne({
        _id: req.params.eventId,
        status: 'published',
        startsAt: { $gte: new Date(now.getTime() - (60 * 60 * 1000)) },
        $or: [{ endsAt: null }, { endsAt: { $gte: now } }],
      }).select('_id companyId createdBy').lean(),
    ]);
    if (!user || !event) return res.status(404).json({ error: 'Événement introuvable.' });
    const company = await Company.findById(event.companyId).select('ownerId setupStatus profileValidatedAt').lean();
    if (!isPublicCompany(company)) return res.status(404).json({ error: 'Événement introuvable.' });
    if (String(company.ownerId) === String(user._id) || String(event.createdBy) === String(user._id)) {
      return res.json({ success: true, counted: false });
    }
    const employee = await Employee.exists({ companyId: event.companyId, userId: user._id, status: 'active' });
    if (employee) return res.json({ success: true, counted: false });

    try {
      const result = await BusinessPublicEventView.updateOne(
        { eventId: event._id, userId: user._id },
        { $setOnInsert: { eventId: event._id, companyId: event.companyId, userId: user._id, viewedAt: new Date() } },
        { upsert: true },
      );
      const counted = Boolean(result.upsertedCount);
      if (counted) {
        try {
          await businessEventEngine.publish({
            eventId: `public-event:${event._id}:viewed:${user._id}`,
            eventType: 'BUSINESS_EVENT_VIEWED',
            businessId: event.companyId,
            userId: user._id,
            priority: 'low',
            source: 'business-public-events.view',
            metadata: { publicEventId: String(event._id) },
          });
        } catch (eventError) {
          console.error('BUSINESS_EVENT_VIEWED event persistence failed:', eventError?.message || eventError);
        }
      }
      return res.json({ success: true, counted });
    } catch (error) {
      if (error?.code === 11000) return res.json({ success: true, counted: false });
      throw error;
    }
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’enregistrer la visite de cet événement.' });
  }
});

router.put('/:eventId/attendance', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.eventId)) return res.status(400).json({ error: 'Identifiant d’événement invalide.' });
    const now = new Date();
    const [user, event] = await Promise.all([
      User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean(),
      BusinessPublicEvent.findOne({
        _id: req.params.eventId,
        status: 'published',
        startsAt: { $gte: new Date(now.getTime() - (60 * 60 * 1000)) },
        $or: [{ endsAt: null }, { endsAt: { $gte: now } }],
      }).select('_id companyId createdBy').lean(),
    ]);
    if (!user || !event) return res.status(404).json({ error: 'Événement introuvable.' });
    const company = await Company.findById(event.companyId).select('ownerId').lean();
    if (!company) return res.status(404).json({ error: 'Événement introuvable.' });
    if (String(company.ownerId) === String(user._id) || String(event.createdBy) === String(user._id)
      || await Employee.exists({ companyId: event.companyId, userId: user._id, status: 'active' })) {
      return res.status(403).json({ error: 'La participation est réservée aux clients.' });
    }
    const attendance = await BusinessPublicEventAttendance.updateOne(
      { eventId: event._id, userId: user._id },
      { $setOnInsert: { eventId: event._id, companyId: event.companyId, userId: user._id, status: 'attending' } },
      { upsert: true },
    );
    if (attendance.upsertedCount) {
      try {
        await businessEventEngine.publish({
          eventId: `public-event:${event._id}:attended:${user._id}`,
          eventType: 'BUSINESS_EVENT_ATTENDED',
          businessId: event.companyId,
          userId: user._id,
          priority: 'low',
          source: 'business-public-events.attend',
          metadata: { publicEventId: String(event._id) },
        });
      } catch (eventError) {
        console.error('BUSINESS_EVENT_ATTENDED event persistence failed:', eventError?.message || eventError);
      }
    }
    const [attendeeCount, attendeeRows] = await Promise.all([
      BusinessPublicEventAttendance.countDocuments({ eventId: event._id, status: 'attending' }),
      BusinessPublicEventAttendance.find({ eventId: event._id, status: 'attending' }).sort({ createdAt: 1 }).limit(3).populate('userId', 'avatar').lean(),
    ]);
    return res.json({ success: true, data: { attending: true, attendeeCount, attendeeAvatars: attendeeRows.map((row) => row.userId?.avatar || '').filter(Boolean) } });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ error: 'Participation déjà enregistrée.' });
    return res.status(500).json({ error: 'Impossible d’enregistrer votre participation.' });
  }
});

router.delete('/:eventId/attendance', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.eventId)) return res.status(400).json({ error: 'Identifiant d’événement invalide.' });
    const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean();
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const [event, attendance] = await Promise.all([
      BusinessPublicEvent.findById(req.params.eventId).select('_id companyId').lean(),
      BusinessPublicEventAttendance.deleteOne({ eventId: req.params.eventId, userId: user._id }),
    ]);
    if (event && attendance.deletedCount) {
      try {
        await businessEventEngine.publish({
          eventId: `public-event:${event._id}:attendance-cancelled:${user._id}`,
          eventType: 'BUSINESS_EVENT_ATTENDANCE_CANCELLED',
          businessId: event.companyId,
          userId: user._id,
          priority: 'low',
          source: 'business-public-events.attendance-cancel',
          metadata: { publicEventId: String(event._id) },
        });
      } catch (eventError) {
        console.error('BUSINESS_EVENT_ATTENDANCE_CANCELLED event persistence failed:', eventError?.message || eventError);
      }
    }
    return res.json({ success: true, attending: false });
  } catch {
    return res.status(500).json({ error: 'Impossible d’annuler votre participation.' });
  }
});

router.post('/company/:companyId', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId: req.params.companyId, permission: 'events:manage' });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const publicStatus = await Company.findById(access.company._id).select('setupStatus profileValidatedAt').lean();
    if (!isPublicCompany(publicStatus)) return res.status(409).json({ error: 'Publiez d’abord le profil de votre entreprise.' });
    const event = await businessPublicEventService.create({ company: access.company, user: access.user, input: req.body || {} });
    return res.status(201).json({
      success: true,
      data: event,
      notificationDispatch: { enabled: isEventEngineEnabled() },
    });
  } catch (error) {
    return sendError(res, error);
  }
});

router.patch('/:eventId/cancel', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.eventId)) return res.status(400).json({ error: 'Identifiant d’événement invalide.' });
    const event = await BusinessPublicEvent.findById(req.params.eventId);
    if (!event) return res.status(404).json({ error: 'Événement introuvable.' });
    const access = await resolveCompanyAccess({ firebaseUid: req.user?.uid, companyId: event.companyId, permission: 'events:manage' });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    const cancelled = await businessPublicEventService.cancel(event, { userId: access.user._id });
    return res.json({ success: true, data: cancelled });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/public/:eventId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.eventId)) return res.status(400).json({ error: 'Identifiant d’événement invalide.' });
    const event = await BusinessPublicEvent.findById(req.params.eventId).lean();
    if (!event) return res.status(404).json({ error: 'Événement introuvable.' });
    const company = await Company.findById(event.companyId).select('setupStatus profileValidatedAt').lean();
    if (!isPublicCompany(company)) return res.status(404).json({ error: 'Événement introuvable.' });

    const attendeeCount = await BusinessPublicEventAttendance.countDocuments({ eventId: event._id, status: 'attending' });
    const attendeeRows = await BusinessPublicEventAttendance.find({ eventId: event._id, status: 'attending' }).sort({ createdAt: 1 }).limit(3).populate('userId', 'avatar').lean();
    return res.json({
      success: true,
      data: {
        ...event,
        attendeeCount,
        attendeeAvatars: attendeeRows.map((row) => row.userId?.avatar || '').filter(Boolean),
      },
    });
  } catch {
    return res.status(500).json({ error: 'Impossible de charger cet événement.' });
  }
});

module.exports = router;