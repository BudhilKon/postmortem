import type { MoveClassification } from '../types/chess';

export interface ClassificationMeta {
  key: MoveClassification;
  label: string;
  shortLabel: string;
  glyph: string;
  color: string;
  colorMutedBg: string;
  description: string;
}

// Exact pixel-sampled Chess.com Game Review classification badge colors
export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    key: 'brilliant',
    label: 'Brilliant',
    shortLabel: 'Brilliant',
    glyph: '!!',
    color: '#26C2A3',
    colorMutedBg: 'rgba(38, 194, 163, 0.16)',
    description: 'A great sacrifice that keeps or wins the advantage.',
  },
  great: {
    key: 'great',
    label: 'Great',
    shortLabel: 'Great',
    glyph: '!',
    color: '#749BBF',
    colorMutedBg: 'rgba(116, 155, 191, 0.16)',
    description: 'Found the only strong move in a critical position.',
  },
  tricky: {
    key: 'tricky',
    label: 'Tricky',
    shortLabel: 'Tricky',
    glyph: '!?',
    color: '#7A66F4',
    colorMutedBg: 'rgba(122, 102, 244, 0.16)',
    description: 'A sharp, practical move that sets difficult problems.',
  },
  book: {
    key: 'book',
    label: 'Book',
    shortLabel: 'Book',
    glyph: 'B',
    color: '#C59874',
    colorMutedBg: 'rgba(197, 152, 116, 0.16)',
    description: 'An established opening theory move.',
  },
  best: {
    key: 'best',
    label: 'Best',
    shortLabel: 'Best',
    glyph: '★',
    color: '#81B64C',
    colorMutedBg: 'rgba(129, 182, 76, 0.16)',
    description: 'The engine’s top choice.',
  },
  excellent: {
    key: 'excellent',
    label: 'Excellent',
    shortLabel: 'Excellent',
    glyph: '👍',
    color: '#81B64C',
    colorMutedBg: 'rgba(129, 182, 76, 0.14)',
    description: 'Virtually indistinguishable from the best move.',
  },
  good: {
    key: 'good',
    label: 'Good',
    shortLabel: 'Good',
    glyph: '✓',
    color: '#95B776',
    colorMutedBg: 'rgba(149, 183, 118, 0.14)',
    description: 'A solid move with very little downside.',
  },
  forced: {
    key: 'forced',
    label: 'Forced',
    shortLabel: 'Forced',
    glyph: '→',
    color: '#8E8E93',
    colorMutedBg: 'rgba(142, 142, 147, 0.14)',
    description: 'The only legal move.',
  },
  inaccuracy: {
    key: 'inaccuracy',
    label: 'Inaccuracy',
    shortLabel: 'Inaccuracy',
    glyph: '?!',
    color: '#F7C631',
    colorMutedBg: 'rgba(247, 198, 49, 0.16)',
    description: 'Gives up a modest portion of the advantage.',
  },
  mistake: {
    key: 'mistake',
    label: 'Mistake',
    shortLabel: 'Mistake',
    glyph: '?',
    color: '#FFA459',
    colorMutedBg: 'rgba(255, 164, 89, 0.16)',
    description: 'A meaningful error that worsens the position.',
  },
  miss: {
    key: 'miss',
    label: 'Miss',
    shortLabel: 'Miss',
    glyph: '×',
    color: '#FF7769',
    colorMutedBg: 'rgba(255, 119, 105, 0.16)',
    description: 'Passed over an opportunity left by the opponent.',
  },
  blunder: {
    key: 'blunder',
    label: 'Blunder',
    shortLabel: 'Blunder',
    glyph: '??',
    color: '#FA412D',
    colorMutedBg: 'rgba(250, 65, 45, 0.17)',
    description: 'A decisive mistake that swings the game.',
  },
};

export const CLASSIFICATION_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'tricky',
  'book',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];
