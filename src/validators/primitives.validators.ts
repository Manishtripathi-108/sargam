import { z } from 'zod';

const MIN_RELEASE_YEAR = 1900;
const MAX_RELEASE_YEAR = 2100;

/**
 * Non-empty trimmed string validation.
 */
export const nonEmptyString = (msg = 'Required') => z.string(msg).trim().min(1, msg);

/**
 * Preprocesses numeric query/param inputs safely so empty strings, `null`,
 * booleans, arrays, and objects are rejected rather than coerced to `0` or `1`.
 */
const preprocessNumber = (value: unknown): unknown => {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed.length > 0 ? Number(trimmed) : Number.NaN;
    }
    return Number.NaN;
};

const safeInt = (min: number, max: number = Number.MAX_SAFE_INTEGER) =>
    z.preprocess(
        preprocessNumber,
        z
            .number({
                error: (issue) => (issue.code === 'invalid_type' ? 'Expected a valid integer' : undefined),
            })
            .int()
            .min(min)
            .max(max)
            .refine(Number.isSafeInteger, 'Must be a safe integer')
    );

/**
 * Positive safe integer (`>= 1`) with configurable bounds.
 */
export const positiveInt = (min = 1, max: number = Number.MAX_SAFE_INTEGER) => safeInt(Math.max(1, min), max);

/**
 * Non-negative safe integer (`>= 0`) with configurable upper bound.
 */
export const nonNegativeInt = (max: number = Number.MAX_SAFE_INTEGER) => safeInt(0, max);

/**
 * Shared language filter validation.
 */
export const languageSchema = nonEmptyString('Language must not be empty');

/**
 * Shared release year validation (`1900`-`2100`).
 */
export const yearSchema = positiveInt(MIN_RELEASE_YEAR, MAX_RELEASE_YEAR);
