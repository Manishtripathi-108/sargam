# Lyrics Providers & Unified Format Notes

## Overview

Sargam exposes standalone multi-provider lyrics endpoints under `/api/lyrics`, completely decoupled from music catalog providers (`saavn`, `gaana`, `qobuz`, `tidal`).

All lyrics sources map into the unified `Lyrics` core model (`src/types/core/lyrics.model.ts`).

## Supported Providers

| ID             | Source                                           | Auth / Secret                | Word / Syllable Sync   | Line Sync  | Plain | Search | Get By ID      | Notes                                       |
| -------------- | ------------------------------------------------ | ---------------------------- | ---------------------- | ---------- | ----- | ------ | -------------- | ------------------------------------------- |
| `betterlyrics` | BetterLyrics (`lyrics-api.boidu.dev`)            | None                         | ✅ TTML                | ✅         | ✅    | ❌     | ❌             | Requires `duration` (`d` seconds) upstream  |
| `paxsenix`     | PaxSenix + iTunes Search (`lyrics.paxsenix.org`) | None                         | ✅ TTML / JSON / eLRC  | ✅         | ✅    | ✅     | ✅ (Apple ID)  | Uses keyless iTunes Search API for matching |
| `lyricsplus`   | LyricsPlus / KPoe v2 (multi-mirror race)         | None                         | ✅ Syllables           | ✅         | ✅    | ❌     | ❌             | Races mirrors and caches last healthy host  |
| `lrclib`       | LRCLIB (`lrclib.net/api`)                        | None                         | ✅ (`lyricsfile` v1.0) | ✅         | ✅    | ✅     | ✅ (LRCLIB ID) | Includes explicit `instrumental` flag       |
| `musixmatch`   | Musixmatch Web API (`apic.musixmatch.com`)       | Optional `MUSIXMATCH_SECRET` | ✅ (`richsync`)        | ✅ (`mxm`) | ✅    | ✅     | ✅ (Track ID)  | Skipped cleanly when secret is omitted      |
| `simpmusic`    | SimpMusic (`api-lyrics.simpmusic.org`)           | None                         | ✅ (`richSyncLyrics`)  | ✅         | ✅    | ❌     | ✅ (Video ID)  | Keyed strictly by YouTube `videoId`         |

## Aggregation Strategy

When `GET /api/lyrics` is called without `source`:

1. All eligible configured providers are queried **concurrently**.
2. Results are ranked by **highest sync quality**: `syllable > word > line > unsynced > instrumental`.
3. Within the same sync tier, deterministic tiebreaking selects `simpmusic` (when `videoId` is given) or `betterlyrics` → `paxsenix` → `lyricsplus` → `lrclib` → `musixmatch`.

## Unified Formats & Metadata

Every response guarantees `formats`:

- `plain`: Normalized plain text
- `lrc`: Standard `[mm:ss.xx]line` LRC (including instrumental gap markers)
- `elrc`: Enhanced A2 `[mm:ss.xx]<mm:ss.xxx>word` LRC (plus `[bg: ...]` backing vocals when present)
- `lrc_multi_person` / `elrc_multi_person`: Included when multiple singers/agents exist (`v1`, `v2`, ...)
- `ttml`: Preserved when TTML XML is returned upstream

Structured `lines[]` carry word-level timing (`words[]`), preserved sub-word `syllables[]`, separate `background` vocal lines, `singer`, `section`, `translation`, and `transliteration`.
