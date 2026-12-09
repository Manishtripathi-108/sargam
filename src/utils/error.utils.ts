import { isAxiosError } from 'axios';

/**
 * HTTP failure recognized by the global error handler. Its message is exposed to API clients.
 *
 * @example
 * throw new AppError('Track not found', 404);
 */
export class AppError extends Error {
    statusCode: number;
    safeMessage: string;

    constructor(message: string, statusCode: number) {
        super(message);
        this.statusCode = statusCode;
        this.safeMessage = message;
    }
}

/**
 * Creates a 404 with a client-visible description of the missing resource.
 *
 * @example
 * throw notFound('Track not found');
 */
export const notFound = (message: string) => new AppError(message, 404);

const ID_KEYS = ['id', 'artistId', 'labelId', 'album_id', 'track_id', 'playlist_id', 'uuid', 'seokey'] as const;

const hasEmptyId = (record: Record<string, unknown>): boolean =>
    ID_KEYS.some((key) => {
        if (!(key in record)) return false;
        const val = record[key];
        if (val === null || val === undefined) return true;
        if (typeof val === 'number') return !Number.isFinite(val) || val <= 0;
        if (typeof val === 'string') return val.trim().length === 0;
        return false;
    });

const isEmptyValue = (value: unknown): boolean => {
    if (value === null || value === undefined) return true;
    if (typeof value === 'string') return value.trim().length === 0;
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === 'object') {
        const record = value as Record<string, unknown>;
        if (Object.keys(record).length === 0) return true;
        return hasEmptyId(record);
    }
    return false;
};

/**
 * Requires a provider payload with content and valid values for any recognized identifier fields.
 * @param data - Provider payload to check.
 * @param message - Public message used for a missing payload.
 * @param cn - Optional predicate returning `true` when additional provider-specific checks fail.
 * @returns The original payload with `null` and `undefined` excluded.
 * @throws {AppError} With status 404 for missing or empty data, invalid IDs, or a failed custom check.
 *
 * @example
 * const track = assertData(response.data, 'Track not found', (item) => !item.title?.trim());
 */
export const assertData = <T>(data: T | null | undefined, message: string, cn?: (data: T) => boolean): T => {
    if (isEmptyValue(data) || (cn && cn(data as T))) {
        throw notFound(message);
    }
    return data as T;
};

/**
 * Rethrows application and Axios failures intact and wraps other failures in an {@link AppError}.
 * @param err - Caught failure.
 * @param message - Prefix for the wrapped error message.
 * @param statusCode - HTTP status for wrapped failures, defaulting to 500.
 * @throws {Error} The original application or Axios error, or a new {@link AppError}.
 *
 * @example
 * wrapError(new Error('Unexpected response'), 'Track lookup failed');
 */
export const wrapError = (err: unknown, message: string, statusCode: number = 500): never => {
    if (err instanceof AppError || isAxiosError(err)) throw err;
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    throw new AppError(`${message}: ${errorMessage}`, statusCode);
};

/**
 * Runs a provider operation and applies the error policy in {@link wrapError} on failure.
 * @param fn - Provider operation to invoke.
 * @param errorMessage - Prefix used when an unexpected failure is wrapped.
 * @returns The successful result of the provider operation.
 *
 * @example
 * const track = await executeProvider(() => provider.songs.getById(id), 'Track lookup failed');
 */
export const executeProvider = async <T>(fn: () => Promise<T>, errorMessage: string): Promise<T> => {
    try {
        return await fn();
    } catch (err) {
        return wrapError(err, errorMessage, 500);
    }
};
