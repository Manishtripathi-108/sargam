# LRCLIB

LRCLIB is the first active dedicated lyrics provider. Use `provider=lrclib`. No API key or new environment setting is required. The catalog song lyrics route remains disabled.

## Request flow

```mermaid
flowchart TD
    A["GET /api/lyrics"] --> B["lyricsQuery validates title, artist and duration_ms"]
    B --> C["getLyrics → resolveLyricsProvider → lookup"]
    C --> D["GET /api/get with duration in seconds"]
    D --> E{"matchesTrack?"}
    E -->|yes| F["mapDocument"]
    E -->|miss| G["GET /api/v2/search"]
    G --> H["Verify candidates and pick one recording"]
    H -->|none| X["404"]
    H -->|match| I["GET /api/get/{id} and verify record"]
    I --> F
    F --> J["parseLyricsfile → parseTimedLine → markInstrumentalGaps"]
    J --> K["LyricsDocument"]
    K --> L["renderLyrics → convertLyrics"]
    L --> M["text, lrc, elrc, ttml or structured"]
    M --> N["successPlugin wraps lyrics and meta"]
```

| Sargam request                                                                                                     | LRCLIB behavior                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/lyrics?provider=lrclib&title=Blinding%20Lights&artist=The%20Weeknd&duration_ms=200040&format=structured` | Validate integer milliseconds, then send `track_name`, `artist_name`, optional `album_name` and `duration=200.04` to v1. Only the HTTP boundary uses seconds.                                               |
| `GET /api/lyrics/search?provider=lrclib&title=Blinding%20Lights&duration_ms=200040`                                | Beta v2 returns up to 20 summaries without lyric bodies. Filter by duration within two seconds, deduplicate IDs, preserve relevance order and apply the requested limit. Flags describe available versions. |
| `GET /api/lyrics/tracks/390?provider=lrclib&format=elrc&sync=word`                                                 | Accept a positive decimal record ID. Fetch the v1 record, check the returned ID, normalize and render.                                                                                                      |
| `GET /api/lyrics/providers`                                                                                        | Read provider details locally. LRCLIB supports plain, line and word timing. A particular recording may have fewer levels.                                                                                   |

LRCLIB requires a title and artist for metadata lookup. An ISRC alone returns 400. When supplied with metadata, an ISRC cannot be used as evidence or copied into the matched track. LRCLIB's documented signature accepts durations from 1 to 3600 seconds. Outside that interval omit the upstream parameter and still verify the returned duration locally. Maintain edition markers and verify artist, title, available album data and the two-second duration tolerance. Prefer word timing among matching fallback candidates and verify the selected ID again.

## Source and timing

Use the [LRCLIB API reference](https://lrclib.net/docs.txt) and the [Lyricsfile 1.0 draft](https://github.com/tranxuanthang/lyricsfile/blob/main/SPECIFICATION.md). The [server architecture](https://github.com/tranxuanthang/lrclib/blob/main/ARCHITECTURE.md) describes converting some legacy LRC rows to Lyricsfile. Source bounds may therefore represent display intervals rather than measured audio.

1. Validate the v1 JSON record. Convert its numeric ID to a provider-scoped string. Prefer the precise Lyricsfile `metadata.duration_ms` over the record's seconds field. Keep language and instrumental status when present.
2. Parse the YAML once, with duplicate-key checks, restricted tags, no alias expansion and size and depth limits. Use timed lines even when `hasWordSync` is false. For absent or unsupported Lyricsfile data, try timestamped LRC and then plain text. A confirmed instrumental recording may have an empty line list.
3. Retain line timing and word timing independently. Each word supplies its own text and absolute millisecond bounds. Match words left to right against the original line, including Unicode and whitespace. Keep the line when the word sequence cannot be aligned. Never infer syllables from short fragments.
4. When every aligned word supplies an end, the greatest word end can close a line missing its own end. Preserve any explicit line end. Missing word ends remain unknown because words may overlap or leave gaps. The draft leaves `offset_ms` semantics unresolved, so do not shift timestamps.
5. Use `markInstrumentalGaps` before attaching line references. Insert a single `♪` with `role: 'instrumental'` between timed vocals separated by at least 4000 ms. Use the latest active end across overlapping lines. A timed blank can supply a break boundary. A long distance between starts alone is insufficient. A cue describes a break in the supplied vocal timings, without claiming audio analysis or marking the whole track instrumental.

### Worked example

For a synthetic line `Hello world` with a start at 1000 ms, the two tokens `"Hello "` and `"world"` map to UTF-16 ranges `[0, 6)` and `[6, 11)`. Both word ends are supplied. If the line has no explicit end, its covered words end at 3250 ms. The next line starts at 7250 ms.

```text
1000     1100      1800    2200      3250                    7250 ms
line  ├────────────────────────────────┤                       ├─ next
words    ├─ Hello ──┤       ├─ world ──┤
pause                                  ├───────── ♪ ───────────┤
```

| Renderer                     | Result                                                                                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plainLines`                 | Readable lines with a separate ♪ line.                                                                                                              |
| `renderLrc`                  | `[00:01.00]Hello world` followed by `[00:03.25]♪` and the next line.                                                                                |
| `renderLrc` in enhanced mode | `[00:01.000]<00:01.100>Hello <00:01.800><00:02.200>world<00:03.250>`. A shared end/start appears once. Players differ in handling adjacent markers. |
| `renderTtml`                 | Parent timing is absolute. The first word starts 100 ms into the paragraph and ends at 800 ms. The cue uses the music role.                         |
| `structured`                 | Original lines, both explicit word bounds, the resulting line interval and the timed music cue. Only actual emitted levels appear in `sync_levels`. |

## Operations and verification

The HTTP client identifies Sargam by name, package version and project URL. It serializes requests within each process, spaces upstream calls by 200 ms and observes 429 and 503 cooldowns with jitter. There are no automatic retries, request cancellation signals, cross-provider fallbacks or stored lyric bodies. Separate server processes do not coordinate rate limits. Retain `Cache-Control: no-store`.

Live checks on 2026-12-18 found both bounds on all 275 words of record 390, start-only timing on all 259 words of record 8277104, and timed blank lines on line-only record 3396226. These records may change. The offline tests use synthetic text. Recheck the beta search shape and the draft format when upgrading the adapter.
