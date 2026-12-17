import type { LyricsProviderId, LyricsProviderInfo } from '../../types/core/lyrics.model';
import { AppError } from '../../utils/error.utils';
import { lyricsProviderEnum } from '../../validators/lyrics.validators';
import type { LyricsProvider } from './provider.types';

/** Register reviewed adapters in selection priority order. */
const providers: readonly LyricsProvider[] = [];
const providersById = new Map<LyricsProviderId, LyricsProvider>();

for (const provider of providers) {
    const parsed = lyricsProviderEnum.safeParse(provider.id);
    if (!parsed.success || providersById.has(parsed.data)) {
        throw new AppError(`Invalid or duplicate lyrics provider registration: ${String(provider.id)}`, 500);
    }
    providersById.set(parsed.data, provider);
}

export const lyricsProviderRegistry: ReadonlyMap<LyricsProviderId, LyricsProvider> = providersById;
export const isLyricsProviderAvailable = (provider: LyricsProvider): boolean => provider.isAvailable?.() ?? true;

export function listLyricsProviders(): LyricsProviderInfo[] {
    return providers.map((provider) => ({
        id: provider.id,
        name: provider.name,
        available: isLyricsProviderAvailable(provider),
        capabilities: {
            lookup: true,
            search: Boolean(provider.search),
            by_id: Boolean(provider.getById),
            sync_levels: provider.syncLevels,
        },
    }));
}
