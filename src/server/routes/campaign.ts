import { Hono, type Context } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import {
  CAMPAIGN_DAYS,
  DAILY_KILL_QUOTA,
  INITIAL_AMMO,
  OXYGEN_ATTACK_PENALTY,
  OXYGEN_SECONDS,
  type CampaignFailure,
  type CampaignSnapshot,
  type CampaignSuccess,
} from '../../shared/campaign';

type StoredCampaign = {
  startDate: string;
  date: string;
  quota: number;
  quotaRemaining: number;
  ammoRemaining: number;
  oxygenRemaining: number;
  oxygenUpdatedAt: number;
  expeditionActive: boolean;
  dayClosed: boolean;
  pendingHits: number;
  totalKills: number;
  totalShots: number;
  streak: number;
  totalWins: number;
  lastWinDate: string | null;
};

class CampaignError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 409 | 410
  ) {
    super(message);
  }
}

const campaignApi = new Hono();

function isStoredCampaign(value: unknown): value is StoredCampaign {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'startDate' in value &&
    typeof value.startDate === 'string' &&
    'date' in value &&
    typeof value.date === 'string' &&
    'quota' in value &&
    typeof value.quota === 'number' &&
    'quotaRemaining' in value &&
    typeof value.quotaRemaining === 'number' &&
    'ammoRemaining' in value &&
    typeof value.ammoRemaining === 'number' &&
    'oxygenRemaining' in value &&
    typeof value.oxygenRemaining === 'number' &&
    'oxygenUpdatedAt' in value &&
    typeof value.oxygenUpdatedAt === 'number' &&
    'expeditionActive' in value &&
    typeof value.expeditionActive === 'boolean' &&
    'dayClosed' in value &&
    typeof value.dayClosed === 'boolean' &&
    'pendingHits' in value &&
    typeof value.pendingHits === 'number' &&
    'totalKills' in value &&
    typeof value.totalKills === 'number' &&
    'totalShots' in value &&
    typeof value.totalShots === 'number' &&
    'streak' in value &&
    typeof value.streak === 'number' &&
    'totalWins' in value &&
    typeof value.totalWins === 'number' &&
    'lastWinDate' in value &&
    (typeof value.lastWinDate === 'string' || value.lastWinDate === null)
  );
}

function dateNumber(date: string): number {
  const timestamp = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp)) throw new Error('Stored campaign date is invalid.');
  return Math.floor(timestamp / 86_400_000);
}

function createCampaign(date: string, now: number): StoredCampaign {
  return {
    startDate: date,
    date,
    quota: DAILY_KILL_QUOTA,
    quotaRemaining: DAILY_KILL_QUOTA,
    ammoRemaining: INITIAL_AMMO,
    oxygenRemaining: OXYGEN_SECONDS,
    oxygenUpdatedAt: now,
    expeditionActive: false,
    dayClosed: false,
    pendingHits: 0,
    totalKills: 0,
    totalShots: 0,
    streak: 0,
    totalWins: 0,
    lastWinDate: null,
  };
}

async function getUsername(): Promise<string> {
  const username = await reddit.getCurrentUsername();
  if (!username || !/^[A-Za-z0-9_-]{1,24}$/.test(username)) {
    throw new CampaignError('Sign in to Reddit to save campaign progress.', 401);
  }
  return username.toLowerCase();
}

function storageKey(username: string): string {
  return `zombified2031:campaign:v2:${username}`;
}

async function loadCampaign(
  username: string,
  now: number
): Promise<{ state: StoredCampaign; forcedReturn: boolean }> {
  const key = storageKey(username);
  const stored = await redis.get(key);
  const today = new Date(now).toISOString().slice(0, 10);
  let state: StoredCampaign;
  if (!stored) {
    state = createCampaign(today, now);
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(stored);
    } catch (error) {
      console.error(`Campaign state for ${username} is not valid JSON:`, error);
      throw new Error('Saved campaign data could not be read.', { cause: error });
    }
    if (!isStoredCampaign(parsed)) {
      throw new Error('Saved campaign data has an invalid shape.');
    }
    state = parsed;
  }

  let forcedReturn = false;
  const elapsedDays = dateNumber(today) - dateNumber(state.date);
  if (elapsedDays > 0) {
    const previousCampaignDay = dateNumber(state.date) - dateNumber(state.startDate) + 1;
    const newCampaignDays = Math.min(
      elapsedDays,
      Math.max(0, CAMPAIGN_DAYS - previousCampaignDay)
    );
    state.quota += newCampaignDays * DAILY_KILL_QUOTA;
    state.quotaRemaining += newCampaignDays * DAILY_KILL_QUOTA;
    state.date = today;
    state.expeditionActive = false;
    state.dayClosed = false;
    state.oxygenRemaining = OXYGEN_SECONDS;
    state.oxygenUpdatedAt = now;
    state.pendingHits = 0;
  } else if (state.expeditionActive) {
    const elapsedSeconds = Math.max(0, (now - state.oxygenUpdatedAt) / 1000);
    state.oxygenRemaining = Math.max(0, state.oxygenRemaining - elapsedSeconds);
    state.oxygenUpdatedAt = now;
    if (state.oxygenRemaining === 0) {
      state.expeditionActive = false;
      state.dayClosed = true;
      state.pendingHits = 0;
      forcedReturn = true;
    }
  }

  return { state, forcedReturn };
}

function toSnapshot(state: StoredCampaign, date: string): CampaignSnapshot {
  const campaignDay = Math.max(
    1,
    dateNumber(date) - dateNumber(state.startDate) + 1
  );
  return {
    date,
    campaignDay,
    campaignDaysRemaining: Math.max(0, CAMPAIGN_DAYS - campaignDay + 1),
    quota: state.quota,
    quotaRemaining: state.quotaRemaining,
    ammoRemaining: state.ammoRemaining,
    oxygenRemaining: Math.ceil(state.oxygenRemaining),
    expeditionActive: state.expeditionActive,
    dayClosed: state.dayClosed,
    totalKills: state.totalKills,
    totalShots: state.totalShots,
    streak: state.streak,
    totalWins: state.totalWins,
  };
}

async function saveAndRespond(
  c: Context,
  username: string,
  state: StoredCampaign,
  forcedReturn = false,
  now = Date.now()
) {
  await redis.set(storageKey(username), JSON.stringify(state));
  const today = new Date(now).toISOString().slice(0, 10);
  const body: CampaignSuccess = {
    status: 'ok',
    state: toSnapshot(state, today),
    ...(forcedReturn ? { forcedReturn: true } : {}),
  };
  return c.json<CampaignSuccess>(body);
}

campaignApi.onError((error, c) => {
  if (error instanceof CampaignError) {
    const body: CampaignFailure = { status: 'error', message: error.message };
    return c.json<CampaignFailure>(body, error.status);
  }
  console.error(`Campaign API error (${context.username ?? 'unknown user'}):`, error);
  const body: CampaignFailure = {
    status: 'error',
    message: 'Campaign progress could not be saved. Please try again.',
  };
  return c.json<CampaignFailure>(body, 500);
});

campaignApi.get('/', async (c) => {
  const username = await getUsername();
  const now = Date.now();
  const { state, forcedReturn } = await loadCampaign(username, now);
  return saveAndRespond(c, username, state, forcedReturn, now);
});

campaignApi.post('/start', async (c) => {
  const username = await getUsername();
  const now = Date.now();
  const { state } = await loadCampaign(username, now);
  const campaignDay = dateNumber(state.date) - dateNumber(state.startDate) + 1;
  if (campaignDay > CAMPAIGN_DAYS) {
    throw new CampaignError('Your two-year campaign is complete.', 410);
  }
  if (state.expeditionActive) {
    throw new CampaignError('An expedition is already active.', 409);
  }
  if (state.dayClosed) {
    throw new CampaignError('The camp is closed for today. Return tomorrow.', 409);
  }
  if (state.quotaRemaining === 0) {
    throw new CampaignError('Today’s kill quota is complete.', 409);
  }
  if (state.ammoRemaining === 0) {
    throw new CampaignError('You are out of ammunition.', 409);
  }
  state.expeditionActive = true;
  state.oxygenRemaining = OXYGEN_SECONDS;
  state.oxygenUpdatedAt = now;
  state.pendingHits = 0;
  return saveAndRespond(c, username, state, false, now);
});

campaignApi.post('/shot', async (c) => {
  const username = await getUsername();
  const now = Date.now();
  const { state, forcedReturn } = await loadCampaign(username, now);
  if (!state.expeditionActive || state.dayClosed) {
    throw new CampaignError('Start an expedition before firing.', 409);
  }
  if (state.quotaRemaining === 0) {
    throw new CampaignError('Return to the airlock; today’s quota is complete.', 409);
  }
  if (state.ammoRemaining === 0) {
    throw new CampaignError('You are out of ammunition.', 409);
  }
  state.ammoRemaining -= 1;
  state.totalShots += 1;
  state.pendingHits = Math.min(state.pendingHits + 1, 200);
  return saveAndRespond(c, username, state, forcedReturn, now);
});

campaignApi.post('/hit', async (c) => {
  const username = await getUsername();
  const now = Date.now();
  const { state, forcedReturn } = await loadCampaign(username, now);
  if (!state.expeditionActive || state.dayClosed) {
    throw new CampaignError('The expedition is no longer active.', 409);
  }
  if (state.pendingHits === 0 || state.quotaRemaining === 0) {
    throw new CampaignError('No valid shot is available for this hit.', 409);
  }
  state.pendingHits -= 1;
  state.quotaRemaining -= 1;
  state.totalKills += 1;
  if (state.quotaRemaining === 0) {
    state.dayClosed = true;
    const yesterday = new Date(`${state.date}T00:00:00.000Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const yesterdayDate = yesterday.toISOString().slice(0, 10);
    state.streak =
      state.lastWinDate === state.date
        ? state.streak
        : state.lastWinDate === yesterdayDate
          ? state.streak + 1
          : 1;
    state.lastWinDate = state.date;
    state.totalWins += 1;
  }
  return saveAndRespond(c, username, state, forcedReturn, now);
});

campaignApi.post('/heartbeat', async (c) => {
  const username = await getUsername();
  const now = Date.now();
  const { state, forcedReturn } = await loadCampaign(username, now);
  return saveAndRespond(c, username, state, forcedReturn, now);
});

campaignApi.post('/attack', async (c) => {
  const username = await getUsername();
  const now = Date.now();
  const { state, forcedReturn: alreadyReturned } = await loadCampaign(username, now);
  let forcedReturn = alreadyReturned;
  if (state.expeditionActive && !state.dayClosed) {
    state.oxygenRemaining = Math.max(
      0,
      state.oxygenRemaining - OXYGEN_ATTACK_PENALTY
    );
    state.oxygenUpdatedAt = now;
    if (state.oxygenRemaining === 0) {
      state.expeditionActive = false;
      state.dayClosed = true;
      state.pendingHits = 0;
      forcedReturn = true;
    }
  }
  return saveAndRespond(c, username, state, forcedReturn, now);
});

campaignApi.post('/return', async (c) => {
  const username = await getUsername();
  const now = Date.now();
  const { state } = await loadCampaign(username, now);
  state.expeditionActive = false;
  state.oxygenRemaining = OXYGEN_SECONDS;
  state.oxygenUpdatedAt = now;
  state.pendingHits = 0;
  return saveAndRespond(c, username, state, false, now);
});

export { campaignApi as campaign };
