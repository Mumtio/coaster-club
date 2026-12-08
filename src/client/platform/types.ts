import type { InitResponse, LeaderboardResponse, ParksResponse, SubmitResponse } from '../../shared/api';

/** Everything the game needs from its host. One engine, two hosts. */
export type Platform = {
  kind: 'reddit' | 'web';
  init(): Promise<InitResponse>;
  submit(challengeId: string, route: string): Promise<SubmitResponse>;
  leaderboard(challengeId: string): Promise<LeaderboardResponse>;
  saveDraft(challengeId: string, route: string): void;
  /** Share a text summary (Reddit comment, share sheet or clipboard). */
  share(text: string, challengeId: string, ev?: Event): Promise<string>;
  /** Optional: open the community / subscribe. */
  openCommunity?(): void;
  /** Optional: publish a player-made park (Reddit creates a post). */
  publishPark?(code: string): Promise<{ ok: boolean; message: string; url?: string }>;
  /** Optional: which parks have posts, and how many played each (Reddit). */
  parks?(): Promise<ParksResponse>;
  /** Optional: go to a park's own post (today's park opens the daily post). */
  openPark?(challengeId: string): Promise<void>;
  /** Optional: challenge others to beat the official score (Reddit posts a challenge; web copies a message). */
  challenge?(challengeId: string, text: string): Promise<{ message: string; url?: string }>;
  /** Optional: go to a link (a post). */
  openUrl?(url: string): void;
  /** Label for the share button. */
  shareLabel: string;
};
