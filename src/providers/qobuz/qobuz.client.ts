import { createHttpClient, mergeRequestParams } from '../../utils/http.utils';
import { getAppCredentials } from './qobuz.extractor';
import QOBUZ_ROUTES from './qobuz.routes';

let cachedAppId: string | null = null;
let appIdPromise: Promise<string | null> | null = null;

/**
 * Ensures the Qobuz App ID is resolved and cached before dispatching any request,
 * avoiding top-level module race conditions on server startup.
 */
async function ensureAppId(): Promise<string | null> {
    if (cachedAppId) {
        return cachedAppId;
    }

    if (!appIdPromise) {
        appIdPromise = getAppCredentials()
            .then((credentials) => {
                if (credentials?.appId) {
                    cachedAppId = credentials.appId;
                }
                return cachedAppId;
            })
            .finally(() => {
                appIdPromise = null;
            });
    }

    return appIdPromise;
}

export const qobuzClient = createHttpClient({
    baseURL: QOBUZ_ROUTES.BASE,
    headers: {
        Accept: 'application/json',
        origin: 'https://play.qobuz.com',
        referer: 'https://play.qobuz.com/',
    },
    onRequest: async (config) => {
        const appId = await ensureAppId();
        if (appId) {
            config.headers.set('x-app-id', appId);
            mergeRequestParams(config, { app_id: appId });
        }
    },
});
