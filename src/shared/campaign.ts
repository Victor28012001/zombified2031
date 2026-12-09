export const CAMPAIGN_DAYS = 730;
export const DAILY_KILL_QUOTA = 8;
export const INITIAL_AMMO = DAILY_KILL_QUOTA * CAMPAIGN_DAYS * 2;
export const OXYGEN_SECONDS = 120;
export const OXYGEN_ATTACK_PENALTY = 12;

export type CampaignSnapshot = {
  date: string;
  campaignDay: number;
  campaignDaysRemaining: number;
  quota: number;
  quotaRemaining: number;
  ammoRemaining: number;
  oxygenRemaining: number;
  expeditionActive: boolean;
  dayClosed: boolean;
  totalKills: number;
  totalShots: number;
  streak: number;
  totalWins: number;
};

export type CampaignSuccess = {
  status: 'ok';
  state: CampaignSnapshot;
  forcedReturn?: boolean;
};

export type CampaignFailure = {
  status: 'error';
  message: string;
};

