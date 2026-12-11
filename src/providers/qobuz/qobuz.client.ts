import { env } from '../../config/env';
import { AppError } from '../../utils/error.utils';
import { createHttpClient, mergeRequestParams } from '../../utils/http.utils';
import { getAppCredentials } from './qobuz.extractor';
import QOBUZ_ROUTES from './qobuz.routes';

export const qobuzClient = createHttpClient({
    baseURL: QOBUZ_ROUTES.BASE,
    headers: {
        Accept: 'application/json',
        origin: 'https://play.qobuz.com',
        referer: 'https://play.qobuz.com/',
    },
    onRequest: async (config) => {
        const appId = env.QOBUZ_APP_ID ?? (await getAppCredentials())?.appId;
        if (!appId) {
            throw new AppError('[Qobuz] Missing QOBUZ_APP_ID and bundle appId extraction failed', 503);
        }

        config.headers.set('x-app-id', appId, false);
        mergeRequestParams(config, { app_id: appId });
    },
});
