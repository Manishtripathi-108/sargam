import { AppError } from '../../utils/error.utils';
import type { LyricsProviderId } from '../../validators/lyrics.validators';
import { lrclibProvider } from './lrclib';
import type { LyricsProvider } from './provider.types';

/** Register reviewed adapters under their validated provider IDs. */
export const lyricsProviderRegistry: Readonly<Partial<Record<LyricsProviderId, LyricsProvider>>> = {
    lrclib: lrclibProvider,
};

export function resolveLyricsProvider(id: LyricsProviderId): LyricsProvider {
    const provider = lyricsProviderRegistry[id];
    if (!provider || !provider.isAvailable()) {
        throw new AppError('Lyrics provider is unavailable', 503);
    }
    return provider;
}

export type { LyricsProvider, LyricsSearchInput } from './provider.types';
