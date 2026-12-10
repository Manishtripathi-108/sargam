import type { ApiDiscoveryResponse } from '../types/core/api.model';
import type { LyricsLookupResponse } from '../types/core/lyrics.model';
import type { Paginated } from '../types/core/pagination.model';
import { lyricsQuery, lyricsSearchQuery } from '../validators/common.validators';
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

it('normalizes optional millisecond durations identically for lyrics lookup and search', () => {
    for (const schema of [lyricsQuery, lyricsSearchQuery]) {
        const metadata = { title: 'Track', q: 'Track', artist: 'Artist' };
        for (const duration of [undefined, '', ' ']) {
            assert.equal(schema.parse({ ...metadata, duration }).duration, undefined);
        }
        for (const duration of [0, -1, 0.2, 86_400_001, 'NaN', 'Infinity', true, ['1000']]) {
            assert.equal(schema.safeParse({ ...metadata, duration }).success, false);
        }
        for (const duration of [1, 86_400_000]) {
            assert.equal(schema.parse({ ...metadata, duration }).duration, duration);
        }
        assert.equal(schema.parse({ ...metadata, duration: ' 180000.7 ' }).duration, 180001);
    }
});

it('starts both KuGou lookups before either settles and downloads only the eligible fallback', async () => {
    const bothStarted = Promise.withResolvers<void>();
    const searches: string[] = [];
    const downloads: string[] = [];
    const calls: InternalAxiosRequestConfig[] = [];
    const candidate = { id: 'fallback', accesskey: 'fixture', song: 'Track', duration: 180001 };
    upstream = async (config) => {
        calls.push(config);
        const params = config.params as { id: string; keyword: string };
        if (config.url === '/download') {
            downloads.push(params.id);
            return respond(config, {});
        }
        searches.push(params.keyword);
        if (searches.length === 2) bothStarted.resolve();
        await bothStarted.promise;
        const tooLong = { ...candidate, id: 'wrong-version', duration: 220000 };
        return respond(config, { candidates: [params.keyword === 'Artist - Track' ? tooLong : candidate] });
    };

    await app.inject({ url: `${lyricsUrl}&provider=kugou&duration=180000.7` });
    assert.deepEqual(searches, ['Artist - Track', 'Track Artist']);
    assert.deepEqual(downloads, ['fallback']);
    for (const config of calls) {
        assert.ok(config.headers.get('User-Agent'));
        assert.ok(config.headers.get('Accept-Language'));
        assert.equal(config.headers.get('Content-Type'), undefined);
        if (config.url === '/search') assert.equal((config.params as { duration: number }).duration, 180001);
    }
});

it('returns preferred KuGou search results and cancels the pending alternate', async () => {
    const alternateStarted = Promise.withResolvers<void>();
    let alternateSignal: AbortSignal | undefined;
    upstream = async (config) => {
        if ((config.params as { keyword: string }).keyword === 'Artist - Track') {
            await alternateStarted.promise;
            return respond(config, { candidates: [{ id: 'preferred', song: 'Track', duration: 0 }] });
        }
        assert.ok(config.signal instanceof AbortSignal);
        alternateSignal = config.signal;
        alternateStarted.resolve();
        await delay(5000, undefined, { signal: config.signal });
        return respond(config, {});
    };
    const hits = await lyricsProviderRegistry.kugou.search!(
        { q: 'Track', artist: 'Artist' },
        AbortSignal.timeout(1000)
    );
    assert.deepEqual(
        hits.map((item) => item.id),
        ['preferred']
    );
    assert.equal(hits[0].duration_ms, undefined);
    assert.ok(alternateSignal?.aborted);
});

it('recovers from a failed KuGou keyword and distinguishes an outage from empty results', async () => {
    upstream = async (config) => {
        if ((config.params as { keyword: string }).keyword === 'Artist - Track') {
            throw new AxiosError('Fixture timeout', 'ETIMEDOUT', config);
        }
        return respond(config, { candidates: [{ id: 'fallback', song: 'Track' }] });
    };
    const hits = await lyricsProviderRegistry.kugou.search!({ q: 'Track', artist: 'Artist' });
    assert.deepEqual(
        hits.map((item) => item.id),
        ['fallback']
    );

    upstream = async () => {
        throw new AxiosError('Fixture upstream failure', 'ERR_NETWORK');
    };
    assert.equal((await app.inject({ url: `${lyricsUrl}&provider=kugou` })).statusCode, 502);
    upstream = async (config) => respond(config, { candidates: [] });
    assert.equal((await app.inject({ url: `${lyricsUrl}&provider=kugou` })).statusCode, 404);
});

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

it('overlaps Deezer session renewal with catalog search and uses the JWT only for the matched track', async (test) => {
    const previous = env.DEEZER_ARL;
    env.DEEZER_ARL = 'fixture';
    test.after(() => {
        env.DEEZER_ARL = previous;
    });
    const catalogStarted = Promise.withResolvers<void>();
    const requests: InternalAxiosRequestConfig[] = [];
    upstream = async (config) => {
        requests.push(config);
        const host = new URL(config.url!).hostname;
        if (host === 'auth.deezer.com') {
            await catalogStarted.promise;
            return respond(config, { jwt: 'fixture-jwt' });
        }
        if (host === 'api.deezer.com') {
            catalogStarted.resolve();
            return respond(config, { data: [{ id: 42, title: 'Track', duration: 180 }] });
        }
        return respond(config, { data: { track: { lyrics: { text: 'Fixture lyrics' } } } });
    };
    const response = await app.inject({ url: `${lyricsUrl}&provider=deezer&format=plain` });
    assert.equal(response.statusCode, 200);
    const graph = requests.at(-1)!;
    assert.equal(graph.headers.get('Authorization'), 'Bearer fixture-jwt');
    assert.equal(graph.headers.get('Content-Type'), 'application/json');
    assert.equal(response.json<{ data: LyricsLookupResponse }>().data.meta.duration_ms, 180000);
    for (const req of requests.filter((r) => r.method === 'get')) {
        assert.ok(req.headers.get('Accept-Language'));
        assert.equal(req.headers.get('Cookie'), undefined);
        assert.equal(req.headers.get('Authorization'), undefined);
        assert.equal(req.headers.get('Content-Type'), undefined);
    }
});

it('uses native Android headers for QQ RPC and browser headers for its Smartbox fallback', async () => {
    const calls: InternalAxiosRequestConfig[] = [];
    upstream = async (config) => {
        calls.push(config);
        const data = config.method === 'post' ? {} : { data: { song: { itemlist: [{ mid: '123', name: 'Track' }] } } };
        return respond(config, data);
    };
    const rows = await lyricsProviderRegistry.qqmusic.search!({ q: 'Track' });
    assert.equal(rows[0]?.id, '123');
    const rpc = calls.find((c) => c.method === 'post')!;
    assert.match(String(rpc.headers.get('User-Agent')), /QQMusic/);
    assert.equal(rpc.headers.get('Accept-Language'), undefined);
    assert.equal(rpc.headers.get('Content-Type'), 'application/json');
    const web = calls.find((c) => c.method === 'get')!;
    assert.ok(web.headers.get('Accept-Language'));
    assert.equal(web.headers.get('Content-Type'), undefined);
});

it('uses browser headers for Apple web subscribers and the native identity for Android subscribers', async (test) => {
    const saved = {
        APPLE_MUSIC_AUTH_TOKEN: env.APPLE_MUSIC_AUTH_TOKEN,
        APPLE_MUSIC_ANDROID_AUTH_TOKEN: env.APPLE_MUSIC_ANDROID_AUTH_TOKEN,
        APPLE_MUSIC_DEV_TOKEN: env.APPLE_MUSIC_DEV_TOKEN,
    };
    test.after(() => {
        Object.assign(env, saved);
    });
    env.APPLE_MUSIC_AUTH_TOKEN = 'fixture-web';
    env.APPLE_MUSIC_DEV_TOKEN = 'fixture-dev';
    const calls: InternalAxiosRequestConfig[] = [];
    upstream = async (config) => {
        calls.push(config);
        return respond(config, { results: { songs: { data: [{ id: '42', attributes: { name: 'Track' } }] } } });
    };
    for (const android of [undefined, 'fixture-android']) {
        env.APPLE_MUSIC_ANDROID_AUTH_TOKEN = android;
        const hits = await lyricsProviderRegistry.applemusic.search!({ q: 'Track' });
        assert.equal(hits[0]?.id, '42');
        const headers = calls.at(-1)!.headers;
        assert.equal(headers.get('Authorization'), `Bearer ${android ?? 'fixture-dev'}`);
        assert.equal(Boolean(headers.get('Accept-Language')), !android);
        assert.equal(headers.get('music-user-token'), android ? undefined : 'fixture-web');
        assert.equal(headers.get('Content-Type'), undefined);
    }
});

it('sends Spotify client credentials as a form and confines session cookies to the web player', async (test) => {
    const saved = {
        SPOTIFY_COOKIE: env.SPOTIFY_COOKIE,
        SPOTIFY_CLIENT_ID: env.SPOTIFY_CLIENT_ID,
        SPOTIFY_CLIENT_SECRET: env.SPOTIFY_CLIENT_SECRET,
        SPOTIFY_SECRETS_URL: env.SPOTIFY_SECRETS_URL,
    };
    test.after(() => {
        Object.assign(env, saved);
    });
    Object.assign(env, {
        SPOTIFY_COOKIE: 'fixture',
        SPOTIFY_CLIENT_ID: 'test',
        SPOTIFY_CLIENT_SECRET: 'test',
        SPOTIFY_SECRETS_URL: undefined,
    });
    const calls: InternalAxiosRequestConfig[] = [];
    upstream = async (config) => {
        calls.push(config);
        const host = new URL(config.url!).hostname;
        if (host === 'accounts.spotify.com') return respond(config, { access_token: 'fixture-catalog' });
        if (host === 'open.spotify.com') return respond(config, { accessToken: 'fixture-player' });
        return respond(config, { tracks: { items: [{ id: '42', name: 'Track' }] } });
    };
    const hits = await lyricsProviderRegistry.spotify.search!({ q: 'Track' });
    assert.equal(hits[0]?.id, '42');
    const form = calls.find((req) => req.method === 'post')!;
    assert.match(String(form.headers.get('Content-Type')), /^application\/x-www-form-urlencoded/);
    assert.equal(form.data, 'grant_type=client_credentials');
    const search = calls.at(-1)!;
    assert.equal(search.headers.get('Authorization'), 'Bearer fixture-catalog');
    assert.equal(search.headers.get('Cookie'), undefined);
    assert.ok(search.headers.get('Accept-Language'));
});

it('prefers Musixmatch word timing when faster subtitles are also available', async (test) => {
    const saved = env.MUSIXMATCH_SECRET;
    env.MUSIXMATCH_SECRET = 'fixture';
    test.after(() => {
        env.MUSIXMATCH_SECRET = saved;
    });
    const subtitlesStarted = Promise.withResolvers<void>();
    const paths: string[] = [];
    upstream = async (config) => {
        const path = new URL(config.url!).pathname.split('/').at(-1)!;
        paths.push(path);
        let body: unknown;
        if (path === 'token.get') body = { user_token: 'fixture' };
        if (path === 'track.search')
            body = {
                track_list: [
                    { track: { track_id: 1, track_name: 'Track', has_richsync: 1, has_subtitles: 1, has_lyrics: 1 } },
                ],
            };
        if (path === 'track.richsync.get') {
            await subtitlesStarted.promise;
            body = { richsync: { richsync_body: JSON.stringify([{ ts: 0, te: 1, l: [{ c: 'Word', o: 0 }] }]) } };
        }
        if (path === 'track.subtitle.get') {
            subtitlesStarted.resolve();
            body = { subtitle: { subtitle_body: JSON.stringify([{ text: 'Line', time: { total: 0 } }]) } };
        }
        return respond(config, { message: { header: { status_code: 200 }, body } });
    };
    const res = await app.inject({ url: `${lyricsUrl}&provider=musixmatch&format=structured` });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json<{ data: LyricsLookupResponse }>().data.lyrics.sync_level, 'word');
    assert.deepEqual(paths, ['token.get', 'track.search', 'track.richsync.get', 'track.subtitle.get']);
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
    assert.equal(signals.length, 2);
    assert.ok(signals.every((signal) => signal.aborted));
});

it('uses a usable LRCLIB search hit before a stalled exact lookup consumes the deadline', async () => {
    let exactSignal: AbortSignal | undefined;
    upstream = async (config) => {
        if (config.url?.endsWith('/get')) {
            assert.ok(config.signal instanceof AbortSignal);
            exactSignal = config.signal;
            await delay(3500, undefined, { signal: config.signal });
            return respond(config, {});
        }
        return respond(config, [{ ...record, syncedLyrics: '[00:01.00]Matched' }]);
    };
    const result = await app.inject({ url: `${lyricsUrl}&provider=lrclib` });
    assert.equal(result.statusCode, 200);
    assert.ok(exactSignal?.aborted);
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
