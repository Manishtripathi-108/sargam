import app from '../app';
import { selectBestLyricsHit } from '../providers/lyrics';
import { buildUnifiedLyrics } from '../utils/lyrics.utils';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';

describe('lyrics aggregation ranking', () => {
    it('prioritizes syllable > word > line > unsynced > instrumental', () => {
        const plain = buildUnifiedLyrics({
            source: 'lrclib',
            syncType: 'unsynced',
            lines: [{ text: 'plain', start_ms: null, end_ms: null }],
        });
        const line = buildUnifiedLyrics({
            source: 'lrclib',
            syncType: 'line',
            lines: [{ text: 'line', start_ms: 1000, end_ms: null }],
        });
        const word = buildUnifiedLyrics({
            source: 'simpmusic',
            syncType: 'word',
            lines: [
                { text: 'word', start_ms: 1000, end_ms: 1500, words: [{ text: 'word', start_ms: 1000, end_ms: 1500 }] },
            ],
        });
        const syllable = buildUnifiedLyrics({
            source: 'betterlyrics',
            syncType: 'syllable',
            lines: [
                {
                    text: 'syllable',
                    start_ms: 1000,
                    end_ms: 1500,
                    words: [
                        {
                            text: 'syllable',
                            start_ms: 1000,
                            end_ms: 1500,
                            syllables: [
                                { text: 'syl', start_ms: 1000, end_ms: 1200 },
                                { text: 'lable', start_ms: 1200, end_ms: 1500 },
                            ],
                        },
                    ],
                },
            ],
        });
        const instrumental = buildUnifiedLyrics({
            source: 'lrclib',
            syncType: 'unsynced',
            instrumental: true,
            lines: [],
        });

        assert.equal(selectBestLyricsHit([plain, line, word, syllable, instrumental])?.source, 'betterlyrics');
        assert.equal(selectBestLyricsHit([plain, line, word])?.source, 'simpmusic');
        assert.equal(selectBestLyricsHit([plain, line])?.source, 'lrclib');
        assert.equal(selectBestLyricsHit([plain, line])?.sync_type, 'line');
        assert.equal(selectBestLyricsHit([plain, instrumental])?.instrumental, false);
        assert.equal(selectBestLyricsHit([instrumental])?.instrumental, true);
        assert.equal(selectBestLyricsHit([plain], { syncedOnly: true }), null);
    });

    it('breaks equal-tier ties deterministically and prefers simpmusic when videoId is provided', () => {
        const lrclibWord = buildUnifiedLyrics({
            source: 'lrclib',
            syncType: 'word',
            lines: [
                { text: 'word', start_ms: 1000, end_ms: 1500, words: [{ text: 'word', start_ms: 1000, end_ms: 1500 }] },
            ],
        });
        const simpWord = buildUnifiedLyrics({
            source: 'simpmusic',
            syncType: 'word',
            lines: [
                { text: 'word', start_ms: 1000, end_ms: 1500, words: [{ text: 'word', start_ms: 1000, end_ms: 1500 }] },
            ],
        });

        assert.equal(selectBestLyricsHit([simpWord, lrclibWord], { hasVideoId: false })?.source, 'lrclib');
        assert.equal(selectBestLyricsHit([simpWord, lrclibWord], { hasVideoId: true })?.source, 'simpmusic');
    });
});

describe('lyrics API routes - validation & capability checks', () => {
    after(async () => {
        await app.close();
    });

    it('GET /api/lyrics/sources returns all 6 registered providers', async () => {
        const res = await app.inject({ method: 'GET', url: '/api/lyrics/sources' });
        assert.equal(res.statusCode, 200);
        const body = res.json<{ success: boolean; data: Array<{ id: string }> }>();
        assert.equal(body.success, true);
        assert.deepEqual(
            body.data.map((s) => s.id),
            ['betterlyrics', 'paxsenix', 'lyricsplus', 'lrclib', 'musixmatch', 'simpmusic']
        );
    });

    it('GET /api/lyrics validates missing track, invalid sources list, and source-specific requirements', async () => {
        const missingTrack = await app.inject({ method: 'GET', url: '/api/lyrics?artist=The+Weeknd' });
        assert.equal(missingTrack.statusCode, 400);

        const badSourceList = await app.inject({
            method: 'GET',
            url: '/api/lyrics?track=Blinding+Lights&sources=invalid_source',
        });
        assert.equal(badSourceList.statusCode, 400);

        const simpNoVideoId = await app.inject({
            method: 'GET',
            url: '/api/lyrics?track=Blinding+Lights&source=simpmusic',
        });
        assert.equal(simpNoVideoId.statusCode, 400);

        const mxmUnconfigured = await app.inject({
            method: 'GET',
            url: '/api/lyrics?track=Blinding+Lights&source=musixmatch',
        });
        if (!process.env.MUSIXMATCH_SECRET) {
            assert.equal(mxmUnconfigured.statusCode, 501);
        }
    });

    it('GET /api/lyrics/search and /api/lyrics/:id validate query and path parameters', async () => {
        const badSearch = await app.inject({ method: 'GET', url: '/api/lyrics/search' });
        assert.equal(badSearch.statusCode, 400);

        const badLrcId = await app.inject({ method: 'GET', url: '/api/lyrics/not-a-number?source=lrclib' });
        assert.equal(badLrcId.statusCode, 400);

        const unsupportedById = await app.inject({ method: 'GET', url: '/api/lyrics/123?source=betterlyrics' });
        assert.equal(unsupportedById.statusCode, 501);
    });

    it('leaves existing GET /api/songs/:id/lyrics untouched for tidal', async () => {
        const res = await app.inject({ method: 'GET', url: '/api/songs/123/lyrics?provider=tidal' });
        assert.equal(res.statusCode, 501);
    });
});
