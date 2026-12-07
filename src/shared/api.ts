import type { Challenge, RideStats } from './core/types';

export type LeaderEntry = {
  rank: number;
  user: string;
  score: number;
  minRider: number;
  cost: number;
  riderScores: number[];
  /** Encoded route, for read-only replays. */
  route: string;
};

export type OfficialResult = {
  challengeId: string;
  score: number;
  minRider: number;
  riderScores: number[];
  cost: number;
  route: string;
  stats: RideStats;
  submittedAt: number;
  rank: number | null;
  /** Total ranked players for this challenge. */
  players: number;
};

export type InitResponse = {
  type: 'init';
  challenge: Challenge;
  dateUTC: string;
  postId: string | null;
  username: string | null;
  official: OfficialResult | null;
  draft: string | null;
  streak: number;
  bestStreak: number;
  leaderboard: LeaderEntry[];
  players: number;
  /** When the next daily challenge unlocks (ms since epoch). */
  nextAt: number;
  community: string | null;
};

export type SubmitRequest = {
  challengeId: string;
  route: string;
  rulesVersion: number;
};

export type SubmitResponse =
  | { type: 'submit'; ok: true; result: OfficialResult; alreadySubmitted: boolean; streak: number; bestStreak: number }
  | { type: 'submit'; ok: false; message: string };

export type LeaderboardResponse = {
  type: 'leaderboard';
  entries: LeaderEntry[];
  me: LeaderEntry | null;
  players: number;
};

export type DraftRequest = { challengeId: string; route: string };

export type ShareRequest = { challengeId: string };
export type ShareResponse = { ok: boolean; message: string };

export type ErrorResponse = { status: 'error'; message: string };
