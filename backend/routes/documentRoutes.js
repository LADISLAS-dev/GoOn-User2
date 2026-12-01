const express = require('express');
const mongoose = require('mongoose');
const fs = require('fs').promises;
const BusinessDocument = require('../models/BusinessDocument');
const { documentUpload } = require('../middleware/upload');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { getCompanyModuleKeys } = require('../services/businessModuleService');
const { logAuditEvent } = require('../services/auditLogService');
const { normalizeBusinessDocument, validatePrivateDocumentFile } = require('../services/businessDocumentService');
const { createPrivateDocumentDownloadUrl, removePrivateDocument, storePrivateDocument } = require('../services/mediaStorage');

const router = express.Router();
router.use(authMiddleware);

function sendValidationError(res, error) {
  return res.status(error.status || 400).json({ error: error.message });
}

function documentsModuleEnabled(company) {
  return getCompanyModuleKeys(company).includes('documents');
}

function authorizeDocument(permission) {
  return async (req, res, next) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.documentId)) {
        return res.status(400).json({ error: 'Identifiant de document invalide.' });
      }
      const document = await BusinessDocument.findById(req.params.documentId).select('+attachments.publicId');
      if (!document || document.archivedAt) return res.status(404).json({ error: 'Document introuvable.' });
      const access = await resolveCompanyAccess({
        firebaseUid: req.user?.uid,
        companyId: document.companyId,
        permission,
      });
      if (access.error) return res.status(access.error.status).json({ error: access.error.message });
      if (!documentsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Documents n’est pas activé.' });
      req.businessDocument = document;
      req.documentAccess = access;
      return next();
    } catch (error) {
      return res.status(500).json({ error: 'Impossible d’accéder au document.' });
    }
  };
}

function receivePrivateDocument(req, res, next) {
  documentUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: error.message || 'Impossible de recevoir le document.' });
  });
}

router.get('/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'documents:read',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!documentsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Documents n’est pas activé.' });

    const filter = { companyId: access.company._id, archivedAt: null };
    if (['policy', 'procedure', 'template', 'note'].includes(String(req.query.category || '').trim())) {
      filter.category = req.query.category;
    }
    const documents = await BusinessDocument.find(filter)
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean();
    return res.json({
      success: true,
      data: documents,
      capabilities: { canManage: access.isOwner || access.role?.permissions?.includes('documents:manage') },
    });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de charger les documents.' });
  }
});

router.post('/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: req.params.companyId,
      permission: 'documents:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!documentsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Documents n’est pas activé.' });

    let input;
    try { input = normalizeBusinessDocument(req.body); } catch (error) { return sendValidationError(res, error); }
    const document = await BusinessDocument.create({
      ...input,
      companyId: access.company._id,
      createdBy: access.user._id,
      updatedBy: access.user._id,
    });
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'document.create',
      entityType: 'business_document',
      entityId: document._id,
      changedFields: Object.keys(input),
    });
    return res.status(201).json({ success: true, data: document });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de créer le document.' });
  }
});

router.post('/:documentId/attachments', authorizeDocument('documents:manage'), (req, res, next) => {
  if (req.businessDocument.attachments.length >= 10) {
    return res.status(400).json({ error: 'Ajoutez au maximum 10 pièces jointes par document.' });
  }
  return next();
}, receivePrivateDocument, async (req, res) => {
  let uploadedAsset = null;
  try {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const buffer = await fs.readFile(req.file.path);
    let fileInfo;
    try {
      fileInfo = validatePrivateDocumentFile({
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        buffer,
      });
    } catch (error) {
      return sendValidationError(res, error);
    }
    uploadedAsset = await storePrivateDocument(req.file);
    const attachment = {
      name: String(req.file.originalname || '').trim().slice(0, 180),
      mimeType: fileInfo.mimeType,
      format: fileInfo.format,
      sizeBytes: uploadedAsset.sizeBytes,
      publicId: uploadedAsset.publicId,
    };
    req.businessDocument.attachments.push(attachment);
    req.businessDocument.updatedBy = req.documentAccess.user._id;
    await req.businessDocument.save();
    await logAuditEvent(req, {
      companyId: req.documentAccess.company._id,
      actorId: req.documentAccess.user._id,
      action: 'document.attachment.upload',
      entityType: 'business_document',
      entityId: req.businessDocument._id,
      changedFields: ['attachments'],
    });
    const safeAttachment = req.businessDocument.attachments[req.businessDocument.attachments.length - 1].toObject();
    delete safeAttachment.publicId;
    return res.status(201).json({ success: true, data: safeAttachment });
  } catch (error) {
    if (uploadedAsset?.publicId) await removePrivateDocument(uploadedAsset.publicId).catch(() => {});
    return res.status(error.status || 500).json({ error: error.message || 'Impossible d’ajouter la pièce jointe.' });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
  }
});

router.get('/:documentId/attachments/:attachmentId/download', authorizeDocument('documents:read'), async (req, res) => {
  try {
    const attachment = req.businessDocument.attachments.id(req.params.attachmentId);
    if (!attachment) return res.status(404).json({ error: 'Pièce jointe introuvable.' });
    const download = createPrivateDocumentDownloadUrl(attachment.publicId, attachment.format);
    return res.json({ success: true, ...download });
  } catch (error) {
    return res.status(error.status || 503).json({ error: error.message || 'Impossible de préparer le téléchargement privé.' });
  }
});

router.delete('/:documentId/attachments/:attachmentId', authorizeDocument('documents:manage'), async (req, res) => {
  try {
    const attachment = req.businessDocument.attachments.id(req.params.attachmentId);
    if (!attachment) return res.status(404).json({ error: 'Pièce jointe introuvable.' });
    await removePrivateDocument(attachment.publicId);
    attachment.deleteOne();
    req.businessDocument.updatedBy = req.documentAccess.user._id;
    await req.businessDocument.save();
    await logAuditEvent(req, {
      companyId: req.documentAccess.company._id,
      actorId: req.documentAccess.user._id,
      action: 'document.attachment.delete',
      entityType: 'business_document',
      entityId: req.businessDocument._id,
      changedFields: ['attachments'],
    });
    return res.json({ success: true });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de supprimer la pièce jointe.' });
  }
});

router.patch('/:documentId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.documentId)) {
      return res.status(400).json({ error: 'Identifiant de document invalide.' });
    }
    const document = await BusinessDocument.findById(req.params.documentId);
    if (!document || document.archivedAt) return res.status(404).json({ error: 'Document introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: document.companyId,
      permission: 'documents:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!documentsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Documents n’est pas activé.' });

    let input;
    try { input = normalizeBusinessDocument({ ...document.toObject(), ...req.body }); } catch (error) { return sendValidationError(res, error); }
    Object.assign(document, input, { updatedBy: access.user._id });
    await document.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'document.update',
      entityType: 'business_document',
      entityId: document._id,
      changedFields: Object.keys(input),
    });
    return res.json({ success: true, data: document });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de modifier le document.' });
  }
});

router.delete('/:documentId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.documentId)) {
      return res.status(400).json({ error: 'Identifiant de document invalide.' });
    }
    const document = await BusinessDocument.findById(req.params.documentId);
    if (!document || document.archivedAt) return res.status(404).json({ error: 'Document introuvable.' });
    const access = await resolveCompanyAccess({
      firebaseUid: req.user?.uid,
      companyId: document.companyId,
      permission: 'documents:manage',
    });
    if (access.error) return res.status(access.error.status).json({ error: access.error.message });
    if (!documentsModuleEnabled(access.company)) return res.status(404).json({ error: 'Le module Documents n’est pas activé.' });

    document.archivedAt = new Date();
    document.updatedBy = access.user._id;
    await document.save();
    await logAuditEvent(req, {
      companyId: access.company._id,
      actorId: access.user._id,
      action: 'document.archive',
      entityType: 'business_document',
      entityId: document._id,
      changedFields: ['archivedAt'],
    });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: 'Impossible d’archiver le document.' });
  }
});

module.exports = router;