const documents = { test: 'control', production: 'production' };

export function activityDocument(environment) {
  if (!Object.hasOwn(documents, environment)) throw Error('Invalid activity environment');
  return documents[environment];
}
