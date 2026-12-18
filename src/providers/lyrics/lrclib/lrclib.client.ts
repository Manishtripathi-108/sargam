import pkg from '../../../../package.json' with { type: 'json' };
import { env } from '../../../config/env';
import { AppError } from '../../../utils/error.utils';
import { createHttpClient, isHttpTimeoutError } from '../../../utils/http.utils';
import routes from './lrclib.routes';
import { isAxiosError } from 'axios';
import { setTimeout as delay } from 'node:timers/promises';

export const lrclibClient = createHttpClient({
    baseURL: routes.base,
    browserHeaders: false,
    headers: { 'User-Agent': env.APP_NAME + ' v' + pkg.version + ' (https://github.com/Manishtripathi-108/sargam)' },
});

let ready = Promise.resolve();
let cooldownUntil = 0;
let cooldownStatus = 429;

async function request(path: string, params?: Record<string, string | number | undefined>): Promise<unknown> {
    if (Date.now() < cooldownUntil) throw new AppError('LRCLIB is temporarily busy', cooldownStatus);
    try {
        const response = await lrclibClient.get<unknown>(path, { params, maxContentLength: 2 * 1024 * 1024 });
        return response.data;
    } catch (error) {
        if (isHttpTimeoutError(error)) throw new AppError('LRCLIB request timed out', 504);
        if (isAxiosError(error)) {
            const status = error.response?.status;
            if (status === 404 && path !== routes.search) return undefined;
            if (status === 429 || status === 503) {
                const retry = Number(error.response?.headers['retry-after']);
                const seconds = Number.isFinite(retry) && retry > 0 ? retry : 1;
                cooldownUntil = Date.now() + seconds * 1000 + Math.random() * 250;
                cooldownStatus = status;
                throw new AppError('LRCLIB is temporarily busy', status);
            }
        }
        throw new AppError('Failed to retrieve data from LRCLIB', 502);
    }
}

/** Serialize requests per process and respect LRCLIB's recommended spacing, including after errors. */
export function fetchLrclib(path: string, params?: Record<string, string | number | undefined>): Promise<unknown> {
    if (Date.now() < cooldownUntil) return Promise.reject(new AppError('LRCLIB is temporarily busy', cooldownStatus));
    const result = ready.then(() => request(path, params));
    const pause = () => delay(200);
    ready = result.then(pause, pause);
    return result;
}
