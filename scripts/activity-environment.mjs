const documents = { test: 'control', production: 'production' };
export const productionWorkerOrigin = 'https://ds-xmas-activity-production.nini900219.workers.dev';

export function activityDocument(environment) {
  if (!Object.hasOwn(documents, environment)) throw Error('Invalid activity environment');
  return documents[environment];
}
