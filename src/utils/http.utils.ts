import { env } from '../config/env';
import { getBrowserHeaders } from '../constants/user-agents.constants';
import axios, {
    isAxiosError,
    type AxiosInstance,
    type AxiosResponse,
    type InternalAxiosRequestConfig,
    type RawAxiosRequestHeaders,
} from 'axios';

/** Per-client defaults and interceptor hooks for {@link createHttpClient}. */
export type HttpClientOptions = {
    /** Base URL for all requests made by this client (omit when passing absolute URLs per request) */
    baseURL?: string;
    /** Request timeout in milliseconds (defaults to `env.HTTP_TIMEOUT_MS`) */
    timeout?: number;
    /** Default headers applied to every request */
    headers?: RawAxiosRequestHeaders;
    /** Default query parameters merged into every request */
    params?: Record<string, unknown>;
    /**
     * Whether to inject randomized browser headers (User-Agent, Accept-Language, Sec-CH-UA, etc.)
     * on every outgoing request without overwriting explicit client or request headers.
     * @default true
     */
    browserHeaders?: boolean;
    /**
     * Optional dynamic request hook invoked on each request to inject dynamic headers or params
     * (e.g., auth tokens, app IDs, region codes).
     */
    onRequest?: (
        config: InternalAxiosRequestConfig
    ) => InternalAxiosRequestConfig | void | Promise<InternalAxiosRequestConfig | void>;
    /**
     * Optional response hook invoked on each fulfilled response to inspect, log,
     * validate, or transform the `AxiosResponse`.
     */
    onResponse?: (response: AxiosResponse) => AxiosResponse | void | Promise<AxiosResponse | void>;
    /**
     * Optional response error interceptor to transform or normalize upstream errors.
     */
    onResponseError?: (error: unknown) => unknown;
};

/**
 * Recognizes Axios timeouts reported as `ECONNABORTED` or `ETIMEDOUT`.
 *
 * @example
 * isHttpTimeoutError(new AxiosError('Timed out', 'ETIMEDOUT')); // true
 */
export function isHttpTimeoutError(error: unknown): boolean {
    return isAxiosError(error) && (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT');
}

/**
 * Updates the outgoing Axios config with default query parameters while preserving request overrides.
 *
 * @param config - The outgoing Axios request config.
 * @param defaults - Default query parameter key-value pairs to apply when absent.
 *
 * @example
 * ```ts
 * mergeRequestParams(config, { countryCode: 'US' });
 * ```
 */
export function mergeRequestParams(config: InternalAxiosRequestConfig, defaults: Record<string, unknown>): void {
    const currentParams = (config.params as Record<string, unknown> | undefined) ?? {};
    config.params = {
        ...defaults,
        ...currentParams,
    };
}

/**
 * Creates a pre-configured Axios client with default timeout, shared browser-header rotation,
 * and optional request/response hooks.
 *
 * @param options - Configuration for the HTTP client.
 * @returns A configured `AxiosInstance`.
 *
 * @example
 * ```ts
 * const client = createHttpClient({
 *     baseURL: 'https://provider.example',
 *     headers: { Accept: 'application/json' },
 *     params: { country: 'IN' },
 * });
 * ```
 */
export function createHttpClient({
    baseURL,
    timeout = env.HTTP_TIMEOUT_MS,
    headers,
    params,
    browserHeaders = true,
    onRequest,
    onResponse,
    onResponseError,
}: HttpClientOptions): AxiosInstance {
    const client = axios.create({
        baseURL,
        timeout,
        timeoutErrorMessage: `Upstream HTTP request timed out after ${timeout}ms`,
        transitional: {
            clarifyTimeoutError: true,
        },
        headers,
        params,
    });

    if (browserHeaders || onRequest) {
        client.interceptors.request.use(async (config) => {
            const activeConfig = (await onRequest?.(config)) ?? config;

            if (browserHeaders) {
                const generated = getBrowserHeaders();
                for (const [key, value] of Object.entries(generated)) {
                    if (value !== undefined) {
                        // * Client and per-request headers take precedence over rotated browser defaults.
                        activeConfig.headers.set(key, value, false);
                    }
                }
            }

            return activeConfig;
        });
    }

    if (onResponse || onResponseError) {
        client.interceptors.response.use(
            onResponse ? async (response) => (await onResponse(response)) ?? response : undefined,
            onResponseError
        );
    }

    return client;
}
