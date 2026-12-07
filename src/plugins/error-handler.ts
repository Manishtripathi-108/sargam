import { isDev } from '../config/env';
import { AppError } from '../utils/error.utils';
import { isHttpTimeoutError } from '../utils/http.utils';
import { isAxiosError } from 'axios';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodFastifySchemaValidationError } from 'fastify-type-provider-zod';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import http from 'node:http';

type HttpLikeError = {
    statusCode?: number;
    status?: number;
    message?: unknown;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const getMessage = (value: unknown, fallback: string): string =>
    typeof value === 'string' && value.length > 0 ? value : fallback;

const normalizeZodPath = (path: string): string => {
    const trimmed = path.replace(/^\/+/, '');
    return trimmed || 'root';
};

const formatZodValidationErrors = (issues: ZodFastifySchemaValidationError[]) => {
    return issues
        .map((issue) => ({ path: normalizeZodPath(issue.instancePath), message: issue.message }))
        .sort((a, b) => {
            if (a.path < b.path) return -1;
            if (a.path > b.path) return 1;
            const msgA = a.message ?? '';
            const msgB = b.message ?? '';
            return msgA < msgB ? -1 : msgA > msgB ? 1 : 0;
        });
};

const registerErrorHandler = async (app: FastifyInstance) => {
    app.setErrorHandler(async (err: unknown, req: FastifyRequest, reply: FastifyReply) => {
        // * Flag failed responses so `successPlugin` skips wrapping them in `{ success: true, data }`.
        reply.success = false;

        if (reply.sent) {
            req.log.warn({ url: req.url, method: req.method }, 'headers_already_sent');
            return;
        }

        if (hasZodFastifySchemaValidationErrors(err)) {
            try {
                const issues = formatZodValidationErrors(err.validation);

                req.log.info({ url: req.url, method: req.method, issues }, 'validation_error');

                return reply.status(400).send({
                    statusCode: 400,
                    error: 'Bad Request',
                    message: 'Request validation failed',
                    issues,
                    success: false,
                });
            } catch (zErr) {
                req.log.error({ err: zErr, origErr: err }, 'zod_format_failure');
            }
        }

        if (err instanceof AppError) {
            const safeCode = err.statusCode || 500;
            const statusMessage = http.STATUS_CODES[safeCode] ?? 'Internal Server Error';

            if (safeCode >= 500) {
                req.log.error({ err, url: req.url, method: req.method }, 'app_error');
            } else {
                req.log.info({ err, url: req.url, method: req.method }, 'app_http_error');
            }

            return reply.status(safeCode).send({
                statusCode: safeCode,
                error: statusMessage,
                message: err.safeMessage,
                success: false,
            });
        }

        if (isAxiosError(err)) {
            const isTimeout = isHttpTimeoutError(err);
            const statusCode = isTimeout ? 504 : (err.response?.status ?? 502);
            const statusMessage = http.STATUS_CODES[statusCode] ?? 'Bad Gateway';

            const responseData = isObject(err.response?.data) ? err.response.data : null;
            const message = isTimeout
                ? 'Upstream provider request timed out'
                : getMessage(responseData?.message ?? err.message, statusMessage);

            req.log.error({ err, url: req.url, method: req.method }, 'axios_error');

            return reply.status(statusCode).send({
                statusCode,
                error: isDev ? `Axios Error: ${statusMessage}` : statusMessage,
                message,
                success: false,
            });
        }

        try {
            const httpErr: HttpLikeError | null = isObject(err) ? err : null;

            const statusCode =
                typeof httpErr?.statusCode === 'number'
                    ? httpErr.statusCode
                    : typeof httpErr?.status === 'number'
                      ? httpErr.status
                      : 500;

            const safeCode = statusCode || 500;
            const statusMessage = http.STATUS_CODES[safeCode] ?? 'Internal Server Error';

            // ! Never leak internal 5xx error details outside development.
            const message =
                safeCode >= 500 && !isDev
                    ? 'An unexpected error occurred'
                    : getMessage(httpErr?.message, statusMessage);

            if (safeCode >= 500) {
                req.log.error({ err, url: req.url, method: req.method }, 'unhandled_error');
            } else {
                req.log.info({ err, url: req.url, method: req.method }, 'http_error');
            }

            return reply.status(safeCode).send({
                statusCode: safeCode,
                error: statusMessage,
                message,
                success: false,
            });
        } catch (fatalErr) {
            req.log.error({ err: fatalErr, origErr: err }, 'fatal_error_handler_failure');

            return reply.status(500).send({
                statusCode: 500,
                error: 'Internal Server Error',
                message: 'An unexpected error occurred',
                success: false,
            });
        }
    });
};

export default registerErrorHandler;
