import { AppError } from '../../utils/error.utils';
import { createHttpClient, isHttpTimeoutError, type HttpClientOptions } from '../../utils/http.utils';
import { isAxiosError, isCancel } from 'axios';
import { AsyncLocalStorage } from 'node:async_hooks';

export const lyricsTimeout = () => new AppError('Lyrics providers did not respond before the deadline', 504);

export function lyricsUpstreamError(error: unknown): AppError | undefined {
    if (isCancel(error)) return undefined;
    const status =
        error instanceof AppError ? error.statusCode : isAxiosError(error) ? error.response?.status : undefined;
    if (status === 404) return undefined;
    if (status === 504 || isHttpTimeoutError(error)) return lyricsTimeout();
    return new AppError('An upstream lyrics provider request failed', 502);
}

const providerRequest = new AsyncLocalStorage<{ signal: AbortSignal; failure?: AppError }>();

export async function runLyricsProvider<T>(signal: AbortSignal, run: (signal: AbortSignal) => Promise<T | null>) {
    const context: { signal: AbortSignal; failure?: AppError } = { signal };
    return providerRequest.run(context, async () => {
        const result = await run(signal);
        if (result === null && context.failure) throw context.failure;
        return result;
    });
}

/** Retain transport errors across a provider's internal alternative lookups. */
export function createLyricsClient(options: Omit<HttpClientOptions, 'onRequest' | 'onResponseError'>) {
    return createHttpClient({
        ...options,
        onRequest: (config) => {
            const signal = providerRequest.getStore()?.signal;
            if (signal) {
                config.signal =
                    config.signal instanceof AbortSignal && config.signal !== signal
                        ? AbortSignal.any([signal, config.signal])
                        : signal;
            }
        },
        onResponseError: (error) => {
            const context = providerRequest.getStore();
            if (context && !context.signal.aborted) {
                const failure = lyricsUpstreamError(error);
                if (failure && (!context.failure || failure.statusCode === 504)) context.failure = failure;
            }
            throw error;
        },
    });
}
