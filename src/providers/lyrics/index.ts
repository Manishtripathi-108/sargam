import { AppError } from '../../utils/error.utils';
import type { LyricsProviderId } from '../../validators/lyrics.validators';
import type { LyricsProvider } from './provider.types';

/** Register reviewed adapters under their validated provider IDs. */
export const lyricsProviderRegistry: Readonly<Partial<Record<LyricsProviderId, LyricsProvider>>> = {};

export function resolveLyricsProvider(id: LyricsProviderId): LyricsProvider {
    const provider = lyricsProviderRegistry[id];
    if (!provider || !provider.isAvailable()) {
        throw new AppError('Lyrics provider is unavailable', 503);
    }
    return provider;
}

export type { LyricsProvider, LyricsSearchInput } from './provider.types';
