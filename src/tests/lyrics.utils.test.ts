import { parseKrcDocument, decryptKrc } from '../providers/lyrics/direct/kugou.parser';
import { processQQMusicLyricPayload, decryptQrc, signQQPayload } from '../providers/lyrics/direct/qqmusic.crypto';
import { parseQQMusicLyrics } from '../providers/lyrics/direct/qqmusic.parser';
import {
    buildNormalizedLyrics,
    canServeLyricsFormat,
    decodeTextEntities,
    detectRtl,
    parseEnhancedLrc,
    parseLrc,
    parseLrcLibFile,
    parseLrcTimestampMs,
    parsePlainLyrics,
    parseTtml,
    parseTtmlTimeMs,
    scoreTrackMatch,
    serializeLyricsResponse,
    simplifyTrackName,
    splitBackgroundVocals,
} from '../utils';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';

const wrapTtml = (body: string, extraHead = '', attrs = 'itunes:timing="Word" xml:lang="en"'): string =>
    `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" ${attrs}>` +
    `<head><metadata>${extraHead}</metadata></head>` +
    `<body><div>${body}</div></body></tt>`;

describe('lyrics utils - entities, timestamps & normalization', () => {
    it('scores recording metadata independently and penalizes duration differences beyond ten seconds', () => {
        const title = { candidateTitle: 'Hello', queryTitle: ' hello ' };
        assert.equal(scoreTrackMatch({ ...title, candidateTitle: 'Hello (Official Video)' }), 65);
        assert.equal(scoreTrackMatch({ ...title, candidateTitle: 'Hello Again' }), 40);
        assert.equal(scoreTrackMatch({ candidateTitle: ' ', queryTitle: '' }), 0);
        const track = {
            ...title,
            queryIsrc: 'US123',
            candidateIsrc: ' us123 ',
            queryArtist: 'Singer',
            candidateArtist: 'Singer & Guest',
            queryAlbum: 'Album',
            candidateAlbum: 'Album',
            queryDurationMs: 180000,
        };
        const base = 80 + 120 + 40 + 15;
        for (const [delta, points] of [
            [2000, 30],
            [5000, 15],
            [10000, 5],
            [11000, -11],
            [60000, -40],
        ]) {
            assert.equal(scoreTrackMatch({ ...track, candidateDurationMs: 180000 + delta }), base + points);
        }
        assert.equal(scoreTrackMatch({ ...track, candidateDurationMs: 0 }), base);
    });

    it('decodes HTML/XML entities once without double-decoding &amp;', () => {
        assert.equal(decodeTextEntities('don&#x27;t &amp;#x27; &quot;stop&quot;&nbsp;now'), `don't &#x27; "stop" now`);
    });

    it('parses LRC timestamps in mm:ss, mm:ss.xx, and mm:ss.xxx', () => {
        assert.equal(parseLrcTimestampMs('00:12.34'), 12_340);
        assert.equal(parseLrcTimestampMs('01:02'), 62_000);
        assert.equal(parseLrcTimestampMs('01:02.345'), 62_345);
        assert.equal(parseLrcTimestampMs('invalid'), null);
    });

    it('parses TTML clock values across supported formats', () => {
        assert.equal(parseTtmlTimeMs('27.395'), 27_395);
        assert.equal(parseTtmlTimeMs('1:05.20'), 65_200);
        assert.equal(parseTtmlTimeMs('1:02:03.4'), 3_723_400);
        assert.equal(parseTtmlTimeMs('900ms'), 900);
        assert.equal(parseTtmlTimeMs('12s'), 12_000);
        assert.equal(parseTtmlTimeMs(''), null);
        assert.equal(parseTtmlTimeMs(null), null);
    });

    it('detects right-to-left scripts and simplifies noisy track titles', () => {
        assert.equal(detectRtl('أديني جيت'), true);
        assert.equal(detectRtl('Blinding Lights'), false);
        assert.equal(simplifyTrackName('Blinding Lights (Remastered 2020) - Radio Edit'), 'Blinding Lights');
        assert.equal(simplifyTrackName('Kesariya (From "Brahmastra")'), 'Kesariya');
    });
});

describe('lyrics utils - LRC, eLRC & LRCLIB YAML', () => {
    it('parses standard LRC, multi-timestamp lines, tags, and instrumental breaks', () => {
        const raw = [
            '[ti:Sample Song]',
            '[ar:Sample Artist]',
            '[al:Sample Album]',
            '[00:30.00]First sung line',
            '[00:32.00][01:00.00]Chorus line',
            '[00:34.00]',
            '[00:42.00]After break',
        ].join('\n');

        const parsed = parseLrc(raw);
        assert.equal(parsed.hasWordSync, false);
        assert.equal(parsed.tags.title, 'Sample Song');
        assert.equal(parsed.lines[0].is_instrumental, true);

        const sung = parsed.lines.filter((l) => !l.is_instrumental);
        assert.deepEqual(
            sung.map((l) => [l.start_ms, l.text]),
            [
                [30_000, 'First sung line'],
                [32_000, 'Chorus line'],
                [42_000, 'After break'],
                [60_000, 'Chorus line'],
            ]
        );
    });

    it('parses A2 enhanced LRC words, terminators, and [bg:] vocals', () => {
        const raw = [
            '[00:27.39]<00:27.39>I <00:27.54>been <00:27.74>tryna<00:28.10>',
            '[bg: <00:28.20>(ooh)<00:28.80>]',
            '[00:30.00]<00:30.00>don&#x27;t <00:30.40>stop',
        ].join('\n');

        const enhanced = parseEnhancedLrc(raw);
        assert.ok(enhanced);
        assert.equal(enhanced.hasWordSync, true);

        const sung = enhanced.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung.length, 2);
        assert.equal(sung[0].words?.[2].end_ms, 28_100);
        assert.equal(sung[0].background?.text, '(ooh)');
        assert.equal(sung[1].text, "don't stop");
        assert.equal(parseEnhancedLrc('[00:01.00]line only'), null);
    });

    it('parses LRCLIB v1 YAML lyricsfile with syllable gluing', () => {
        const yaml = [
            'version: "1.0"',
            'metadata:',
            '  duration_ms: 200040',
            'lines:',
            '- text: "long enough "',
            '  start_ms: 31498',
            '  end_ms: 32529',
            '  words:',
            '  - text: "long "',
            '    start_ms: 31498',
            '    end_ms: 31839',
            '  - text: e',
            '    start_ms: 31839',
            '    end_ms: 31996',
            '  - text: "nough "',
            '    start_ms: 31996',
            '    end_ms: 32529',
        ].join('\n');

        const parsed = parseLrcLibFile(yaml);
        assert.ok(parsed);
        assert.equal(parsed.durationMs, 200_040);
        assert.equal(parsed.syllableSynced, true);
        const sung = parsed.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung[0].words?.[1].text, 'enough');
        assert.equal(sung[0].words?.[1].syllables?.length, 2);
    });
});

describe('lyrics utils - TTML, Kugou KRC & QQ QRC parsers', () => {
    it('parses TTML syllables, x-bg vocals, agents, sections, and translations', () => {
        const xml = wrapTtml(
            '<p begin="27.395" end="28.960" itunes:key="L1" ttm:agent="v1">' +
                '<span begin="27.395" end="27.549">I </span>' +
                '<span begin="27.549" end="27.740">been </span>' +
                '<span begin="27.740" end="28.000">e</span>' +
                '<span begin="28.000" end="28.300">nough</span>' +
                '<span ttm:role="x-bg" begin="28.400" end="28.900"><span begin="28.400" end="28.900">(ooh)</span></span>' +
                '</p>',
            '<ttm:agent type="person" xml:id="v1"><ttm:name type="full">Vocal 1</ttm:name></ttm:agent>'
        );

        const parsed = parseTtml(xml);
        assert.ok(parsed);
        assert.equal(parsed.sync_level, 'syllable');
        assert.equal(parsed.agents[0]?.name, 'Vocal 1');
        const sung = parsed.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung[0].words?.[2].text, 'enough');
        assert.equal(sung[0].words?.[2].syllables?.length, 2);
        assert.equal(sung[0].background?.text, '(ooh)');
        assert.equal(parseTtml('<tt><body>unclosed'), null);
    });

    it('decrypts and parses Kugou KRC word timings and filters credit headers', () => {
        const krcRaw = [
            '[ti:Sample]',
            '[ar:Artist]',
            '[offset:100]',
            '[0,1000]<0,500,0>Sample <500,500,0>- Artist',
            '[1000,1000]<0,400,0>Lyrics by：<400,400,0>Writer',
            '[2000,2000]<0,300,0>Hel<300,400,0>lo <700,500,0>world',
            `[language:${Buffer.from(JSON.stringify({ content: [{ type: 1, lyricContent: [['title'], ['credit'], ['translated lyric']] }] })).toString('base64')}]`,
        ].join('\n');

        const KRC_KEY = [
            0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69,
        ];
        const compressed = zlib.deflateSync(Buffer.from(krcRaw, 'utf8'));
        const encrypted = Buffer.alloc(compressed.length);
        for (let i = 0; i < compressed.length; i++) encrypted[i] = compressed[i] ^ KRC_KEY[i % KRC_KEY.length];
        const b64 = Buffer.concat([Buffer.from('krc1'), encrypted]).toString('base64');

        const decrypted = decryptKrc(b64);
        assert.equal(decrypted, krcRaw);

        const doc = parseKrcDocument(krcRaw, { providerId: '123' });
        assert.ok(doc);
        assert.equal(doc.sync_level, 'syllable');
        const sung = doc.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung.length, 1);
        assert.equal(sung[0].text, 'Hello world');
        assert.equal(sung[0].translation, 'translated lyric');
        const withIntro = parseKrcDocument(krcRaw.replace('[2000,2000]', '[20000,2000]'), { providerId: '123' });
        assert.ok(withIntro?.lines[0].is_instrumental);
        assert.deepEqual(withIntro.metadata.translations?.[0].lines, [{ line_index: 1, text: 'translated lyric' }]);
        assert.equal(sung[0].start_ms, 2_100);
        assert.equal(sung[0].words?.[0].syllables?.length, 2);
    });

    it('signs QQ payloads, decrypts TripleDES QRC hex, and parses multi-vocal QRC lines', () => {
        const sig = signQQPayload('{"songmid":123}');
        assert.ok(sig.startsWith('zzc'));
        assert.equal(/[+/=]/.test(sig), false);

        const qrcXml =
            '<?xml version="1.0" encoding="utf-8"?>' +
            '<QrcInfos><LyricInfo LyricCount="1"><Lyric_1 LyricType="1" LyricContent="' +
            '[1000,2000]男：Hel(1000,300)lo (1300,700)world(1300,700)\n' +
            '[3000,1500]女：Hi(3000,500)"/></LyricInfo></QrcInfos>';

        const deflated = zlib.deflateSync(Buffer.from(qrcXml, 'utf8'));
        const paddedLen = Math.ceil(deflated.length / 8) * 8;
        const padded = Buffer.concat([deflated, Buffer.alloc(paddedLen - deflated.length)]);
        const cipher = crypto.createCipheriv('des-ede3-ecb', Buffer.from('!@#)(*$%123ZXC!@!@#)(NHL', 'utf8'), null);
        cipher.setAutoPadding(false);
        const hex = Buffer.concat([cipher.update(padded), cipher.final()])
            .toString('hex')
            .toUpperCase();

        assert.equal(decryptQrc(hex), qrcXml);
        assert.ok(processQQMusicLyricPayload('[00:01.00]plain')?.includes('<QrcInfos>'));

        const parsed = parseQQMusicLyrics(qrcXml, { providerId: '00123' });
        assert.ok(parsed);
        const sung = parsed.lines.filter((l) => !l.is_instrumental);
        assert.equal(sung[0].singer, 'v1');
        assert.equal(sung[1].singer, 'v2');
        assert.equal(parsed.metadata.agents?.length, 2);
    });
});

describe('lyrics utils - requested-format serialization', () => {
    it('emits only the requested format without duplication or null/empty fields', () => {
        const doc = buildNormalizedLyrics({
            provider: 'kugou',
            syncLevel: 'syllable',
            lines: [
                {
                    text: 'Hello world',
                    start_ms: 1_000,
                    end_ms: 2_500,
                    words: [
                        {
                            text: 'Hello',
                            start_ms: 1_000,
                            end_ms: 1_500,
                            syllables: [
                                { text: 'Hel', start_ms: 1_000, end_ms: 1_200 },
                                { text: 'lo', start_ms: 1_200, end_ms: 1_500 },
                            ],
                        },
                        { text: 'world', start_ms: 1_600, end_ms: 2_500 },
                    ],
                },
            ],
            metadata: {
                title: 'Sample',
                artist: 'Artist',
                agents: [{ id: 'v1', type: 'person', name: 'Lead' }],
                sections: [{ name: 'Verse', start_ms: 1_000, end_ms: 2_500 }],
            },
        });

        const lrcOnly = serializeLyricsResponse(doc, 'lrc');
        assert.equal(lrcOnly.lyrics.format, 'lrc');
        assert.equal('content' in lrcOnly.lyrics && lrcOnly.lyrics.content, '[00:01.00]Hello world');
        assert.equal('lines' in lrcOnly.lyrics, false);
        assert.equal(lrcOnly.meta.agents, undefined);
        assert.equal(lrcOnly.meta.sections, undefined);

        const elrcOnly = serializeLyricsResponse(doc, 'elrc');
        assert.equal(elrcOnly.lyrics.format, 'elrc');
        assert.equal(
            'content' in elrcOnly.lyrics && elrcOnly.lyrics.content,
            '[00:01.00]<00:01.000>Hello <00:01.600>world<00:02.500>'
        );

        const structuredOnly = serializeLyricsResponse(doc, 'structured');
        assert.equal(structuredOnly.lyrics.format, 'structured');
        assert.equal(
            'lines' in structuredOnly.lyrics && structuredOnly.lyrics.lines[0].words?.[0].syllables?.length,
            2
        );
        assert.equal(structuredOnly.meta.agents?.length, 1);

        assert.equal(canServeLyricsFormat(doc, 'ttml'), false);

        const plainDoc = buildNormalizedLyrics({
            provider: 'lrclib',
            syncLevel: 'unsynced',
            lines: parsePlainLyrics('<p>Line one<br/>Line two</p>'),
        });
        assert.equal(canServeLyricsFormat(plainDoc, 'lrc'), false);
        assert.equal(canServeLyricsFormat(plainDoc, 'elrc'), false);
        assert.equal(canServeLyricsFormat(plainDoc, 'plain'), true);

        const split = splitBackgroundVocals([{ text: 'Hey (ooh)', start_ms: 0, end_ms: 500 }]);
        assert.equal(split[0].background?.text, '(ooh)');
    });
});
