const { buildChatRequest, disabledProviderExecution } = require('./providerUtils');

module.exports = {
  name: 'deepseek',
  defaultModel: 'deepseek-chat',
  capabilities: ['chat'],
  isConfigured(env = process.env) {
    return Boolean(String(env.DEEPSEEK_API_KEY || '').trim());
  },
  createRequest({ task, input, config }) {
    return buildChatRequest(this.name, this.defaultModel, task, input, config);
  },
  async execute() {
    return disabledProviderExecution(this.name);
  },
};
