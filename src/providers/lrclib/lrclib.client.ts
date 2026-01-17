import axios, { type AxiosInstance, type AxiosError } from 'axios';
import { AppError } from '../../utils/error.utils';
import LRCLIB_ROUTES from './lrclib.routes';

/**
 * LRCLIB API Client
 *
 * Free lyrics API with synced lyrics support.
 * No authentication required.
 */

interface LrcLibErrorResponse {
    statusCode?: number;
    code?: string;
    message?: string;
    error?: string;
}

let lrcLibClient: AxiosInstance | null = null;

export function getLrcLibClient(): AxiosInstance {
    if (!lrcLibClient) {
        lrcLibClient = axios.create({
            baseURL: LRCLIB_ROUTES.BASE,
            timeout: 15000,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'Sargam/1.0.0 (https://github.com/sargam)',
            },
        });

        // Response interceptor for error handling
        lrcLibClient.interceptors.response.use(
            (response) => response,
            (error: AxiosError<LrcLibErrorResponse>) => {
                if (error.response) {
                    const { status, data } = error.response;

                    switch (status) {
                        case 404:
                            throw new AppError('Lyrics not found', 404);
                        case 400:
                            throw new AppError(data?.message || 'Invalid request', 400);
                        case 429:
                            throw new AppError('Rate limit exceeded', 429);
                        default:
                            throw new AppError(data?.message || `LRCLIB API error: ${status}`, status);
                    }
                }

                if (error.code === 'ECONNABORTED') {
                    throw new AppError('LRCLIB API request timeout', 408);
                }

                throw new AppError(`LRCLIB API connection error: ${error.message}`, 500);
            }
        );
    }

    return lrcLibClient;
}

/**
 * Reset the client
 */
export function resetLrcLibClient(): void {
    lrcLibClient = null;
}
