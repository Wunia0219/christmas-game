const documents = { test: 'control', production: 'production' };
export const productionWorkerOrigin = 'https://ds-xmas-activity-production.nini900219.workers.dev';

export function netlifyRedirects(mode, origin) {
  if (mode === 'production') origin ??= productionWorkerOrigin;
  if (mode === 'cloud' || (!origin && mode !== 'production')) return '';
  if (new URL(origin).href !== productionWorkerOrigin + '/') throw Error('Netlify requires the production activity Worker');
  return '/api/* ' + productionWorkerOrigin + '/api/:splat 200!\n';
}

export function activityDocument(environment) {
  if (!Object.hasOwn(documents, environment)) throw Error('Invalid activity environment');
  return documents[environment];
}
