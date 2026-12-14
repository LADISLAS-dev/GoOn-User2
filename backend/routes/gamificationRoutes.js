'use strict';

const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const User = require('../models/User');
const { gamificationProfileService } = require('../services/gamificationProfileService');
const { gamificationMissionService } = require('../services/gamificationMissionService');
const { gamificationChallengeService } = require('../services/gamificationChallengeService');

const router = express.Router();
router.use(authMiddleware);

function sendError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ error: status < 500 ? error.message : fallback });
}

async function currentUser(req, res) {
  const user = await User.findOne({ firebaseUid: req.user?.uid }).select('_id').lean();
  if (!user) {
    res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    return null;
  }
  return user;
}

router.get('/levels', async (req, res) => {
  try {
    return res.json({ data: await gamificationProfileService.listLevels() });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les niveaux.');
  }
});

router.get('/me', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    return res.json({ data: await gamificationProfileService.getProfile(user._id) });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger le profil GoOn.');
  }
});

router.get('/me/history', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const result = await gamificationProfileService.getHistory(user._id, {
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.json(result);
  } catch (error) {
    return sendError(res, error, 'Impossible de charger l’historique.');
  }
});

router.get('/badges', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const profile = await gamificationProfileService.getProfile(user._id);
    return res.json({ data: profile.badges });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les badges.');
  }
});

router.get('/missions', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const result = await gamificationMissionService.listMissions(user._id);
    return res.json(Array.isArray(result) ? { data: result } : result);
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les missions.');
  }
});

router.post('/missions/:key/claim', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const result = await gamificationMissionService.claimMission(user._id, req.params.key);
    return res.json({ data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de réclamer cette mission.');
  }
});

router.get('/streak', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const profile = await gamificationProfileService.getProfile(user._id);
    return res.json({ data: profile.streak });
  } catch (error) {
    return sendError(res, error, 'Impossible de charger la série.');
  }
});

router.get('/challenges', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const result = await gamificationChallengeService.listChallenges(user._id);
    return res.json(Array.isArray(result) ? { data: result } : result);
  } catch (error) {
    return sendError(res, error, 'Impossible de charger les défis.');
  }
});

router.post('/challenges/:key/join', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const result = await gamificationChallengeService.joinChallenge(user._id, req.params.key);
    return res.json({ data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de rejoindre ce défi.');
  }
});

router.post('/challenges/:key/claim', async (req, res) => {
  try {
    const user = await currentUser(req, res);
    if (!user) return;
    const result = await gamificationChallengeService.claimChallenge(user._id, req.params.key);
    return res.json({ data: result });
  } catch (error) {
    return sendError(res, error, 'Impossible de réclamer ce défi.');
  }
});

module.exports = router;
