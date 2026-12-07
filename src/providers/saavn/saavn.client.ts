import { createHttpClient } from '../../utils/http.utils';
import SAAVN_ROUTES from './saavn.routes';

export const saavnClient = createHttpClient({
    baseURL: SAAVN_ROUTES.BASE,
    headers: {
        'Content-Type': 'application/json',
        cookie: 'gdpr_acceptance=true; DL=english',
    },
    params: {
        _format: 'json',
        _marker: '0',
        api_version: 4,
        cc: 'IN',
        ctx: 'web6dot0',
    },
});
