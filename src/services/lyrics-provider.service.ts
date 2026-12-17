import { env } from '../config/env';
import type { LyricsProvider } from '../providers/lyrics/provider.types';
import { AppError, executeProvider } from '../utils/error.utils';
import { isHttpTimeoutError } from '../utils/http.utils';
import type { FastifyBaseLogger } from 'fastify';

const MAX_CONCURRENT_PROVIDERS = 3;

export interface LyricsRequestContext {
    signal: AbortSignal;
    log: Pick<FastifyBaseLogger, 'warn'>;
}

type Result<T> = { value: T } | { timedOut: boolean };

/**
 * Runs independent providers within a single request budget, keeping results in registry order.
 * When the deadline wins, late completions cannot affect the returned snapshot.
 */
export async function runLyricsProviders<T>(
    providers: readonly LyricsProvider[],
    operation: (provider: LyricsProvider, signal: AbortSignal) => Promise<T>,
    context: LyricsRequestContext
): Promise<{ values: T[]; partial: boolean; timedOut: boolean }> {
    if (!providers.length) throw new AppError('No lyrics providers are available for this operation', 503);

    const deadline = AbortSignal.timeout(env.HTTP_TIMEOUT_MS);
    const signal = AbortSignal.any([context.signal, deadline]);
    const results = Array<Result<T> | undefined>(providers.length).fill(undefined);
    let next = 0;

    const work = async () => {
        while (!signal.aborted && next < providers.length) {
            const index = next++;
            const provider = providers[index];
            try {
                const value = await executeProvider(() => operation(provider, signal), 'Lyrics provider failed');
                if (!signal.aborted) results[index] = { value };
            } catch (err) {
                if (signal.aborted) return;
                const timedOut = isHttpTimeoutError(err) || (err instanceof AppError && err.statusCode === 504);
                results[index] = { timedOut };
                context.log.warn({ provider: provider.id, timedOut }, 'lyrics_provider_failure');
            }
        }
    };

    if (!signal.aborted) {
        const { promise: aborted, resolve: stop } = Promise.withResolvers<void>();
        const onAbort = () => stop();
        signal.addEventListener('abort', onAbort, { once: true });
        try {
            await Promise.race([
                Promise.all(Array.from({ length: Math.min(providers.length, MAX_CONCURRENT_PROVIDERS) }, work)),
                aborted,
            ]);
        } finally {
            signal.removeEventListener('abort', onAbort);
        }
    }

    const values = results.flatMap((result) => (result && 'value' in result ? [result.value] : []));
    return {
        values,
        partial: values.length !== providers.length,
        timedOut: signal.aborted || results.some((result) => result && 'timedOut' in result && result.timedOut),
    };
}
