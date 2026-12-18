import type { LyricsProvider } from '../provider.types';
import { getById, lookup, search } from './lrclib.lookup';

export const lrclibProvider = {
    details: {
        id: 'lrclib',
        name: 'LRCLIB',
        syncLevels: ['plain', 'line', 'word'],
    },
    isAvailable: () => true,
    lookup,
    getById,
    search,
} satisfies LyricsProvider;
