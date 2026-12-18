const { buildChatRequest, buildTranscriptionRequest, disabledProviderExecution } = require('./providerUtils');

module.exports = {
  name: 'local',
  defaultModel: 'llama3.1:8b',
  capabilities: ['chat', 'transcription'],
  isConfigured(env = process.env) {
    return Boolean(String(env.OLLAMA_BASE_URL || env.LOCAL_AI_BASE_URL || '').trim());
  },
  createRequest({ task, input, config }) {
    if (task === 'transcription') return buildTranscriptionRequest(this.name, this.defaultModel, task, input, config);
    return buildChatRequest(this.name, this.defaultModel, task, input, config);
  },
  async execute() {
    return disabledProviderExecution(this.name);
  },
};
