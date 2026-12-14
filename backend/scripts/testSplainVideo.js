require('dotenv').config();

const { createExplainer } = require('../services/splainExplainerService');

// Synthetic example only: no project code, no customer data.
const SYNTHETIC_CODE_EXAMPLE = `function sumEvenNumbers(values) {
  return values
    .filter((value) => value % 2 === 0)
    .reduce((total, value) => total + value, 0);
}

console.log(sumEvenNumbers([1, 2, 3, 4])); // 6`;

const QUESTION = [
  'Explique ce court exemple de code, ligne par ligne :',
  '',
  '```js',
  SYNTHETIC_CODE_EXAMPLE,
  '```',
].join('\n');

async function main() {
  if (!String(process.env.SPLAIN_API_KEY || '').trim()) {
    console.error('SPLAIN_API_KEY is not set. Add it to backend/.env, then run this script again.');
    process.exitCode = 1;
    return;
  }

  console.log('Sending one Splain test call with a synthetic code example.');
  const explainer = await createExplainer({
    question: QUESTION,
    language: 'fr',
    length: 0.5,
    depth: 'beginner',
  });

  console.log(`Splain answered. id=${explainer?.id || 'unknown'} status=${explainer?.status || 'unknown'}`);
  if (explainer?.url) console.log(`Video page: ${explainer.url}`);
  if (explainer?.status === 'failed') {
    console.error(`Generation failed: ${explainer.error || 'unknown error'}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  const detail = [error.code, error.status].filter(Boolean).join(' ');
  console.error(`Splain test call failed${detail ? ` (${detail})` : ''}: ${error.message}`);
  process.exitCode = 1;
});
