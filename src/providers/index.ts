import { AppError } from '../utils/error.utils';
import type { Provider } from '../validators/provider.validators';
import { GaanaProvider } from './gaana';
import type { MusicProvider } from './provider.types';
import { QobuzProvider } from './qobuz';
import { SaavnProvider } from './saavn';
import { TidalProvider } from './tidal';

/** Options forwarded from routes into the service layer to select an upstream provider. */
export type ServiceOptions = {
    provider: Provider;
};

/** Registry mapping every validated {@link Provider} key to its `MusicProvider` adapter. */
export const providerRegistry = {
    qobuz: QobuzProvider,
    saavn: SaavnProvider,
    gaana: GaanaProvider,
    tidal: TidalProvider,
} satisfies Record<Provider, MusicProvider>;

/**
 * Resolves a typed `MusicProvider` instance for the requested upstream provider.
 * @throws {AppError} 400 when `opts.provider` is not present in `providerRegistry`.
 */
export function resolveProvider(opts: ServiceOptions): MusicProvider {
    const provider = providerRegistry[opts.provider];
    if (!provider) {
        throw new AppError(`Unsupported provider: ${opts.provider}`, 400);
    }
    return provider;
}

export { GaanaProvider, QobuzProvider, SaavnProvider, TidalProvider };
export type * from './provider.types';
