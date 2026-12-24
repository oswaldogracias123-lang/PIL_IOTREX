/** Texts of the AI Agents tab. Hindi and Marathi are in hi.ts and mr.ts. */
export const agentsText = {
  title: 'AI Farm Agents', subtitle: 'IOTREX Core sends work to the right agents, settles disagreements and gives you one plan. Nothing is added until you approve it.',
  questionPlaceholder: 'Ask something, or leave empty for a full farm check', run: 'Run Farm Check', stop: 'Stop',
  needFarm: 'Register a farm with at least one zone to use the AI agents.', needLogin: 'Log in to use the AI agents.', login: 'Log in',
  privacy: 'Your name, ID details, farm name and location are not sent to the AI. Crop, watering, money and weather figures are.',
  savedRun: 'Saved run from {{time}}', working: 'Working', waiting: 'Waiting',
  stagePlanning: 'Planning the work', stageWorking: 'Agents are working', stageReviewing: 'Comparing the findings', stageDone: 'Report ready', stageStopped: 'Stopped', stagePartial: 'Finished without a combined plan',
  partialTitle: 'Advice from each agent', partialNote: 'IOTREX Core could not combine the findings, so agents may contradict each other. Compare them yourself, or run the check again.',
  followUp: 'Asked {{agent}} again:', notChecked: '{{agent}} could not finish, so this part was not checked.',
  approve: 'Approve', approved: 'Added', minutes: '{{count}} minutes', conflicts: 'Conflicts settled', missing: 'Missing information',
  disclaimer: 'AI guidance can be wrong. Check the field before you act, and ask an agronomist before using chemicals.',
  names: { weather: 'Weather Agent', crop_case: 'Crop Case Agent', water: 'Water Agent', finance: 'Finance Agent' },
  risk: { low: 'Low risk', medium: 'Medium risk', high: 'High risk', unknown: 'Not enough data' },
  safety: { RAIN_EXPECTED: 'Watering blocked: heavy rain is forecast for that day.', ALREADY_SCHEDULED: 'Not added: watering is already scheduled for that day.', INCOMPLETE: 'Cannot be added: zone, date or details are missing.' },
  errors: {
    AGENTS_NOT_CONFIGURED: 'The AI agents are not set up yet. Add GEMINI_API_KEY to server/.env and restart the server.', QUOTA_EXCEEDED: 'The Gemini limit is used up. Try again later.',
    DAILY_LIMIT: 'The daily number of farm checks is used up.', RUN_IN_PROGRESS: 'A farm check is already running for this account.', INVALID_TOKEN: 'Your login has expired. Log in again.',
  },
  trace: {
    title: 'Tokens & Latency', subtitle: '{{model}} · {{count}} model calls', input: 'Input tokens', output: 'Output tokens', thinking: 'Thinking tokens', total: 'Total tokens', latency: 'Total time',
    agent: 'Agent', calls: 'Calls', modelTime: 'Model time', timeline: 'Timeline of model calls for each agent',
    note: 'Token counts come from Gemini. Agents work at the same time, so the total time is not the sum of their model times.', retries: 'Gemini was busy: {{count}} retries, {{time}} waiting.',
  },
};
