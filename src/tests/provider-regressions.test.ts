import type { ApiDiscoveryResponse } from '../types/core/api.model';
import type { LyricsLookupResponse } from '../types/core/lyrics.model';
import type { Paginated } from '../types/core/pagination.model';
import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import assert from 'node:assert/strict';
import { after, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

Object.assign(process.env, {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    CLIENT_URLS: 'http://localhost:3000',
    SAAVN_DECRYPTION_KEY: '01234567',
    GAANA_DECRYPTION_KEY: '0123456789abcdef',
    QOBUZ_APP_ID: 'fixture-app',
    QOBUZ_APP_SECRET: '',
    QOBUZ_USER_ID: '123',
    QOBUZ_USER_AUTH_TOKEN: 'fixture-user-token',
    LRCLIB_BASE_URL: 'https://lyrics.invalid',
    HTTP_TIMEOUT_MS: '1000',
});

const originalAdapter = axios.defaults.adapter;
let upstream: AxiosAdapter = async () => assert.fail('Unexpected upstream request');
axios.defaults.adapter = (config) => upstream(config);

const { default: app } = await import('../app');
const { env } = await import('../config/env');
const { lyricsProviderRegistry } = await import('../providers/lyrics');

after(async () => {
    axios.defaults.adapter = originalAdapter;
    await app.close();
});

const respond = (config: InternalAxiosRequestConfig, data: unknown, status = 200) => ({
    config,
    data,
    status,
    statusText: String(status),
    headers: {},
});

const lyricsUrl = '/api/lyrics?title=Track&artist=Artist';
const record = { id: 1, trackName: 'Track', artistName: 'Artist', duration: 180 };

it('searches for the requested format when the exact LRCLIB result has plain lyrics only', async () => {
    const calls: string[] = [];
    upstream = async (config) => {
        const path = new URL(config.url!).pathname;
        calls.push(path);
        return respond(
            config,
            path.endsWith('/get')
                ? { ...record, plainLyrics: 'Plain lyrics' }
                : [
                      { ...record, plainLyrics: 'Plain lyrics' },
                      { ...record, id: 2, syncedLyrics: '[00:01.00]Timed lyrics' },
                  ]
        );
    };

    const response = await app.inject({ url: `${lyricsUrl}&format=lrc&provider=lrclib` });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json<{ data: LyricsLookupResponse }>().data.meta.provider_id, '2');
    assert.deepEqual(calls, ['/api/get', '/api/search']);
});

it('rejects unrelated LRCLIB fallback results while allowing a matching collaborator', async () => {
    const badTrack = {
        ...record,
        trackName: 'Different track',
        artistName: 'Different artist',
        syncedLyrics: '[00:01.00]Unrelated',
    };
    upstream = async (config) => respond(config, config.url?.endsWith('/get') ? {} : [badTrack]);
    const unrelated = await app.inject({ url: `${lyricsUrl}&provider=lrclib` });
    assert.equal(unrelated.statusCode, 404);

    const goodTrack = { ...record, artistName: 'Artist x Collaborator', syncedLyrics: '[00:01.00]Matched' };
    upstream = async (config) => respond(config, config.url?.endsWith('/get') ? {} : [badTrack, goodTrack]);
    const matched = await app.inject({ url: `${lyricsUrl}&provider=lrclib` });
    assert.equal(matched.statusCode, 200);
    assert.equal(matched.json<{ data: LyricsLookupResponse }>().data.meta.artist, 'Artist x Collaborator');
});

it('distinguishes lyrics misses and upstream failures while permitting recovery', async (test) => {
    for (const provider of Object.values(lyricsProviderRegistry)) {
        if (provider.id !== 'lrclib') test.mock.method(provider, 'isConfigured', () => false);
    }

    upstream = async (config) => {
        const status = config.url?.endsWith('/get') ? 404 : 502;
        throw new AxiosError('Fixture upstream failure', undefined, config, undefined, respond(config, {}, status));
    };
    assert.equal((await app.inject({ url: lyricsUrl })).statusCode, 502);
    assert.equal((await app.inject({ url: '/api/lyrics/search?q=Track' })).statusCode, 502);

    upstream = async (config) => {
        if (config.url?.endsWith('/get')) throw new AxiosError('Fixture timeout', 'ETIMEDOUT', config);
        return respond(config, [{ ...record, syncedLyrics: '[00:01.00]Matched' }]);
    };
    assert.equal((await app.inject({ url: lyricsUrl })).statusCode, 200);

    upstream = async (config) => respond(config, config.url?.endsWith('/get') ? {} : []);
    assert.equal((await app.inject({ url: lyricsUrl })).statusCode, 404);
    const empty = await app.inject({ url: '/api/lyrics/search?q=Track' });
    assert.deepEqual(empty.json<unknown>(), { success: true, data: { items: [], total: 0 } });
});

it('aborts the active lyrics request at the shared deadline', { timeout: 4000 }, async (test) => {
    for (const provider of Object.values(lyricsProviderRegistry)) {
        if (provider.id !== 'lrclib') test.mock.method(provider, 'isConfigured', () => false);
    }
    const signals: AbortSignal[] = [];
    upstream = async (config) => {
        assert.ok(config.signal instanceof AbortSignal);
        signals.push(config.signal);
        await delay(3500, undefined, { signal: config.signal });
        return respond(config, {});
    };
    assert.equal((await app.inject({ url: lyricsUrl })).statusCode, 504);
    assert.equal(signals.length, 1);
    assert.equal(signals[0].aborted, true);
});

it('uses the configured Qobuz app ID on metadata and initializes user auth before native streams', async (test) => {
    const paths: string[] = [];
    let userToken: unknown;
    upstream = async (config) => {
        assert.equal(config.baseURL && new URL(config.baseURL).hostname, 'www.qobuz.com');
        assert.equal(config.headers.get('x-app-id'), 'fixture-app');
        const path = config.url ?? '';
        paths.push(path);
        if (path.endsWith('/getFileUrl')) {
            userToken = config.headers.get('x-user-auth-token');
            return respond(config, { url: 'https://stream.invalid/track', duration: 180 });
        }
        return respond(config, { id: 123, title: 'Track' });
    };

    assert.equal((await app.inject({ url: '/api/songs/123?provider=qobuz' })).statusCode, 200);
    const savedSecret = env.QOBUZ_APP_SECRET;
    env.QOBUZ_APP_SECRET = 'fixture-secret';
    test.after(() => {
        env.QOBUZ_APP_SECRET = savedSecret;
    });
    assert.equal((await app.inject({ url: '/api/songs/123/stream?provider=qobuz' })).statusCode, 200);
    assert.deepEqual(paths, ['/track/get', '/track/getFileUrl']);
    assert.equal(userToken, 'fixture-user-token');
});

it('shares a single Qobuz login across simultaneous stream quality lookups', async (test) => {
    const { logout } = await import('../providers/qobuz/qobuz.auth');
    logout();
    const saved = {
        QOBUZ_APP_SECRET: env.QOBUZ_APP_SECRET,
        QOBUZ_EMAIL: env.QOBUZ_EMAIL,
        QOBUZ_PASSWORD: env.QOBUZ_PASSWORD,
        QOBUZ_USER_AUTH_TOKEN: env.QOBUZ_USER_AUTH_TOKEN,
    };
    Object.assign(env, {
        QOBUZ_APP_SECRET: 'fixture-secret',
        QOBUZ_EMAIL: 'fixture@example.invalid',
        QOBUZ_PASSWORD: 'fixture-password',
        QOBUZ_USER_AUTH_TOKEN: undefined,
    });
    test.after(() => {
        logout();
        Object.assign(env, saved);
    });

    let logins = 0;
    const streamTokens: unknown[] = [];
    upstream = async (config) => {
        if (config.url === '/user/login') {
            logins++;
            await delay(30);
            return respond(config, { user: { id: 123 }, user_auth_token: 'fixture-login-token' });
        }
        assert.equal(config.url, '/track/getFileUrl');
        streamTokens.push(config.headers.get('x-user-auth-token'));
        const { format_id } = config.params as { format_id: string };
        return respond(config, { url: `https://stream.invalid/${format_id}`, duration: 180 });
    };

    const response = await app.inject({ url: '/api/songs/123/streams?provider=qobuz' });
    assert.equal(response.statusCode, 200);
    assert.equal(logins, 1);
    assert.deepEqual(
        streamTokens,
        Array.from({ length: 3 }, () => 'fixture-login-token')
    );
});

it('omits missing batch IDs and returns a gateway error for an incomplete upstream batch', async () => {
    const batch = '/api/songs/batch?provider=qobuz&ids=';
    upstream = async (config) => {
        const { track_id: id } = config.params as { track_id: string };
        if (id === 'missing') {
            throw new AxiosError('Fixture missing', undefined, config, undefined, respond(config, {}, 404));
        }
        if (id === 'slow') throw new AxiosError('Fixture timeout', 'ETIMEDOUT', config);
        return respond(config, { id, title: 'Track' });
    };
    const partial = await app.inject({ url: batch + '123,missing' });
    assert.equal(partial.statusCode, 200);
    assert.deepEqual(
        partial.json<{ data: { id: string }[] }>().data.map(({ id }) => id),
        ['123']
    );
    assert.equal((await app.inject({ url: batch + 'missing' })).statusCode, 404);
    assert.equal((await app.inject({ url: batch + '123,slow' })).statusCode, 504);
});

it('returns the requested offset and limit across Saavn and Gaana page boundaries', async () => {
    type Payload = { data: Paginated<{ id: string }> };
    const saavnPages: number[] = [];
    const gaanaPages: number[] = [];
    upstream = async (config) => {
        const hostname = new URL(config.baseURL!).hostname;
        if (hostname.endsWith('saavn.com')) {
            const { p, n } = config.params as { p: number; n: number };
            saavnPages.push(p);
            const start = (p - 1) * n;
            const results = Array.from({ length: n }, (_, index) => ({ id: String(start + index), title: 'Track' }));
            return respond(config, { start: start + 1, total: 30, results });
        }
        assert.ok(hostname.endsWith('gaana.com'));
        const { page } = config.params as { page: number };
        gaanaPages.push(page);
        const entities = Array.from({ length: page === 0 ? 40 : 2 }, (_, index) => ({
            entity_id: 40 * page + index,
            name: 'Album',
        }));
        return respond(config, { count: 42, eof: page, entities });
    };

    const saavn = await app.inject({ url: '/api/search/songs?q=Track&offset=5&limit=10' });
    const gaana = await app.inject({ url: '/api/browse/new-releases?provider=gaana&language=hindi&offset=39&limit=3' });
    assert.equal(saavn.statusCode, 200);
    assert.equal(gaana.statusCode, 200);
    const saavnPage = saavn.json<Payload>().data;
    const gaanaPage = gaana.json<Payload>().data;
    assert.equal(saavnPage.offset, 5);
    assert.equal(saavnPage.limit, 10);
    assert.deepEqual(
        saavnPage.items.map(({ id }) => Number(id)),
        [5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
    );
    assert.deepEqual(saavnPages, [1, 2]);
    assert.equal(gaanaPage.offset, 39);
    assert.equal(gaanaPage.limit, 3);
    assert.equal(gaanaPage.hasNext, false);
    assert.deepEqual(
        gaanaPage.items.map(({ id }) => Number(id)),
        [39, 40, 41]
    );
    assert.deepEqual(gaanaPages, [0, 1]);
});

it('slices fixed Saavn artist pages and requested-size playlist pages consistently', async () => {
    type Payload = { data: Paginated<{ id: string }> };
    const calls: [string, number][] = [];
    const tracks = (start: number, count: number) =>
        Array.from({ length: count }, (_, index) => ({ id: String(start + index), title: 'Track' }));
    upstream = async (config) => {
        const {
            __call: endpoint,
            page,
            p,
            n,
        } = config.params as {
            __call: string;
            page: number;
            p: number;
            n: number;
        };
        if (endpoint === 'artist.getArtistMoreSong') {
            calls.push([endpoint, page]);
            return respond(config, {
                artistId: '123',
                name: 'Artist',
                topSongs: { songs: tracks(page * 3, page === 0 ? 3 : 2), total: 5, last_page: page === 1 },
            });
        }
        assert.equal(endpoint, 'playlist.getDetails');
        calls.push([endpoint, p]);
        const start = (p - 1) * n;
        return respond(config, {
            id: '123',
            title: 'Playlist',
            list_count: 5,
            list: tracks(start, Math.min(n, 5 - start)),
        });
    };

    const artist = await app.inject({ url: '/api/artists/123/songs?offset=2&limit=3' });
    const playlist = await app.inject({ url: '/api/playlists/123/songs?offset=1&limit=3' });
    assert.equal(artist.statusCode, 200);
    assert.equal(playlist.statusCode, 200);
    assert.deepEqual(
        artist.json<Payload>().data.items.map(({ id }) => id),
        ['2', '3', '4']
    );
    assert.deepEqual(
        playlist.json<Payload>().data.items.map(({ id }) => id),
        ['1', '2', '3']
    );
    assert.deepEqual(calls, [
        ['artist.getArtistMoreSong', 0],
        ['artist.getArtistMoreSong', 1],
        ['playlist.getDetails', 1],
        ['playlist.getDetails', 2],
    ]);
});

it('advertises registered lyrics routes and marks Qobuz song suggestions unsupported', async () => {
    const response = await app.inject({ url: '/api' });
    assert.equal(response.statusCode, 200);
    const routes = response.json<ApiDiscoveryResponse>().data.features.flatMap((feature) => feature.routes);
    for (const url of ['/api/lyrics', '/api/lyrics/search']) {
        assert.ok(app.hasRoute({ method: 'GET', url }));
        assert.equal(routes.find((route) => route.path === url)?.lyricsProviders?.lrclib, 'supported');
    }
    const suggestions = routes.find((route) => route.path === '/api/songs/:id/suggestions');
    assert.equal(typeof suggestions?.providers.qobuz === 'object' && suggestions.providers.qobuz.status, 'unsupported');
    assert.equal((await app.inject({ url: '/api/songs/123/suggestions?provider=qobuz' })).statusCode, 501);
});
