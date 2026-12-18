module.exports = {
  openai: require('./openaiProvider'),
  gemini: require('./geminiProvider'),
  claude: require('./claudeProvider'),
  deepseek: require('./deepseekProvider'),
  local: require('./localProvider'),
};
