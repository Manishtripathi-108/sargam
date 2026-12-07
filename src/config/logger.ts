import { env, isDev } from './env';
import type { FastifyServerOptions } from 'fastify';

type FastifyLoggerConfig = FastifyServerOptions['logger'];

const REDACTED_LOG_PATHS = [
    'req.headers.authorization',
    'req.headers.cookie',
    'headers.authorization',
    'headers.cookie',
    'err.config.headers.authorization',
    'err.config.headers.Authorization',
    'err.config.auth',
    '*.password',
    '*.token',
    '*.accessToken',
    '*.userAuthToken',
    '*.secret',
];

/**
 * Builds Fastify's Pino logger configuration:
 * - Development: human-readable `pino-pretty` output
 * - Production / Test: structured newline-delimited JSON with ISO timestamps,
 *   string level labels, service metadata, and sensitive field redaction
 */
export function createLoggerConfig(): FastifyLoggerConfig {
    if (isDev) {
        return {
            level: env.LOG_LEVEL ?? 'debug',
            transport: {
                target: 'pino-pretty',
                options: {
                    colorize: true,
                    translateTime: 'HH:MM:ss',
                    ignore: 'pid,hostname',
                },
            },
        };
    }

    return {
        level: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
        base: {
            service: env.APP_NAME,
            env: env.NODE_ENV,
        },
        timestamp: () => `,"time":"${new Date().toISOString()}"`,
        formatters: {
            level: (label) => ({ level: label }),
        },
        redact: {
            paths: REDACTED_LOG_PATHS,
            censor: '[REDACTED]',
        },
    };
}
