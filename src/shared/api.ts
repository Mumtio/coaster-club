import type { Challenge } from './core/types';
import type { DrawStats } from './core/drawSim';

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
  stats: DrawStats;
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
  /** The pinned start-here post: practice and park-making only, never ranked. */
  hub?: boolean;
  /** A challenge post: who dared and the score to beat. */
  dare?: DareInfo | null;
  /** False when this is not today's daily puzzle (web: a park picked from the list). */
  daily?: boolean;
};

export type DareInfo = { by: string; score: number };

/** "Challenge others": a new post on the subreddit running the same park, the dare on top. */
export type DareResponse = { ok: boolean; message: string; url?: string };

/** Which parks already have their own post, and how many have played each. */
export type ParksResponse = {
  type: 'parks';
  /** Today's daily park (base id, without a remix suffix). */
  todayId: string;
  todayPostId: string | null;
  posts: Record<string, { postId: string; players: number }>;
  /** Web only: the player's own score per park. */
  mine?: Record<string, number>;
};

/** Open a park's post (created on first use), or today's daily post. */
export type OpenRequest = { challengeId?: string; today?: boolean };
export type OpenResponse = { ok: true; url: string; postId: string } | { ok: false; message: string };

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
