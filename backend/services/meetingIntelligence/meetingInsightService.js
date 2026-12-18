const {
  countWords,
  normalizeArray,
  normalizeNow,
  round,
  safeText,
} = require('./utils');

const DEFAULT_SPEAKING_RATE = 150; // words per minute

function estimateDurationSec(preprocessing, segments) {
  const maxEnd = segments.reduce((max, segment) => Math.max(max, Number(segment.endTime) || 0), 0);
  if (maxEnd > 0) return round(maxEnd, 1);
  const words = countWords(preprocessing.cleanedText || '');
  return round((words / DEFAULT_SPEAKING_RATE) * 60, 1);
}

function computeParticipationLevel(speakingTime) {
  if (!speakingTime.length) return 'faible';
  if (speakingTime.length === 1) {
    return speakingTime[0].talkTimeSec > 30 ? 'faible' : 'faible';
  }
  const dominant = Math.max(...speakingTime.map((item) => Number(item.percentage) || 0));
  if (speakingTime.length >= 3 && dominant <= 60) return 'élevée';
  if (dominant <= 75) return 'moyenne';
  return 'faible';
}

function buildInsights({
  preprocessing = {},
  understanding = {},
  actions = [],
  decisions = [],
  risks = [],
  opportunities = [],
  now = new Date(),
} = {}) {
  const at = normalizeNow(now);
  const segments = normalizeArray(preprocessing.segments);
  const durationSec = estimateDurationSec(preprocessing, segments);
  const totalWords = countWords(preprocessing.cleanedText || '');
  const speakerMap = new Map();

  for (const segment of segments) {
    const key = segment.speakerId || segment.speakerName || 'Intervenant';
    const duration = Math.max(0, (Number(segment.endTime) || 0) - (Number(segment.startTime) || 0));
    const words = countWords(segment.text || '');
    const current = speakerMap.get(key) || {
      speakerId: segment.speakerId || '',
      speakerName: segment.speakerName || segment.speakerId || 'Intervenant',
      talkTimeSec: 0,
      wordCount: 0,
      segments: 0,
    };
    current.talkTimeSec += duration;
    current.wordCount += words;
    current.segments += 1;
    speakerMap.set(key, current);
  }

  // When timestamps are unavailable (or zero), distribute time proportionally to word counts.
  let speakingTime = [...speakerMap.values()];
  const totalMeasured = speakingTime.reduce((sum, item) => sum + item.talkTimeSec, 0);
  if (speakingTime.length && (totalMeasured <= 0 || Math.abs(totalMeasured - durationSec) > Math.max(5, durationSec * 0.05))) {
    const totalSpeakerWords = speakingTime.reduce((sum, item) => sum + item.wordCount, 0) || totalWords || 1;
    speakingTime = speakingTime.map((item) => ({
      ...item,
      talkTimeSec: item.wordCount
        ? (item.wordCount / totalSpeakerWords) * (durationSec || (totalWords / DEFAULT_SPEAKING_RATE) * 60)
        : 0,
    }));
  }
  const talkTotal = speakingTime.reduce((sum, item) => sum + item.talkTimeSec, 0) || 1;
  speakingTime = speakingTime
    .map((item) => {
      const minutes = durationSec > 0 ? (item.wordCount / (durationSec / 60)) : null;
      return {
        speakerId: safeText(item.speakerId, 80),
        speakerName: safeText(item.speakerName, 120),
        talkTimeSec: round(item.talkTimeSec, 1),
        talkTimeMinutes: round(item.talkTimeSec / 60, 2),
        percentage: round((item.talkTimeSec / talkTotal) * 100, 1),
        wordCount: item.wordCount,
        segments: item.segments,
        speakingRateWpm: durationSec > 0 ? round(minutes, 1) : round(item.wordCount / Math.max(talkTotal / 60, 0.01), 1),
      };
    })
    .sort((a, b) => b.talkTimeSec - a.talkTimeSec);

  const speakingRateWpm = durationSec > 0
    ? round(totalWords / (durationSec / 60), 1)
    : (durationSec > 0 ? round(totalWords / (durationSec / 60), 1) : null);
  const participationLevel = computeParticipationLevel(speakingTime);
  const topics = normalizeArray(preprocessing.topics).map((topic) => ({
    topicId: topic.topicId,
    title: safeText(topic.title, 160),
    keywords: normalizeArray(topic.keywords).slice(0, 6),
    startTime: topic.startTime,
    endTime: topic.endTime,
    segmentCount: topic.segmentCount,
  }));

  const decisionsCount = normalizeArray(decisions).length;
  const actionsCount = normalizeArray(actions).length;
  const risksCount = normalizeArray(risks).length;
  const opportunitiesCount = normalizeArray(opportunities).length;
  const ownedActions = normalizeArray(actions).filter((action) => action.owner).length;
  const highRisks = normalizeArray(risks).filter((risk) => ['high', 'critical'].includes(risk.severity)).length;

  // Score out of 100.
  let score = 35;
  score += Math.min(15, decisionsCount * 8);
  score += Math.min(15, actionsCount * 5);
  if (ownedActions && actionsCount) score += Math.round((ownedActions / actionsCount) * 10);
  if (understanding.objective) score += 5;
  if (understanding.outcome) score += 5;
  if (understanding.sentiment === 'positive') score += 8;
  else if (understanding.sentiment === 'negative') score -= 5;
  if (participationLevel === 'élevée') score += 12;
  else if (participationLevel === 'moyenne') score += 6;
  score -= Math.min(12, highRisks * 6);
  if (topics.length >= 2) score += 4;
  const meetingScore = Math.max(0, Math.min(100, Math.round(score)));

  return {
    durationSec,
    totalWords,
    speakingRateWpm: speakingRateWpm === null || !Number.isFinite(speakingRateWpm) ? null : speakingRateWpm,
    speakingTime,
    participation: {
      participantCount: speakingTime.length,
      level: participationLevel,
      dominantSpeakerShare: speakingTime.length ? speakingTime[0].percentage : 0,
    },
    participationLevel,
    topics,
    decisionsCount,
    actionsCount,
    risksCount,
    opportunitiesCount,
    meetingScore,
    generatedAt: at.toISOString(),
  };
}

function normalizeInsights(aiValue = {}, fallback = {}) {
  // Metrics are computed deterministically; AI can only refine the score slightly if valid.
  const source = aiValue && typeof aiValue === 'object' && !Array.isArray(aiValue) ? aiValue : {};
  const aiScore = Number(source.meetingScore);
  const meetingScore = Number.isFinite(aiScore)
    ? Math.max(0, Math.min(100, Math.round((aiScore + (fallback.meetingScore ?? 50)) / 2)))
    : (fallback.meetingScore ?? 0);
  return {
    ...fallback,
    meetingScore,
    aiComment: safeText(source.comment || source.analysis || '', 500),
  };
}

module.exports = {
  buildInsights,
  normalizeInsights,
  computeParticipationLevel,
};
