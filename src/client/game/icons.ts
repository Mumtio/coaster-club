// Small inline SVG icons. Piece icons mirror the design bible's construction diagrams.
import type { PieceType } from '../../shared/core/types';
import { PIECE_COLORS } from './track';

const rail = (d: string, c: string) =>
  `<path d="${d}" fill="none" stroke="#3b2a22" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#fbe3c8" stroke-width="1" stroke-dasharray="2 3" stroke-linecap="round"/>`;

export function pieceIcon(type: PieceType): string {
  const c = PIECE_COLORS[type];
  const body: Record<PieceType, string> = {
    station: rail('M6 20 H42', c) + `<rect x="14" y="6" width="20" height="6" rx="2" fill="${c}"/>`,
    straight: rail('M6 18 H42', c),
    turn: rail('M6 22 H22 Q34 22 34 10 V4', c),
    lift: rail('M6 24 Q16 24 24 15 T42 6', c) + `<path d="M14 21 l2 -2 M20 17 l2 -2 M26 13 l2 -2 M32 9 l2 -2" stroke="#2a2725" stroke-width="1.4"/>`,
    drop: rail('M6 6 Q16 6 24 15 T42 24', c),
    loop: rail('M4 24 H16 Q26 24 28 15 Q30 4 22 4 Q14 4 18 15 Q22 24 32 24 H44', c),
    scenic: rail('M6 22 H42', c) + `<ellipse cx="24" cy="10" rx="8" ry="5" fill="#fffaf0" stroke="${c}" stroke-width="1.6"/><circle cx="24" cy="10" r="2.4" fill="${c}"/>`,
    brake: rail('M6 18 H42', c) + `<path d="M16 12 v12 M22 12 v12 M28 12 v12 M34 12 v12" stroke="#e0782f" stroke-width="2.6" stroke-linecap="round"/>`,
  };
  return `<svg viewBox="0 0 48 28" width="48" height="28" aria-hidden="true">${body[type]}</svg>`;
}

const i = (d: string, extra = '') =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}${extra}</svg>`;

export const ICON = {
  undo: i('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: i('<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
  rotate: i('<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>'),
  trash: i('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>'),
  target: i('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  play: i('<path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/>'),
  skip: i('<path d="M5 5l8 7-8 7zM13 5l8 7-8 7z" fill="currentColor" stroke="none"/>'),
  sound: i('<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" stroke="none"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'),
  edit: i('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>'),
  music: i('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3" fill="currentColor"/><circle cx="17" cy="16" r="3" fill="currentColor"/>'),
  musicOff: i('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3" fill="currentColor"/><circle cx="17" cy="16" r="3" fill="currentColor"/><path d="M3 3l18 18"/>'),
  mute: i('<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" stroke="none"/><path d="M17 9l5 6M22 9l-5 6"/>'),
  help: i('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5V14"/><circle cx="12" cy="17.5" r=".6" fill="currentColor"/>'),
  trophy: i('<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 21h8M9 17h6"/>'),
  eye: i('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  train: i('<rect x="5" y="4" width="14" height="12" rx="3"/><path d="M5 11h14M8 20l2-4M16 20l-2-4"/><circle cx="9" cy="14" r=".8" fill="currentColor"/><circle cx="15" cy="14" r=".8" fill="currentColor"/>'),
  close: i('<path d="M6 6l12 12M18 6 6 18"/>'),
  check: i('<path d="M5 12l5 5 9-10"/>'),
  cross: i('<path d="M6 6l12 12M18 6 6 18"/>'),
  pending: i('<circle cx="12" cy="12" r="7" stroke-dasharray="3 3"/>'),
  coin: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#d9a03a"/><circle cx="12" cy="12" r="7" fill="none" stroke="#a8741f" stroke-width="1.6"/><path d="M12 8v8M9.5 10h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4" stroke="#7a5212" stroke-width="1.4" fill="none"/></svg>`,
  flame: i('<path d="M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-5 5-5 8-1-1-2-2-2-4-2 2-2 5-2 8 0 4 3 7 7 7z" fill="currentColor" stroke="none"/>'),
  comment: i('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  back: i('<path d="M15 6l-6 6 6 6"/>'),
  map: i('<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>'),
  build: i('<path d="M3 21h18"/><path d="M5 21V10l7-5 7 5v11"/><path d="M9 21v-6h6v6"/>'),
  chevron: i('<path d="M6 9l6 6 6-6"/>'),
  pencil: i('<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/>'),
  height: i('<path d="M12 3v18"/><path d="M8 7l4-4 4 4"/><path d="M8 17l4 4 4-4"/>'),
  tilt: i('<path d="M4 16 20 9"/><path d="M5 19 21 12"/><path d="M7 14.7v3.6"/><path d="M12 12.5v3.6"/><path d="M17 10.3v3.6"/><path d="M15 4.5a5 5 0 0 1 4 2.5"/><path d="M19 4v3h-3"/>'),
  eraser: i('<path d="M7 20h13"/><path d="M4 15 14 5l6 6-9 9H8z"/><path d="M9 10l6 6"/>'),
  hand: i('<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v6"/><path d="M17 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.6-2.8L3.8 15a1.5 1.5 0 0 1 2.4-1.8L8 15"/>'),
};
