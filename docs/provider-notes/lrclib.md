# LRCLIB

LRCLIB is the first active dedicated lyrics provider. Use `provider=lrclib`. No API key or new environment setting is required. The catalog song lyrics route remains disabled.

## Request flow

```mermaid
flowchart TD
    A["GET /api/lyrics"] --> B["lyricsQuery validates query and output"]
    B --> C["getLyrics resolves LRCLIB → lookup requires title and artist"]
    C --> D["GET /api/get with duration in seconds"]
    D --> E{"verifiedDocument matches the request?"}
    E -->|yes| F{"A fully word-timed line or instrumental?"}
    E -->|miss| G["GET /api/v2/search"]
    F -->|yes| K["Best verified LyricsDocument"]
    F -->|no| G
    G --> H{"Another matching ID with potentially richer timing?"}
    H -->|yes| I["GET /api/get/{id} → verify ID and recording"]
    I --> J["Keep the document only if its actual timing improves"]
    J --> H
    H -->|no| P{"Any verified document?"}
    P -->|no| X["404"]
    P -->|yes| K
    K --> L["renderLyrics → convertLyrics"]
    L -->|unavailable| Y["406"]
    L -->|available| M["text, lrc, elrc, ttml or structured"]
    M --> N["successPlugin wraps lyrics and meta"]
```

| Sargam request                                                                                                     | LRCLIB behavior                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/lyrics?provider=lrclib&title=Blinding%20Lights&artist=The%20Weeknd&duration_ms=200040&format=structured` | Validate integer milliseconds, then send `track_name`, `artist_name`, optional `album_name` and `duration=200.04` to v1. Only the HTTP boundary uses seconds.                                               |
| `GET /api/lyrics/search?provider=lrclib&title=Blinding%20Lights&duration_ms=200040`                                | Beta v2 returns up to 20 summaries without lyric bodies. Filter by duration within two seconds, deduplicate IDs, preserve relevance order and apply the requested limit. Flags describe available versions. |
| `GET /api/lyrics/tracks/390?provider=lrclib&format=elrc&sync=word`                                                 | Accept a positive decimal record ID. Fetch the v1 record, check the returned ID, normalize and render.                                                                                                      |
| `GET /api/lyrics/providers`                                                                                        | Read provider details locally. LRCLIB supports plain, line and word timing. A particular recording may have fewer levels.                                                                                   |

LRCLIB requires a title and artist for metadata lookup. An ISRC alone returns 400. When supplied with metadata, an ISRC cannot be used as evidence or copied into the matched track. LRCLIB's documented signature accepts durations from 1 to 3600 seconds. Outside that interval omit the upstream parameter and still verify the returned duration locally.

### Selecting a recording

- `verifiedDocument` checks the JSON signature before parsing the file. The requested album must match when supplied. Keep edition markers in the title. Check a supplied duration against both the outer record and the normalized duration within 2000 ms.
- Return a verified instrumental record or one with at least one complete, sequential word layer immediately. For a plain, line-only or partially timed hit, keep that document while checking one page of v2 summaries. Use the matched album and duration to avoid switching editions. A direct miss uses the requested metadata.
- Check word candidates before line candidates, then plain candidates. Keep the provider's order within a level. Skip the original ID and candidates that cannot improve the result. A stale 404, a mismatched recording or overstated availability leaves the best verified result intact. An unexpected ID or malformed response raises 502. Stop at a complete word layer or when no improvement is possible.
- Both lookup and enhanced LRC use `hasSequentialSpans` to check whether at least one line has a complete, ordered layer. A partial layer still outranks line-only timing and still counts as `word` in structured output. This comparison adds no new public sync level.
- A search flag only prioritizes requests. Only aligned word spans count as word timing in a document. Always select the source before converting, even for text requests. A direct ID request fetches just that ID.

## Source and timing

Use the [LRCLIB API reference](https://lrclib.net/docs.txt) and the [Lyricsfile 1.0 draft](https://github.com/tranxuanthang/lyricsfile/blob/main/SPECIFICATION.md). The [server architecture](https://github.com/tranxuanthang/lrclib/blob/main/ARCHITECTURE.md) describes converting some legacy LRC rows to Lyricsfile. Source bounds may therefore represent display intervals rather than measured audio.

1. Validate the v1 JSON record and convert its numeric ID to a provider-scoped string. In `mapDocument`, call `parseLyricsfile` once with duplicate-key checks, restricted tags, no alias expansion and size and depth limits. Malformed YAML and invalid 1.0 timing return 502, even when another format exists.
2. `mapTrack` compares the file's required title and primary artist with the outer record. Check album and duration when both sources supply them. Reject conflicts with 502 before trusting the file's more precise `duration_ms`, language or instrumental flag.
3. Prefer native timed lines even when `hasWordSync` is false. A missing file, unsupported version or blank-only line list permits timestamped LRC, then plain text. Keep timed blanks among real lines. A confirmed instrumental recording may have an empty line list.
4. `parseTimedLine` matches words left to right using UTF-16 offsets. Preserve every unambiguous span even when some text has no timing. For example, if only “Hello ” in “Hello world” is timed, structured output and TTML keep that range. The line has no derived end and cannot supply inline eLRC timing. Never infer syllables from short fragments.
5. Only a fully aligned sequence covering the line with every word end supplied can close a line missing its own end. Use the latest word end across overlaps. Preserve explicit line ends and leave missing word ends unknown. The draft leaves `offset_ms` semantics unresolved, so do not shift timestamps.
6. Run `markInstrumentalGaps` before attaching line references. Insert one `♪` with `role: 'instrumental'` between vocals separated by at least 4000 ms. Use the latest known vocal end. Any unresolved overlapping vocal blocks a cue until a timed blank or explicit music cue establishes a break. A cue describes a gap in supplied vocal timing. It makes no claim about audio analysis or the entire recording.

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
