function resolveAudioModule(audioModule) {
  if (audioModule) return audioModule;
  try {
    // eslint-disable-next-line global-require
    return require('expo-audio');
  } catch (_) {
    return null;
  }
}

export async function requestMicrophonePermission({ audioModule = null } = {}) {
  const module = resolveAudioModule(audioModule);
  if (!module || typeof module.requestRecordingPermissionsAsync !== 'function') {
    return {
      granted: false,
      status: 'unavailable',
      canAskAgain: false,
      error: 'MICROPHONE_UNAVAILABLE',
    };
  }
  try {
    const result = await module.requestRecordingPermissionsAsync();
    const granted = Boolean(result?.granted);
    return {
      granted,
      status: result?.status || (granted ? 'granted' : 'denied'),
      canAskAgain: result?.canAskAgain !== false,
      expires: result?.expires || null,
    };
  } catch (_) {
    return {
      granted: false,
      status: 'denied',
      canAskAgain: true,
      error: 'MICROPHONE_PERMISSION_ERROR',
    };
  }
}

export async function getMicrophonePermission({ audioModule = null } = {}) {
  const module = resolveAudioModule(audioModule);
  if (!module || typeof module.getRecordingPermissionsAsync !== 'function') {
    return {
      granted: false,
      status: 'unavailable',
      canAskAgain: false,
      error: 'MICROPHONE_UNAVAILABLE',
    };
  }
  try {
    const result = await module.getRecordingPermissionsAsync();
    const granted = Boolean(result?.granted);
    return {
      granted,
      status: result?.status || (granted ? 'granted' : 'denied'),
      canAskAgain: result?.canAskAgain !== false,
      expires: result?.expires || null,
    };
  } catch (_) {
    return {
      granted: false,
      status: 'denied',
      canAskAgain: true,
      error: 'MICROPHONE_PERMISSION_ERROR',
    };
  }
}

export function permissionDeniedMessage(permission = {}) {
  if (permission?.status === 'unavailable') {
    return 'Le microphone n’est pas disponible sur cet appareil.';
  }
  if (permission?.canAskAgain === false) {
    return 'Le microphone est bloqué. Autorisez-le dans les réglages de l’appareil.';
  }
  return 'L’accès au microphone est requis pour enregistrer la réunion.';
}
