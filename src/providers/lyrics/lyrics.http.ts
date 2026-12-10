import { env } from '../../config/env';
import { AppError } from '../../utils/error.utils';
import { createHttpClient, isHttpTimeoutError, type HttpClientOptions } from '../../utils/http.utils';
import { isAxiosError, isCancel } from 'axios';
import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as delay } from 'node:timers/promises';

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

export type LyricsAttempt<T> = (signal: AbortSignal) => Promise<T | null>;

/** Time to wait for a preferred source once another source has already supplied usable lyrics. */
export function getGraceWindowMs(): number {
    return Math.min(1_200, Math.max(400, Math.floor(env.HTTP_TIMEOUT_MS / 4)));
}

/**
 * Tries independent lookups two at a time. Input order expresses preference, such as
 * exact before fuzzy or word timing before plain text. A miss advances to the next
 * result. A usable backup gives a slower preferred source the same grace window as
 * the provider tier, then takes precedence. Selecting a result cancels outstanding requests.
 */
export async function firstPreferred<T>(attempts: LyricsAttempt<T>[], signal?: AbortSignal): Promise<T | null> {
    const controller = new AbortController();
    const group = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    let failure: AppError | undefined;
    try {
        for (let i = 0; i < attempts.length && !group.aborted; i += 2) {
            // Each attempt owns its transport errors. A failed speculative request must not spoil a successful sibling.
            const pending = attempts.slice(i, i + 2).map((attempt) =>
                runLyricsProvider(group, attempt).catch((error: unknown) => {
                    const upstream = lyricsUpstreamError(error);
                    if (upstream && (!failure || upstream.statusCode === 504)) failure = upstream;
                    return null;
                })
            );
            const [preferred, backup] = pending;
            const result = backup
                ? await Promise.race([
                      preferred.then((hit) => hit ?? backup),
                      backup.then(async (hit) => {
                          if (hit === null) return preferred;
                          await delay(getGraceWindowMs(), undefined, { signal: group }).catch(() => undefined);
                          return hit;
                      }),
                  ])
                : await preferred;
            if (group.aborted) return null;
            if (result !== null) return result;
        }
        if (failure) throw failure;
        return null;
    } finally {
        controller.abort();
    }
}

/** Retain transport errors across a provider's internal alternative lookups. */
export function createLyricsClient(options: Omit<HttpClientOptions, 'onRequest' | 'onResponseError'> = {}) {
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
