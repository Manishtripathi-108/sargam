import { z } from 'zod';

/**
 * Supported streaming provider enum.
 */
export const providerEnum = z.enum(['saavn', 'gaana', 'qobuz', 'tidal']);

/**
 * Provider query parameter schema with default.
 */
export const providerQuery = z.object({
    provider: providerEnum.default('saavn'),
});

export type Provider = z.infer<typeof providerEnum>;
export type ProviderQuery = z.infer<typeof providerQuery>;
