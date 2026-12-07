import app from '../app';
import { lyricsProviderRegistry, scoreLyricsDocument, selectBestLyricsDocument } from '../providers/lyrics';
import { buildNormalizedLyrics } from '../utils';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';

describe('lyrics orchestration ranking & format selection', () => {
    it('prioritizes syllable > word > line > unsynced > empty instrumental and avoids plain when synced exists', () => {
        const plain = buildNormalizedLyrics({
            provider: 'lrclib',
            syncLevel: 'unsynced',
            lines: [{ text: 'plain line' }],
        });
        const line = buildNormalizedLyrics({
            provider: 'lrclib',
            syncLevel: 'line',
            lines: [{ text: 'line', start_ms: 1_000 }],
        });
        const word = buildNormalizedLyrics({
            provider: 'kugou',
            syncLevel: 'word',
            lines: [
                {
                    text: 'word',
                    start_ms: 1_000,
                    end_ms: 1_500,
                    words: [{ text: 'word', start_ms: 1_000, end_ms: 1_500 }],
                },
            ],
        });
        const syllable = buildNormalizedLyrics({
            provider: 'applemusic',
            syncLevel: 'syllable',
            ttmlXml: '<tt/>',
            lines: [
                {
                    text: 'syllable',
                    start_ms: 1_000,
                    end_ms: 1_500,
                    words: [
                        {
                            text: 'syllable',
                            start_ms: 1_000,
                            end_ms: 1_500,
                            syllables: [
                                { text: 'syl', start_ms: 1_000, end_ms: 1_200 },
                                { text: 'lable', start_ms: 1_200, end_ms: 1_500 },
                            ],
                        },
                    ],
                },
            ],
        });
        const instrumental = buildNormalizedLyrics({
            provider: 'lrclib',
            syncLevel: 'unsynced',
            instrumental: true,
            lines: [],
        });

        assert.equal(
            selectBestLyricsDocument([plain, line, word, syllable, instrumental], 'structured')?.provider,
            'applemusic'
        );
        assert.equal(selectBestLyricsDocument([plain, line, word], 'elrc')?.provider, 'kugou');
        assert.equal(selectBestLyricsDocument([plain, line], 'lrc')?.provider, 'lrclib');
        assert.equal(selectBestLyricsDocument([plain, instrumental], 'plain')?.instrumental, false);
        assert.equal(selectBestLyricsDocument([plain], 'lrc'), null);
        assert.equal(selectBestLyricsDocument([line], 'elrc'), null);
        assert.equal(selectBestLyricsDocument([word, syllable], 'ttml')?.provider, 'applemusic');
        assert.ok(scoreLyricsDocument(word) > scoreLyricsDocument(line));
    });

    it('keeps direct providers configured while gating credential and fallback providers cleanly', () => {
        assert.equal(lyricsProviderRegistry.lrclib.tier, 'direct');
        assert.equal(lyricsProviderRegistry.qqmusic.tier, 'direct');
        assert.equal(lyricsProviderRegistry.kugou.tier, 'direct');
        assert.equal(lyricsProviderRegistry.lrclib.isConfigured(), true);
        assert.equal(lyricsProviderRegistry.qqmusic.isConfigured(), true);
        assert.equal(lyricsProviderRegistry.kugou.isConfigured(), true);

        if (!process.env.APPLE_MUSIC_AUTH_TOKEN && !process.env.APPLE_MUSIC_ANDROID_AUTH_TOKEN) {
            assert.equal(lyricsProviderRegistry.applemusic.isConfigured(), false);
        }
        if (!process.env.BETTER_LYRICS_BASE_URL) {
            assert.equal(lyricsProviderRegistry.betterlyrics.isConfigured(), false);
        }
        if (!process.env.LYRICS_PLUS_MIRRORS) {
            assert.equal(lyricsProviderRegistry.lyricsplus.isConfigured(), false);
        }
        if (!process.env.KPOE_MIRRORS) {
            assert.equal(lyricsProviderRegistry.kpoe.isConfigured(), false);
        }
    });
});

describe('lyrics API routes - GET contracts & validation', () => {
    after(async () => {
        await app.close();
    });

    it('GET /api/lyrics validates required title, artist, format, and provider readiness', async () => {
        const missingTitle = await app.inject({ method: 'GET', url: '/api/lyrics?artist=The+Weeknd' });
        assert.equal(missingTitle.statusCode, 400);

        const missingArtist = await app.inject({ method: 'GET', url: '/api/lyrics?title=Blinding+Lights' });
        assert.equal(missingArtist.statusCode, 400);

        const invalidFormat = await app.inject({
            method: 'GET',
            url: '/api/lyrics?title=Blinding+Lights&artist=The+Weeknd&format=srt',
        });
        assert.equal(invalidFormat.statusCode, 400);

        const unsupportedFormat = await app.inject({
            method: 'GET',
            url: '/api/lyrics?title=Blinding+Lights&artist=The+Weeknd&provider=lrclib&format=ttml',
        });
        assert.equal(unsupportedFormat.statusCode, 404);

        const unconfiguredCredential = await app.inject({
            method: 'GET',
            url: '/api/lyrics?title=Blinding+Lights&artist=The+Weeknd&provider=musixmatch',
        });
        if (!process.env.MUSIXMATCH_SECRET) {
            assert.equal(unconfiguredCredential.statusCode, 501);
        }

        const unconfiguredFallback = await app.inject({
            method: 'GET',
            url: '/api/lyrics?title=Blinding+Lights&artist=The+Weeknd&provider=betterlyrics',
        });
        if (!process.env.BETTER_LYRICS_BASE_URL) {
            assert.equal(unconfiguredFallback.statusCode, 501);
        }
    });

    it('GET /api/lyrics/search validates query parameters', async () => {
        const missingQuery = await app.inject({ method: 'GET', url: '/api/lyrics/search' });
        assert.equal(missingQuery.statusCode, 400);
    });

    it('leaves existing GET /api/songs/:id/lyrics untouched', async () => {
        const res = await app.inject({ method: 'GET', url: '/api/songs/123/lyrics?provider=tidal' });
        assert.equal(res.statusCode, 501);
    });
});
