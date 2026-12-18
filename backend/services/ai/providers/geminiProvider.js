const { buildChatRequest, buildTranscriptionRequest, disabledProviderExecution } = require('./providerUtils');

module.exports = {
  name: 'gemini',
  defaultModel: 'gemini-1.5-flash',
  capabilities: ['chat', 'transcription', 'embeddings'],
  isConfigured(env = process.env) {
    return Boolean(String(env.GEMINI_API_KEY || env.GOOGLE_AI_API_KEY || '').trim());
  },
  createRequest({ task, input, config }) {
    if (task === 'transcription') return buildTranscriptionRequest(this.name, this.defaultModel, task, input, config);
    return buildChatRequest(this.name, this.defaultModel, task, input, config);
  },
  async execute() {
    return disabledProviderExecution(this.name);
  },
};
