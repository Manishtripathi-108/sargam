import { isAxiosError } from 'axios';

export class AppError extends Error {
    statusCode: number;
    safeMessage: string;

    constructor(message: string, statusCode: number) {
        super(message);
        this.statusCode = statusCode;
        this.safeMessage = message;
    }
}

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

export const assertData = <T>(data: T | null | undefined, message: string, cn?: (data: T) => boolean): T => {
    if (isEmptyValue(data) || (cn && cn(data as T))) {
        throw notFound(message);
    }
    return data as T;
};

export const wrapError = (err: unknown, message: string, statusCode: number = 500): never => {
    if (err instanceof AppError || isAxiosError(err)) throw err;
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    throw new AppError(`${message}: ${errorMessage}`, statusCode);
};

export const executeProvider = async <T>(fn: () => Promise<T>, errorMessage: string): Promise<T> => {
    try {
        return await fn();
    } catch (err) {
        return wrapError(err, errorMessage, 500);
    }
};
