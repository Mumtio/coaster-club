import type { Rider, Wish } from './types';

const w = (
  metric: Wish['metric'],
  op: Wish['op'],
  value: number,
  points: number,
  label: string
): Wish => ({ metric, op, value, points, label });

// Rider traits describe ride preferences only — never stereotypes or medical claims.
export const RIDERS = {
  maya: {
    id: 'maya',
    name: 'Maya',
    trait: 'Thrill seeker',
    quote: 'Flip me upside down!',
    look: { skin: '#c68a62', hair: '#2b1a12', shirt: '#c4573a', hairStyle: 'curly' },
    wishes: [
      w('loops', '>=', 1, 40, 'At least 1 loop'),
      w('peakSpeed', '>=', 4, 35, 'Peak speed 4+'),
      w('drops', '>=', 1, 25, 'At least 1 drop'),
    ],
  },
  noah: {
    id: 'noah',
    name: 'Noah',
    trait: 'Gentle rider',
    quote: 'Smooth and steady, please.',
    look: { skin: '#e8b892', hair: '#6b4a2e', shirt: '#4f7a8c', hairStyle: 'short', glasses: true },
    wishes: [
      w('loops', '==', 0, 35, 'No inversions'),
      w('peakSpeed', '<=', 4, 40, 'Peak speed 4 or less'),
      w('approachSpeed', '<=', 2, 25, 'Calm station arrival'),
    ],
  },
  iris: {
    id: 'iris',
    name: 'Iris',
    trait: 'View hunter',
    quote: 'Show me the river.',
    look: { skin: '#8d5a3b', hair: '#1c1310', shirt: '#2f8c7e', hairStyle: 'bun' },
    wishes: [
      w('vistas', '>=', 1, 45, 'Scenic beside an eye marker'),
      w('maxHeight', '>=', 1, 30, 'Reach height 1+'),
      w('length', '>=', 12, 25, 'Route of 12+ tiles'),
    ],
  },
  theo: {
    id: 'theo',
    name: 'Theo',
    trait: 'Speed fan',
    quote: 'Faster. Then faster.',
    look: { skin: '#f0c7a3', hair: '#c9862f', shirt: '#d99a2b', hairStyle: 'cap' },
    wishes: [
      w('peakSpeed', '>=', 5, 45, 'Hit top speed 5'),
      w('drops', '>=', 2, 35, 'At least 2 drops'),
      w('brakes', '<=', 1, 20, 'At most 1 brake'),
    ],
  },
  priya: {
    id: 'priya',
    name: 'Priya',
    trait: 'Short & sweet',
    quote: 'Quick ride, then snacks.',
    look: { skin: '#a8714f', hair: '#120c0a', shirt: '#9a4d8a', hairStyle: 'long' },
    wishes: [
      w('length', '<=', 10, 45, 'Route of 10 tiles or less'),
      w('loops', '==', 0, 30, 'No inversions'),
      w('turns', '<=', 4, 25, 'Four turns or fewer'),
    ],
  },
  sam: {
    id: 'sam',
    name: 'Sam',
    trait: 'Photographer',
    quote: 'I need the golden-hour shot.',
    look: { skin: '#d9a07a', hair: '#3d2b22', shirt: '#5b6f3a', hairStyle: 'bob', glasses: true },
    wishes: [
      w('vistas', '>=', 2, 50, 'Two Scenics beside eye markers'),
      w('peakSpeed', '<=', 3, 30, 'Peak speed 3 or less'),
      w('maxHeight', '>=', 1, 20, 'Reach height 1+'),
    ],
  },
  rosa: {
    id: 'rosa',
    name: 'Rosa',
    trait: 'High flyer',
    quote: 'Take me to the top!',
    look: { skin: '#e2a982', hair: '#8a2f1d', shirt: '#3c5a99', hairStyle: 'long' },
    wishes: [
      w('maxHeight', '>=', 2, 45, 'Reach height 2'),
      w('drops', '>=', 2, 30, 'At least 2 drops'),
      w('length', '>=', 12, 25, 'Route of 12+ tiles'),
    ],
  },
  ben: {
    id: 'ben',
    name: 'Ben',
    trait: 'Loop collector',
    quote: 'Two loops or it didn’t happen.',
    look: { skin: '#7a4b31', hair: '#0f0b09', shirt: '#b8452f', hairStyle: 'short' },
    wishes: [
      w('loops', '>=', 2, 50, 'Two loops'),
      w('drops', '>=', 1, 25, 'At least 1 drop'),
      w('length', '<=', 14, 25, 'Route of 14 tiles or less'),
    ],
  },
  june: {
    id: 'june',
    name: 'June',
    trait: 'Easy-going',
    quote: 'A little height, nothing wild.',
    look: { skin: '#f3cfb2', hair: '#d8d0c8', shirt: '#6f8f6a', hairStyle: 'bun', glasses: true },
    wishes: [
      w('peakSpeed', '<=', 3, 40, 'Peak speed 3 or less'),
      w('maxHeight', '>=', 1, 30, 'Reach height 1+'),
      w('loops', '==', 0, 30, 'No inversions'),
    ],
  },
  kai: {
    id: 'kai',
    name: 'Kai',
    trait: 'Night owl',
    quote: 'Lanterns from up high.',
    look: { skin: '#b9825e', hair: '#25324a', shirt: '#2c3d63', hairStyle: 'curly' },
    wishes: [
      w('vistas', '>=', 1, 40, 'Scenic beside the lantern eye'),
      w('maxHeight', '>=', 2, 35, 'Reach height 2'),
      w('loops', '>=', 1, 25, 'At least 1 loop'),
    ],
  },
  leo: {
    id: 'leo',
    name: 'Leo',
    trait: 'Budget boss',
    quote: 'Fun is free. Mostly.',
    look: { skin: '#d6a27c', hair: '#3b2a1e', shirt: '#3f7d5a', hairStyle: 'short', beard: true },
    wishes: [
      w('cost', '<=', 120, 45, 'Spend 120 coins or less'),
      w('length', '>=', 10, 30, 'Route of 10+ tiles'),
      w('brakes', '<=', 1, 25, 'At most 1 brake'),
    ],
  },
  zara: {
    id: 'zara',
    name: 'Zara',
    trait: 'Airtime addict',
    quote: 'I want to float out of my seat.',
    look: { skin: '#6e4530', hair: '#140d0a', shirt: '#e0663a', hairStyle: 'afro' },
    wishes: [
      w('drops', '>=', 2, 40, 'At least 2 drops'),
      w('maxHeight', '>=', 2, 35, 'Reach height 2'),
      w('peakSpeed', '>=', 4, 25, 'Peak speed 4+'),
    ],
  },
  omar: {
    id: 'omar',
    name: 'Omar',
    trait: 'Old-timer',
    quote: 'In my day, rides went round and round.',
    look: { skin: '#b07a55', hair: '#d9d4cc', shirt: '#7a5c3e', hairStyle: 'bald', beard: true, glasses: true },
    wishes: [
      w('turns', '>=', 4, 35, 'Four turns or more'),
      w('loops', '==', 0, 40, 'No inversions'),
      w('approachSpeed', '<=', 2, 25, 'Calm station arrival'),
    ],
  },
  mei: {
    id: 'mei',
    name: 'Mei',
    trait: 'Engineer',
    quote: 'Elegant means efficient.',
    look: { skin: '#f0cfa8', hair: '#17120f', shirt: '#41608c', hairStyle: 'bob', glasses: true },
    wishes: [
      w('cost', '<=', 110, 40, 'Spend 110 coins or less'),
      w('lifts', '<=', 1, 30, 'At most 1 climb'),
      w('length', '>=', 10, 30, 'Route of 10+ tiles'),
    ],
  },
  nia: {
    id: 'nia',
    name: 'Nia',
    trait: 'Daredevil',
    quote: 'Brakes are for quitters.',
    look: { skin: '#5a3624', hair: '#2a1a12', shirt: '#c23a4f', hairStyle: 'braids' },
    wishes: [
      w('hazards', '>=', 1, 40, 'Ride through a hazard'),
      w('loops', '>=', 1, 35, 'At least 1 loop'),
      w('brakes', '<=', 1, 25, 'At most 1 brake'),
    ],
  },
  felix: {
    id: 'felix',
    name: 'Felix',
    trait: 'Kid at heart',
    quote: 'Wheee! Again! Twistier!',
    look: { skin: '#f2c9a5', hair: '#e0a23a', shirt: '#2f9ad0', hairStyle: 'beanie' },
    wishes: [
      w('turns', '>=', 5, 35, 'Five turns or more'),
      w('drops', '>=', 1, 35, 'At least 1 drop'),
      w('length', '>=', 12, 30, 'Route of 12+ tiles'),
    ],
  },
  ada: {
    id: 'ada',
    name: 'Ada',
    trait: 'Stargazer',
    quote: 'Up high, nice and slow.',
    look: { skin: '#e7b48e', hair: '#5b2a6e', shirt: '#30395e', hairStyle: 'long' },
    wishes: [
      w('maxHeight', '>=', 2, 40, 'Reach height 2'),
      w('vistas', '>=', 1, 35, 'Scenic beside an eye marker'),
      w('peakSpeed', '<=', 4, 25, 'Peak speed 4 or less'),
    ],
  },
  rafa: {
    id: 'rafa',
    name: 'Rafa',
    trait: 'Long hauler',
    quote: 'Make it last.',
    look: { skin: '#c48a63', hair: '#1f1712', shirt: '#8c6a2f', hairStyle: 'mohawk' },
    wishes: [
      w('length', '>=', 16, 45, 'Route of 16+ tiles'),
      w('turns', '>=', 6, 30, 'Six turns or more'),
      w('cost', '<=', 160, 25, 'Spend 160 coins or less'),
    ],
  },
  yuki: {
    id: 'yuki',
    name: 'Yuki',
    trait: 'Minimalist',
    quote: 'Less track, more joy.',
    look: { skin: '#f4d5b8', hair: '#26201c', shirt: '#d6d0c4', hairStyle: 'short' },
    wishes: [
      w('length', '<=', 9, 40, 'Route of 9 tiles or less'),
      w('cost', '<=', 100, 35, 'Spend 100 coins or less'),
      w('brakes', '==', 0, 25, 'No brakes'),
    ],
  },
  dax: {
    id: 'dax',
    name: 'Dax',
    trait: 'Risk taker',
    quote: 'Rocks? Wind? Sounds fun.',
    look: { skin: '#9a6444', hair: '#3a2416', shirt: '#4b4b4b', hairStyle: 'cap', beard: true },
    wishes: [
      w('hazards', '>=', 2, 45, 'Ride through 2 hazards'),
      w('peakSpeed', '>=', 4, 30, 'Peak speed 4+'),
      w('drops', '>=', 1, 25, 'At least 1 drop'),
    ],
  },
} satisfies Record<string, Rider>;

export type RiderId = keyof typeof RIDERS;
export const RIDER_POOL: Rider[] = Object.values(RIDERS);
