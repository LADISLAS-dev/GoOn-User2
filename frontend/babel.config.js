module.exports = function (api) {
  const production = api.env('production');
  const releaseBundle = api.caller((caller) => caller?.isDev === false);
  return {
    presets: ['babel-preset-expo'],
    plugins: production || releaseBundle ? [require.resolve('babel-plugin-transform-remove-console')] : [],
  };
};
