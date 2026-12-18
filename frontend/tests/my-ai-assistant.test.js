const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

function read(relativePath) {
  return fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

test('My AI Assistant — mobile navigation, drawer entries, API and notification routing', () => {
  const navigatorSource = read('navigation/AppNavigator.js');
  const homeSource = read('screens/HomeScreen.js');
  const proHomeSource = read('screens/ProHomeScreen.js');
  const apiSource = read('services/api.js');
  const notificationSource = read('context/NotificationContext.js');
  const screenSource = read('screens/MyAIAssistantScreen.js');

  assert.match(navigatorSource, /import MyAIAssistantScreen\s+from "\.\.\/screens\/MyAIAssistantScreen"/);
  assert.match(navigatorSource, /<RootStack\.Screen name="MyAIAssistant"\s+component=\{MyAIAssistantScreen\}/);
  assert.match(homeSource, /key: 'my-ai-assistant'/);
  assert.match(homeSource, /openScreenFromDrawer\(isGuest \? 'Login' : 'MyAIAssistant'\)/);
  assert.match(proHomeSource, /key: 'personal-ai'/);
  assert.match(proHomeSource, /openScreenFromDrawer\('MyAIAssistant'\)/);
  assert.match(notificationSource, /navigate\('MyAIAssistant', \{ initialSection: personalSection \}\)/);
  for (const helper of [
    'getPersonalAssistantDashboard', 'updatePersonalPrivacy', 'generatePersonalBrief',
    'generatePersonalReflection', 'preparePersonalMeeting', 'generatePersonalMeetingReport',
    'createPersonalLiveInsights', 'createPersonalMemory', 'searchPersonalAI',
    'decidePersonalSuggestion', 'generatePersonalCoach', 'deletePersonalData',
    'startPersonalRecording', 'getPersonalRecordingUploadUrl', 'completePersonalRecording',
    'getPersonalRecordingStatus',
  ]) {
    assert.match(apiSource, new RegExp(`export const ${helper}\\b`), helper);
  }
  for (const section of ['today', 'meetings', 'actions', 'reports', 'memory', 'coach']) {
    assert.ok(screenSource.includes(`key: '${section}'`), section);
  }
  for (const component of ['AIScreenShell', 'AICard', 'AIButton', 'AIPill', 'AIStat', 'AINotice', 'AIInput']) {
    assert.ok(screenSource.includes(component), component);
  }
  assert.match(screenSource, /Aucune action externe automatique|No automatic external action|No external action without your approval/);
  // Personal microphone recording uses the existing meetingAudio recorder and secure upload.
  assert.match(screenSource, /useMeetingRecorder/);
  assert.match(screenSource, /startPersonalRecording/);
  assert.match(screenSource, /consentGranted,/);
  assert.match(screenSource, /autoStartRecording/);
  assert.match(screenSource, /recordingPrompt/);
  assert.match(screenSource, /fromNotification/);
  assert.match(screenSource, /setRecordConsent\(true\)/);
  // Permission pills save immediately and the local meeting-start prompt starts recording in one tap.
  assert.match(screenSource, /savePrivacy\(undefined, \{ \.\.\.current, \[key\]: !current\[key\] \}\)/);
  const notificationsSource = read('services/personalMeetingNotifications.js');
  assert.match(notificationsSource, /personal_meeting_recording_local/);
  assert.match(notificationsSource, /personal_meeting_recording/);
  assert.match(notificationsSource, /scheduleNotificationAsync/);
  assert.match(notificationsSource, /autoStartRecording: true/);
  const agendaSource = read('screens/MyAgendaScreen.js');
  assert.match(agendaSource, /syncPersonalMeetingNotifications/);
  const contextSource = read('context/NotificationContext.js');
  assert.match(contextSource, /autoStartRecording: invite/);
  assert.match(contextSource, /recordingPrompt: invite/);
  assert.match(screenSource, /endpointBase: '\/ai\/me\/meetings'/);
  assert.match(screenSource, /getPersonalRecordingStatus/);
  assert.match(screenSource, /recordConsent/);
  // Accepting consent starts recording, then recording stops by itself and text + report are automatic.
  assert.match(screenSource, /handleRecordConsentToggle/);
  assert.match(screenSource, /scheduleAutoStop/);
  assert.match(screenSource, /reason: options\.reason \|\| 'user'/);
  assert.match(screenSource, /allowMeetingListening: true, allowAiAnalysis: true/);
  const uploadSource = read('features/meetingAudio/audioUploadService.js');
  assert.match(uploadSource, /endpointBase = '\/meetings'/);
  assert.match(uploadSource, /\$\{basePath\}\/\$\{encodeURIComponent\(meetingId\)\}\/recordings\/upload-url/);
  assert.match(uploadSource, /\$\{basePath\}\/\$\{encodeURIComponent\(meetingId\)\}\/recordings\/\$\{encodeURIComponent\(recordingId\)\}\/complete/);
  assert.doesNotThrow(() => babel.parseSync(screenSource, {
    sourceType: 'module',
    configFile: false,
    babelrc: false,
    parserOpts: { plugins: ['jsx'] },
  }));
});
