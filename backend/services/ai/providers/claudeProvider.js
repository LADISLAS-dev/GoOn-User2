const { buildChatRequest, disabledProviderExecution } = require('./providerUtils');

module.exports = {
  name: 'claude',
  defaultModel: 'claude-3-5-sonnet',
  capabilities: ['chat'],
  isConfigured(env = process.env) {
    return Boolean(String(env.ANTHROPIC_API_KEY || '').trim());
  },
  createRequest({ task, input, config }) {
    return buildChatRequest(this.name, this.defaultModel, task, input, config);
  },
  async execute() {
    return disabledProviderExecution(this.name);
  },
};
