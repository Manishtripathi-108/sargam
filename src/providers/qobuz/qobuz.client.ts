import { env } from '../../config/env';
import { createHttpClient, mergeRequestParams } from '../../utils/http.utils';
import QOBUZ_ROUTES from './qobuz.routes';

export const qobuzClient = createHttpClient({
    baseURL: QOBUZ_ROUTES.BASE,
    headers: {
        Accept: 'application/json',
        origin: 'https://play.qobuz.com',
        referer: 'https://play.qobuz.com/',
    },
    onRequest: (config) => {
        config.headers.set('x-app-id', env.QOBUZ_APP_ID, false);
        mergeRequestParams(config, { app_id: env.QOBUZ_APP_ID });
    },
});
