const MeetingRecording = require('../../models/MeetingRecording');
const MeetingTranscript = require('../../models/MeetingTranscript');
const meetingTranscriptService = require('../meetingTranscriptService');
const speakerAnalysisService = require('../speakerAnalysisService');
const speechToTextProviderService = require('./speechToTextProviderService');
const aiCostGuardService = require('../aiCostGuardService');
const aiRequestLogService = require('../aiRequestLogService');
const meetingMetricsService = require('../meetingMetricsService');
const meetingAnalyticsService = require('../meetingAnalyticsService');
const eventOutboxService = require('../eventOutboxService');
const meetingTransactionService = require('../meetingTransactionService');
const storageService = require('../storage/storageService');
const privacyPolicyService = require('../privacy/privacyPolicyService');
const privacyConsentService = require('../privacy/privacyConsentService');
const privacyEncryptionService = require('../privacy/privacyEncryptionService');

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const PROCESSABLE_RECORDING_STATUSES = ['uploaded', 'processing', 'failed'];

function transcriptionError(message, status = 400, code = 'INVALID_TRANSCRIPTION_JOB') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function normalizeObjectId(value, label) {
  const text = String(value || '').trim();
  if (!OBJECT_ID_PATTERN.test(text)) throw transcriptionError(`${label} est invalide.`);
  return text;
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : (value ? new Date(value) : new Date());
  if (!Number.isFinite(date.getTime())) throw transcriptionError('La date de transcription est invalide.');
  return date;
}

function buildTranscriptionEvents({ companyId, meetingId, recordingId, userId, transcriptId, provider, model, segmentCount, durationSec, processingTimeMs }) {
  return {
    started: {
      eventType: 'meeting.transcription.started',
      aggregateType: 'meeting_recording',
      aggregateId: recordingId,
      payload: {
        companyId,
        meetingId,
        actorId: userId || null,
        data: { recordingId, transcriptId: transcriptId ? String(transcriptId) : null, provider, model },
      },
    },
    failed: (error) => ({
      eventType: 'meeting.transcription.failed',
      aggregateType: 'meeting_recording',
      aggregateId: recordingId,
      payload: {
        companyId,
        meetingId,
        actorId: userId || null,
        data: {
          recordingId,
          transcriptId: transcriptId ? String(transcriptId) : null,
          provider,
          model,
          code: String(error?.code || 'TRANSCRIPTION_FAILED').slice(0, 80),
          message: String(error?.message || error || 'Transcription échouée.').slice(0, 200),
        },
      },
    }),
    completed: {
      eventType: 'meeting.transcription.completed',
      aggregateType: 'meeting_recording',
      aggregateId: recordingId,
      payload: {
        companyId,
        meetingId,
        actorId: userId || null,
        data: {
          recordingId,
          transcriptId: transcriptId ? String(transcriptId) : null,
          provider,
          model,
          segmentCount,
          durationSec,
          processingTimeMs,
        },
      },
    },
    speakerDetected: (speakerIds = []) => ({
      eventType: 'meeting.speaker.detected',
      aggregateType: 'meeting_recording',
      aggregateId: recordingId,
      payload: {
        companyId,
        meetingId,
        actorId: userId || null,
        data: {
          recordingId,
          transcriptId: transcriptId ? String(transcriptId) : null,
          speakerCount: speakerIds.length,
          speakerIds: speakerIds.slice(0, 50),
        },
      },
    }),
  };
}

async function emitOutboxEvent(eventInput) {
  try {
    return await eventOutboxService.createEvent(eventInput);
  } catch (_) {
    return null; // Observability event must never mask the transcription result.
  }
}

async function safeCall(fn) {
  try {
    await fn();
  } catch (_) {
    // Metrics/logging failures must never change the transcription outcome.
  }
}

async function recordSuccessLogs({ companyId, meetingId, userId, provider, model, durationMs, costUsd, durationSec, plan, now }) {
  const safeDuration = Math.max(0, Math.round(durationMs));
  await Promise.all([
    safeCall(() => aiRequestLogService.recordAIRequest({
      companyId,
      meetingId,
      userId: userId || null,
      provider,
      model,
      operation: 'transcription',
      tokensInput: 0,
      tokensOutput: 0,
      duration: safeDuration,
      cost: costUsd,
      status: 'success',
      error: '',
    })),
    safeCall(() => meetingMetricsService.recordAIMetric({
      companyId,
      operation: 'transcription',
      durationMs: safeDuration,
      costUsd,
      success: true,
      provider,
      now,
    })),
    safeCall(() => meetingAnalyticsService.recordMeetingAnalytics({
      companyId,
      plan,
      aiMinutesUsed: Math.max(0, durationSec / 60),
      aiCostUsd: costUsd,
      latencyMsTotal: safeDuration,
      latencySamples: 1,
      now,
    })),
  ]);
}

async function recordFailureLogs({ companyId, meetingId, userId, provider, model, durationMs, status = 'failed', providerName, now }) {
  const safeDuration = Math.max(0, Math.round(durationMs));
  await Promise.all([
    safeCall(() => aiRequestLogService.recordAIRequest({
      companyId,
      meetingId,
      userId: userId || null,
      provider,
      model,
      operation: 'transcription',
      tokensInput: 0,
      tokensOutput: 0,
      duration: safeDuration,
      cost: 0,
      status,
      error: String(providerName || 'transcription failed').slice(0, 500),
    })),
    safeCall(() => meetingMetricsService.recordAIMetric({
      companyId,
      operation: 'transcription',
      durationMs: safeDuration,
      costUsd: 0,
      success: false,
      provider,
      now,
    })),
  ]);
}

function normalizeProviderSegments(rawSegments = []) {
  const segments = [];
  for (const segment of Array.isArray(rawSegments) ? rawSegments : []) {
    try {
      segments.push(meetingTranscriptService.normalizeSegment(segment));
    } catch (_) {
      // Skip malformed provider segments instead of failing the whole transcript.
    }
  }
  return segments;
}

// Processes one TRANSCRIPTION MeetingJob:
// cost guard -> STT provider -> transcript/segments -> speaker detection -> events/outbox -> logs/metrics.
async function processTranscriptionJob(job, options = {}) {
  if (!job || typeof job !== 'object' || Array.isArray(job)) {
    throw transcriptionError('Job de transcription invalide.');
  }
  if (job.type && job.type !== 'TRANSCRIPTION') {
    throw transcriptionError('Le job fourni n’est pas un job de transcription.');
  }
  const payload = job.payload && typeof job.payload === 'object' ? job.payload : {};
  const companyId = normalizeObjectId(job.companyId || payload.companyId, 'Identifiant d’entreprise');
  const meetingId = normalizeObjectId(job.meetingId || payload.meetingId, 'Identifiant de réunion');
  const recordingId = normalizeObjectId(payload.recordingId || job.recordingId, 'Identifiant d’enregistrement');
  const userId = job.payload?.userId || options.userId || null;
  const env = options.env || process.env;
  const now = normalizeNow(options.now);
  const language = String(options.language || payload.language || env.STT_LANGUAGE || 'fr').trim().toLowerCase();

  const recording = await MeetingRecording.findOne({ _id: recordingId, companyId, meetingId }).lean();
  if (!recording) {
    throw transcriptionError('Enregistrement introuvable pour cette transcription.', 404, 'MEETING_RECORDING_NOT_FOUND');
  }
  if (!PROCESSABLE_RECORDING_STATUSES.includes(recording.status)) {
    throw transcriptionError('L’enregistrement n’est pas prêt pour la transcription.', 409, 'RECORDING_NOT_READY');
  }
  const durationSec = Math.max(0, Number(recording.duration || payload.durationSec || 0));
  const plan = String(options.plan || payload.plan || 'free').trim().toLowerCase();
  const settings = {
    provider: options.provider || payload.provider || '',
    model: options.model || payload.model || '',
    language,
    fallbackProvider: options.fallbackProvider || payload.fallbackProvider || '',
  };
  const sttConfig = speechToTextProviderService.resolveSTTConfig(settings, env);
  const events = buildTranscriptionEvents({
    companyId,
    meetingId,
    recordingId,
    userId,
    transcriptId: null,
    provider: sttConfig.provider,
    model: sttConfig.model,
  });
  const privacyOptions = options.privacy && typeof options.privacy === 'object' ? options.privacy : {};
  const privacyPolicy = privacyOptions.policy || options.privacyPolicy
    ? require('../privacy/privacyProfiles').normalizePolicy(privacyOptions.policy || options.privacyPolicy)
    : await privacyPolicyService.resolveRuntimePolicy({
      companyId,
      meetingId,
      session: privacyOptions.session || options.session || null,
      settings,
      models: privacyOptions.models || null,
    });
  const shouldEnforcePrivacy = Boolean(
    privacyOptions.policy
    || options.privacyPolicy
    || privacyOptions.enforce === true
    || privacyOptions.consents !== undefined
    || privacyOptions.participants !== undefined
    || privacyPolicyService.isDbConnected()
  );

  // 0. Privacy & consent verification before any audio/STT processing.
  if (shouldEnforcePrivacy) {
    try {
      await privacyConsentService.verifyProcessing({
        companyId,
        meetingId,
        action: 'transcription',
        provider: sttConfig.provider,
        session: privacyOptions.session || options.session || null,
        settings,
        policy: privacyPolicy,
        consents: privacyOptions.consents,
        participants: privacyOptions.participants,
        models: privacyOptions.models || null,
        req: privacyOptions.req || options.req || null,
        actorId: userId,
        now,
        audit: privacyOptions.audit !== false,
        resourceType: 'meeting_recording',
        resourceId: recordingId,
        entityType: 'meeting_recording',
        entityId: recordingId,
      });
    } catch (error) {
      await recordFailureLogs({
        companyId,
        meetingId,
        userId,
        provider: sttConfig.provider,
        model: sttConfig.model,
        durationMs: 0,
        status: 'blocked',
        providerName: error?.code || error?.message || 'blocked',
        now,
      });
      await emitOutboxEvent(events.failed(error));
      throw error;
    }
  }
  if (privacyPolicy.encryptionRequired) {
    try {
      privacyEncryptionService.assertEncryptionReady(privacyPolicy, { env });
    } catch (error) {
      await emitOutboxEvent(events.failed(error));
      throw error;
    }
  }

  // 1. Cost guard before any STT call.
  let guard;
  try {
    guard = await aiCostGuardService.blockExpensiveOperation({
      companyId,
      userId,
      plan,
      operation: 'transcription',
      provider: sttConfig.provider,
      model: sttConfig.model,
      durationSec,
      env,
      now,
      ...(options.guard || {}),
    });
  } catch (error) {
    await recordFailureLogs({
      companyId,
      meetingId,
      userId,
      provider: sttConfig.provider,
      model: sttConfig.model,
      durationMs: 0,
      status: 'blocked',
      providerName: error?.code || error?.message || 'blocked',
      now,
    });
    await emitOutboxEvent(events.failed(error));
    throw error;
  }

  const providerName = guard?.provider || sttConfig.provider;
  const model = guard?.model || sttConfig.model;
  const startedMs = Date.now();

  // 2. Prepare transcript document (idempotent across retries).
  let transcript = await MeetingTranscript.findOne({ companyId, meetingId }).lean();
  let transcriptId = transcript?._id || null;
  try {
    if (transcriptId) {
      await MeetingTranscript.updateOne(
        { _id: transcriptId, companyId },
        {
          $set: {
            status: 'processing',
            recordingId,
            provider: providerName,
            errorMessage: '',
            failedAt: null,
          },
        }
      );
    } else {
      const created = await meetingTranscriptService.createTranscript({
        companyId,
        meetingId,
        recordingId,
        language,
        provider: providerName,
        duration: durationSec,
        retentionDays: options.retentionDays || payload.retentionDays || 0,
        now,
      });
      transcript = created;
      transcriptId = created?._id || null;
      if (transcriptId) {
        await MeetingTranscript.updateOne(
          { _id: transcriptId, companyId },
          {
            $set: {
              status: 'processing',
              recordingId,
              provider: providerName,
              errorMessage: '',
              failedAt: null,
            },
          }
        ).catch(() => {});
      }
    }
    events.started.payload.data.transcriptId = transcriptId ? String(transcriptId) : null;
  } catch (error) {
    await recordFailureLogs({
      companyId,
      meetingId,
      userId,
      provider: providerName,
      model,
      durationMs: Date.now() - startedMs,
      providerName: error?.code || error?.message,
      now,
    });
    await emitOutboxEvent(events.failed(error));
    throw error;
  }

  await MeetingRecording.updateOne(
    { _id: recordingId, companyId },
    { $set: { status: 'processing', error: '' } }
  ).catch(() => {});
  await emitOutboxEvent(events.started);

  try {
    // 3. Audio retrieval.
    let audioBuffer;
    if (options.audioBuffer !== undefined) {
      audioBuffer = options.audioBuffer;
    } else if (typeof options.downloadAudio === 'function') {
      audioBuffer = await options.downloadAudio(recording);
    } else {
      if (!recording.storageKey) {
        throw transcriptionError('Clé de stockage manquante pour la transcription.', 409, 'STT_AUDIO_MISSING');
      }
      audioBuffer = await storageService.downloadFile({
        key: recording.storageKey,
        provider: recording.storageProvider || null,
        providerOptions: { ...(options.providerOptions || {}), env },
      });
    }
    if (!audioBuffer) {
      throw transcriptionError('Contenu audio introuvable pour la transcription.', 409, 'STT_AUDIO_MISSING');
    }

    // 4. Speech-to-text through the provider abstraction (never a direct provider call).
    const sttResult = await speechToTextProviderService.transcribe(
      {
        audioBuffer,
        audioBase64: options.audioBase64,
        mimeType: recording.mimeType || payload.mimeType || 'audio/mp4',
        fileName: recording.metadata?.originalFileName || options.fileName || 'audio.m4a',
        durationSec,
        language,
      },
      settings,
      {
        env,
        executors: options.executors,
        executor: options.executor,
        allowNetwork: options.allowNetwork,
        fetch: options.fetch,
      }
    );
    const processingTime = Math.max(0, Number(sttResult.processingTime) || (Date.now() - startedMs));
    const segments = normalizeProviderSegments(sttResult.segments);
    const actualProvider = sttResult.provider || providerName;
    const actualModel = sttResult.model || model;
    const actualDuration = Math.max(durationSec, Number(sttResult.durationSec) || 0);

    // 5. Speaker analysis + transcript completion in one transaction with completion events.
    const action = await meetingTransactionService.executeMeetingAction({
      action: 'meeting.transcription.complete',
      work: async (txSession) => {
        let speakers = [];
        try {
          speakers = await speakerAnalysisService.detectSpeakers({
            companyId,
            meetingId,
            segments,
            session: txSession,
          });
        } catch (_) {
          speakers = [];
        }
        let mapping = { speakerMapping: {}, assigned: [] };
        try {
          mapping = await speakerAnalysisService.mapParticipants({
            companyId,
            meetingId,
            speakers,
            apply: true,
          });
        } catch (_) {
          mapping = { speakerMapping: {}, assigned: [] };
        }
        const assignedSegments = speakerAnalysisService.assignSegments({
          segments,
          speakerMapping: mapping.speakerMapping || {},
        });
        let segmentsForStorage = assignedSegments;
        let transcriptEncrypted = false;
        let encryptionVersion = null;
        if (privacyPolicy.encryptionRequired) {
          const encrypted = privacyEncryptionService.encryptSegments(assignedSegments, privacyPolicy, { env });
          segmentsForStorage = encrypted.segments;
          transcriptEncrypted = encrypted.encrypted === true;
          encryptionVersion = encrypted.encryptionVersion || null;
        }

        const processingMetadata = {
          provider: actualProvider,
          model: actualModel,
          language: sttResult.language || language,
          durationSec: actualDuration,
          processingTime,
          segmentCount: segmentsForStorage.length,
          attempts: sttResult.attempts || 1,
          encrypted: transcriptEncrypted,
          encryptionVersion,
          privacyProfileKey: privacyPolicy.profileKey,
          failures: Array.isArray(sttResult.failures)
            ? sttResult.failures.map((failure) => ({ provider: failure.provider, code: failure.code }))
            : [],
          completedAt: now.toISOString(),
        };

        let updatedTranscript;
        if (transcriptId) {
          const queryOptions = { new: true };
          if (txSession) queryOptions.session = txSession;
          updatedTranscript = await MeetingTranscript.findOneAndUpdate(
            { _id: transcriptId, companyId },
            {
              $set: {
                status: 'completed',
                recordingId,
                provider: actualProvider,
                language: sttResult.language || language,
                duration: actualDuration,
                processingTime,
                segments: segmentsForStorage,
                speakerMapping: mapping.speakerMapping || {},
                processingMetadata,
                metadata: {
                  ...(transcript?.metadata && typeof transcript.metadata === 'object' ? transcript.metadata : {}),
                  transcription: {
                    provider: actualProvider,
                    model: actualModel,
                    processingTime,
                    completedAt: now.toISOString(),
                  },
                  encrypted: transcriptEncrypted,
                  privacyProfileKey: privacyPolicy.profileKey,
                },
                errorMessage: '',
                failedAt: null,
                completedAt: now,
              },
            },
            queryOptions
          );
          if (!updatedTranscript) updatedTranscript = { _id: transcriptId, status: 'completed' };
        } else {
          updatedTranscript = await meetingTranscriptService.createTranscript({
            companyId,
            meetingId,
            recordingId,
            language: sttResult.language || language,
            provider: actualProvider,
            duration: actualDuration,
            processingTime,
            metadata: processingMetadata,
            now,
          });
          transcriptId = updatedTranscript?._id || null;
        }

        const recordingUpdate = { new: true };
        if (txSession) recordingUpdate.session = txSession;
        await MeetingRecording.findOneAndUpdate(
          { _id: recordingId, companyId },
          {
            $set: {
              status: 'completed',
              error: '',
              metadata: {
                ...(recording.metadata && typeof recording.metadata === 'object' ? recording.metadata : {}),
                transcription: {
                  transcriptId: transcriptId ? String(transcriptId) : null,
                  provider: actualProvider,
                  model: actualModel,
                  processingTime,
                  completedAt: now.toISOString(),
                },
              },
            },
          },
          recordingUpdate
        );

        return {
          transcript: updatedTranscript,
          transcriptId,
          speakers,
          segmentCount: assignedSegments.length,
          speakerMapping: mapping.speakerMapping || {},
          actualProvider,
          actualModel,
          actualDuration,
          transcriptText: assignedSegments.map((segment) => String(segment?.text || '').trim()).filter(Boolean).join(' '),
        };
      },
      event: (result) => {
        const speakerIds = (result.speakers || []).map((speaker) => speaker?.speakerId).filter(Boolean);
        const list = [
          {
            eventType: 'meeting.transcription.completed',
            aggregateType: 'meeting_recording',
            aggregateId: recordingId,
            payload: {
              companyId,
              meetingId,
              actorId: userId || null,
              data: {
                recordingId,
                transcriptId: result.transcriptId ? String(result.transcriptId) : null,
                provider: result.actualProvider,
                model: result.actualModel,
                segmentCount: result.segmentCount,
                durationSec: result.actualDuration,
                processingTimeMs: processingTime,
              },
            },
          },
        ];
        if (speakerIds.length) {
          list.push({
            ...events.speakerDetected(speakerIds),
            payload: {
              ...events.speakerDetected(speakerIds).payload,
              data: {
                recordingId,
                transcriptId: result.transcriptId ? String(result.transcriptId) : null,
                speakerCount: speakerIds.length,
                speakerIds,
                speakerMapping: result.speakerMapping || {},
              },
            },
          });
        }
        return list;
      },
    });

    const result = action.result;
    const costUsd = Number.isFinite(Number(guard?.estimatedCostUsd))
      ? Number(guard.estimatedCostUsd)
      : estimateTranscriptionCost(actualProvider, actualModel, actualDuration);
    await recordSuccessLogs({
      companyId,
      meetingId,
      userId,
      provider: actualProvider,
      model: actualModel,
      durationMs: processingTime,
      costUsd,
      language: language,
      durationSec: actualDuration,
      plan,
      now,
    });

    // Personal AI assistant: a personal meeting recording automatically produces its report.
    let personalReport = null;
    if (recording.metadata?.personalAssistant === true && recording.metadata?.personalUserId) {
      try {
        const personalCaptureService = require('../personalMeetingCaptureService');
        const handler = typeof options.personalCompletionHook === 'function'
          ? options.personalCompletionHook
          : personalCaptureService.handleTranscriptionCompleted;
        const personalCapture = await handler({
          userId: recording.metadata.personalUserId,
          companyId,
          meetingId: String(meetingId),
          recordingId: String(recordingId),
          transcriptId: result.transcriptId ? String(result.transcriptId) : '',
          transcriptText: result.transcriptText || '',
          appointment: {
            id: recording.metadata.personalAppointmentId || '',
            title: recording.metadata.personalTitle || 'Réunion personnelle',
          },
          recordingMetadata: recording.metadata,
          now,
        });
        personalReport = {
          reportId: String(personalCapture?.report?.id || personalCapture?.report?._id || ''),
          autoGenerated: personalCapture?.autoGenerated === true,
          notified: personalCapture?.notified === true,
        };
      } catch (error) {
        personalReport = {
          reportId: '',
          autoGenerated: false,
          notified: false,
          error: String(error?.message || error).slice(0, 200),
        };
      }
    }

    return {
      transcriptId: result.transcriptId ? String(result.transcriptId) : null,
      recordingId,
      provider: actualProvider,
      model: actualModel,
      role: sttResult.role || 'primary',
      attempts: sttResult.attempts || 1,
      segmentCount: result.segmentCount,
      speakerCount: (result.speakers || []).length,
      durationSec: result.actualDuration,
      processingTime,
      costUsd,
      personalReport,
    };
  } catch (error) {
    await MeetingRecording.updateOne(
      { _id: recordingId, companyId },
      { $set: { error: String(error?.message || error || 'Transcription échouée.').slice(0, 500) } }
    ).catch(() => {});
    if (transcriptId) {
      try {
        await meetingTranscriptService.failTranscript({
          companyId,
          transcriptId: String(transcriptId),
          error,
          now,
        });
      } catch (_) {
        // Keep the original transcription error.
      }
    }
    await recordFailureLogs({
      companyId,
      meetingId,
      userId,
      provider: providerName,
      model,
      durationMs: Date.now() - startedMs,
      providerName: error?.code || error?.message || 'transcription failed',
      now,
    });
    await emitOutboxEvent(events.failed(error));
    throw error;
  }
}

function estimateTranscriptionCost(provider, model, durationSec) {
  try {
    return aiCostGuardService.estimateCost({
      provider,
      model,
      operation: 'transcription',
      durationSec,
    }).totalCostUsd;
  } catch (_) {
    return 0;
  }
}

module.exports = {
  PROCESSABLE_RECORDING_STATUSES,
  buildTranscriptionEvents,
  processTranscriptionJob,
};
