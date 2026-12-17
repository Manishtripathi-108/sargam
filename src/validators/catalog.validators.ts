import { nonEmptyString } from './primitives.validators';
import { providerEnum, providerQuery } from './provider.validators';
import { z } from 'zod';

/**
 * Supported link entity type enum for resolver.
 */
export const resolveEntityEnum = z.enum(['song', 'album', 'artist', 'playlist', 'label']);

/**
 * Generic ID path parameter schema.
 */
export const idParam = z.object({ id: nonEmptyString('ID required') });

const linkField = {
    link: nonEmptyString('Link is required'),
};

/**
 * Link query parameter with provider.
 */
export const linkQuery = z.object({
    ...linkField,
    ...providerQuery.shape,
});

/**
 * Universal link resolver query (auto-detects provider/type if omitted).
 */
export const resolveQuery = z.object({
    ...linkField,
    provider: providerEnum.optional(),
    type: resolveEntityEnum.optional(),
});

export type IdParam = z.infer<typeof idParam>;
export type LinkQuery = z.infer<typeof linkQuery>;
export type ResolveEntity = z.infer<typeof resolveEntityEnum>;
export type ResolveQuery = z.infer<typeof resolveQuery>;
