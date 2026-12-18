module.exports = {
  openai: require('./openaiWhisperProvider'),
  google: require('./googleSTTProvider'),
  deepgram: require('./deepgramProvider'),
};
