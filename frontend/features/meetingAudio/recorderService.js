import { requestMicrophonePermission } from './permissions';

export const RECORDER_STATES = Object.freeze({
  IDLE: 'idle',
  REQUESTING: 'requesting',
  RECORDING: 'recording',
  PAUSED: 'paused',
  STOPPED: 'stopped',
  ERROR: 'error',
});

export function recorderError(message, code = 'RECORDING_ERROR', status = 400, extra = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  Object.assign(error, extra);
  return error;
}

function resolveAudioModule(audioModule) {
  if (audioModule) return audioModule;
  try {
    // eslint-disable-next-line global-require
    return require('expo-audio');
  } catch (_) {
    return null;
  }
}

function resolveRecorderClass(audioModule) {
  if (!audioModule) return null;
  return audioModule.AudioRecorder
    || audioModule.AudioModule?.AudioRecorder
    || audioModule.default?.AudioRecorder
    || null;
}

function getPlatformOS() {
  try {
    // eslint-disable-next-line global-require
    const reactNative = require('react-native');
    if (reactNative?.Platform?.OS) return reactNative.Platform.OS;
  } catch (_) {}
  return 'ios';
}

function buildPlatformRecordingOptions(options = {}) {
  const common = {
    extension: options.extension,
    sampleRate: options.sampleRate,
    numberOfChannels: options.numberOfChannels,
    bitRate: options.bitRate,
    isMeteringEnabled: options.isMeteringEnabled ?? false,
  };
  const platformOS = getPlatformOS();
  if (platformOS === 'ios') return { ...common, ...(options.ios || {}) };
  if (platformOS === 'android') return { ...common, ...(options.android || {}) };
  return { ...common, ...(options.web || {}) };
}

export function createRecorderController({
  audioModule = null,
  recordingOptions = null,
  now = () => Date.now(),
  onEvent = null,
} = {}) {
  const module = resolveAudioModule(audioModule);
  let state = RECORDER_STATES.IDLE;
  let recorder = null;
  let startedAt = null;
  let pausedAt = null;
  let pausedTotalMs = 0;
  let userPaused = false;
  let interrupted = false;
  let background = false;
  let currentFileName = null;
  let lastResult = null;
  let lastError = null;

  function emit(type, data = {}) {
    const event = { type, ...data, at: now() };
    if (typeof onEvent === 'function') {
      try {
        onEvent(event);
      } catch (_) {
        // UI listeners must never break recording.
      }
    }
    return event;
  }

  function computeDurationMs() {
    if (!startedAt) return 0;
    const end = state === RECORDER_STATES.PAUSED && pausedAt ? pausedAt : now();
    return Math.max(0, end - startedAt - pausedTotalMs);
  }

  function getState() {
    return {
      state,
      startedAt,
      pausedAt,
      pausedTotalMs,
      background,
      interrupted,
      userPaused,
      fileName: currentFileName,
      uri: recorder?.uri || lastResult?.uri || null,
      durationMs: computeDurationMs(),
      lastError,
    };
  }

  async function configureAudioMode() {
    if (typeof module?.setAudioModeAsync !== 'function') return;
    try {
      await module.setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: true,
        interruptionMode: 'doNotMix',
      });
    } catch (_) {
      // Audio mode is best-effort; recording still attempts to start.
    }
  }

  async function startRecording({ meetingId = null, fileName = null } = {}) {
    if (state === RECORDER_STATES.RECORDING || state === RECORDER_STATES.PAUSED) {
      throw recorderError('Un enregistrement est déjà en cours.', 'RECORDING_ALREADY_ACTIVE', 409);
    }
    state = RECORDER_STATES.REQUESTING;
    emit('permission_requested', { meetingId });
    const permission = await requestMicrophonePermission({ audioModule: module });
    if (!permission.granted) {
      state = RECORDER_STATES.ERROR;
      lastError = permission.error || 'MICROPHONE_PERMISSION_DENIED';
      emit('permission_denied', { permission });
      throw recorderError('Permission microphone refusée.', 'MICROPHONE_PERMISSION_DENIED', 403, { permission });
    }
    const RecorderClass = resolveRecorderClass(module);
    if (!RecorderClass) {
      state = RECORDER_STATES.ERROR;
      lastError = 'AUDIO_MODULE_UNAVAILABLE';
      throw recorderError('Module audio indisponible.', 'AUDIO_MODULE_UNAVAILABLE', 503);
    }

    await configureAudioMode();
    const presetOptions = recordingOptions || module.RecordingPresets?.HIGH_QUALITY || {};
    const options = buildPlatformRecordingOptions(presetOptions);
    recorder = new RecorderClass(options);
    if (typeof recorder.prepareToRecordAsync === 'function') await recorder.prepareToRecordAsync();
    recorder.record();

    startedAt = now();
    pausedAt = null;
    pausedTotalMs = 0;
    userPaused = false;
    interrupted = false;
    currentFileName = fileName ? String(fileName).slice(0, 200) : null;
    lastResult = null;
    lastError = null;
    state = RECORDER_STATES.RECORDING;
    emit('recording_started', { meetingId, fileName: currentFileName });
    return getState();
  }

  function pauseRecording({ reason = 'user' } = {}) {
    if (state !== RECORDER_STATES.RECORDING) {
      throw recorderError('Aucun enregistrement actif à mettre en pause.', 'RECORDING_NOT_ACTIVE', 409);
    }
    if (typeof recorder?.pause === 'function') recorder.pause();
    pausedAt = now();
    state = RECORDER_STATES.PAUSED;
    if (reason === 'user') userPaused = true;
    if (reason === 'incoming_call' || reason === 'interruption') interrupted = true;
    emit('recording_paused', { reason });
    return getState();
  }

  function resumeRecording({ reason = 'user' } = {}) {
    if (state !== RECORDER_STATES.PAUSED) {
      throw recorderError('Aucun enregistrement en pause à reprendre.', 'RECORDING_NOT_PAUSED', 409);
    }
    if (typeof recorder?.record === 'function') recorder.record();
    if (pausedAt) pausedTotalMs += Math.max(0, now() - pausedAt);
    pausedAt = null;
    state = RECORDER_STATES.RECORDING;
    if (reason === 'user') userPaused = false;
    if (reason === 'interruption_end') interrupted = false;
    emit('recording_resumed', { reason });
    return getState();
  }

  async function stopRecording({ reason = 'user' } = {}) {
    if (state !== RECORDER_STATES.RECORDING && state !== RECORDER_STATES.PAUSED) {
      throw recorderError('Aucun enregistrement actif à arrêter.', 'RECORDING_NOT_ACTIVE', 409);
    }
    const durationMs = computeDurationMs();
    if (typeof recorder?.stop === 'function') await recorder.stop();
    const recorderStatus = typeof recorder?.getStatus === 'function' ? recorder.getStatus() : null;
    const uri = recorder?.uri || recorderStatus?.url || null;
    const stoppedAt = now();
    state = RECORDER_STATES.STOPPED;
    lastResult = {
      uri,
      durationMs,
      startedAt,
      stoppedAt,
      reason,
      fileName: currentFileName,
    };
    emit('recording_stopped', { reason, uri, durationMs });
    return { ...getState(), ...lastResult };
  }

  // Incoming phone call / system interruption: pause automatically, resume when it ends.
  function handleInterruption({ type = 'incoming_call' } = {}) {
    if (type === 'interruption_end' || type === 'call_ended') {
      if (state === RECORDER_STATES.PAUSED && interrupted && !userPaused) {
        resumeRecording({ reason: 'interruption_end' });
        return { handled: true, action: 'resumed', ...getState() };
      }
      return { handled: false, action: 'none', ...getState() };
    }
    if (state === RECORDER_STATES.RECORDING) {
      pauseRecording({ reason: type === 'incoming_call' ? 'incoming_call' : 'interruption' });
      return { handled: true, action: 'paused', ...getState() };
    }
    return { handled: false, action: 'none', ...getState() };
  }

  async function handleLowBattery({ level, threshold = 0.1 } = {}) {
    const numeric = Number(level);
    if (!Number.isFinite(numeric)) {
      throw recorderError('Niveau de batterie invalide.', 'INVALID_BATTERY_LEVEL', 400);
    }
    if (numeric <= threshold && (state === RECORDER_STATES.RECORDING || state === RECORDER_STATES.PAUSED)) {
      const result = await stopRecording({ reason: 'low_battery' });
      return { handled: true, action: 'stopped', reason: 'low_battery', ...result };
    }
    return { handled: false, action: 'none', ...getState() };
  }

  function handleAppBackground({ isBackground = true } = {}) {
    background = Boolean(isBackground);
    const recordingActive = state === RECORDER_STATES.RECORDING || state === RECORDER_STATES.PAUSED;
    emit(background ? 'app_background' : 'app_foreground', { recordingActive });
    return { handled: true, background, recordingActive, ...getState() };
  }

  function reset() {
    recorder = null;
    state = RECORDER_STATES.IDLE;
    startedAt = null;
    pausedAt = null;
    pausedTotalMs = 0;
    userPaused = false;
    interrupted = false;
    background = false;
    currentFileName = null;
    lastResult = null;
    lastError = null;
  }

  return {
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    handleInterruption,
    handleLowBattery,
    handleAppBackground,
    getState,
    reset,
  };
}

let defaultController = null;

function getDefaultController() {
  if (!defaultController) defaultController = createRecorderController();
  return defaultController;
}

export function startRecording(options) {
  return getDefaultController().startRecording(options);
}

export function pauseRecording(options) {
  return getDefaultController().pauseRecording(options);
}

export function resumeRecording(options) {
  return getDefaultController().resumeRecording(options);
}

export function stopRecording(options) {
  return getDefaultController().stopRecording(options);
}

export function handleInterruption(options) {
  return getDefaultController().handleInterruption(options);
}

export function handleLowBattery(options) {
  return getDefaultController().handleLowBattery(options);
}

export function handleAppBackground(options) {
  return getDefaultController().handleAppBackground(options);
}

export function getRecorderState() {
  return getDefaultController().getState();
}

export function resetRecorder() {
  if (defaultController) defaultController.reset();
  defaultController = null;
}

export { requestMicrophonePermission };
