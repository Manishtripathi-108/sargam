import { createHttpClient } from '../../utils/http.utils';
import GAANA_ROUTES from './gaana.routes';

const SHARED_GAANA_HEADERS = {
    Origin: 'https://gaana.com',
    Referer: 'https://gaana.com/',
} as const;

export const gaanaClient = createHttpClient({
    baseURL: GAANA_ROUTES.BASE,
    headers: {
        ...SHARED_GAANA_HEADERS,
        Connection: 'keep-alive',
        Host: 'gaana.com',
    },
    params: {
        country: 'IN',
    },
});

export const gaanaV2Client = createHttpClient({
    baseURL: GAANA_ROUTES.BASE_V2,
    headers: {
        ...SHARED_GAANA_HEADERS,
        appVersion: 'V6',
        devicetype: 'GaanaWebsiteApp',
    },
    params: {
        country: 'IN',
    },
});

export const gaanaRecClient = createHttpClient({
    baseURL: GAANA_ROUTES.BASE_REC,
    headers: {
        ...SHARED_GAANA_HEADERS,
        Accept: 'application/json',
        deviceId: 'website',
        deviceType: 'GaanaWapApp',
        gaanaAppVersion: 'gaanaAndroid-8.60.2',
    },
});

export const gaanaApiClient = createHttpClient({
    baseURL: GAANA_ROUTES.BASE_API,
    headers: {
        ...SHARED_GAANA_HEADERS,
        Accept: 'application/json',
    },
    params: {
        request_type: 'web',
        country: 'IN',
    },
});

export const gaanaStreamClient = createHttpClient({
    baseURL: GAANA_ROUTES.BASE_STREAM,
    headers: {
        ...SHARED_GAANA_HEADERS,
        Accept: 'application/json, text/plain, */*',
        'Content-Type': 'application/x-www-form-urlencoded',
    },
});

export const gaanaCdnClient = createHttpClient({
    baseURL: 'https://a10.gaanacdn.com',
    headers: {
        ...SHARED_GAANA_HEADERS,
        Accept: 'text/plain, */*',
    },
});
