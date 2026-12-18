import { useCallback, useEffect, useRef, useState } from 'react';
import { createRecorderController } from '../recorderService';
import { uploadRecording } from '../audioUploadService';

export function useMeetingRecorder({ audioModule = null, onEvent = null } = {}) {
  const controllerRef = useRef(null);
  if (!controllerRef.current) {
    controllerRef.current = createRecorderController({ audioModule, onEvent });
  }
  const [recorderState, setRecorderState] = useState(() => controllerRef.current.getState());

  const sync = useCallback(() => {
    setRecorderState(controllerRef.current.getState());
  }, []);

  const startRecording = useCallback(async (options) => {
    const result = await controllerRef.current.startRecording(options);
    sync();
    return result;
  }, [sync]);

  const pauseRecording = useCallback((options) => {
    const result = controllerRef.current.pauseRecording(options);
    sync();
    return result;
  }, [sync]);

  const resumeRecording = useCallback((options) => {
    const result = controllerRef.current.resumeRecording(options);
    sync();
    return result;
  }, [sync]);

  const stopRecording = useCallback(async (options) => {
    const result = await controllerRef.current.stopRecording(options);
    sync();
    return result;
  }, [sync]);

  const handleInterruption = useCallback((options) => {
    const result = controllerRef.current.handleInterruption(options);
    sync();
    return result;
  }, [sync]);

  const handleLowBattery = useCallback(async (options) => {
    const result = await controllerRef.current.handleLowBattery(options);
    sync();
    return result;
  }, [sync]);

  const handleAppBackground = useCallback((options) => {
    const result = controllerRef.current.handleAppBackground(options);
    sync();
    return result;
  }, [sync]);

  const upload = useCallback(async (options = {}) => {
    const current = controllerRef.current.getState();
    const fileUri = options.fileUri || current.uri;
    return uploadRecording({ ...options, fileUri });
  }, []);

  useEffect(() => () => {
    const controller = controllerRef.current;
    if (!controller) return;
    const current = controller.getState();
    if (current.state === 'recording' || current.state === 'paused') {
      controller.stopRecording({ reason: 'unmount' }).catch(() => {});
    }
  }, []);

  return {
    recorderState,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    uploadRecording: upload,
    handleInterruption,
    handleLowBattery,
    handleAppBackground,
    getState: () => controllerRef.current.getState(),
  };
}

export default useMeetingRecorder;
