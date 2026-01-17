# LRCLIB Provider

## Overview

LRCLIB is a free, community-driven lyrics database with support for time-synced lyrics.

## API Information

- **Base URL**: `https://lrclib.net/api`
- **Documentation**: https://lrclib.net/docs
- **Authentication**: None required

## Features Comparison

| Feature                  | Reference (Go) | Sargam (TS) |
| ------------------------ | -------------- | ----------- |
| Get by track/artist      | ✅             | ✅          |
| Get by ID                | ❌             | ✅          |
| Search                   | ✅             | ✅          |
| Duration filtering       | ✅             | ✅          |
| Simplified name fallback | ✅             | ✅          |
| Synced lyrics parsing    | ✅             | ✅          |
| Plain lyrics parsing     | ✅             | ✅          |
| LRC format export        | ✅             | ✅          |
| Prioritize synced        | ✅             | ✅          |

## Configuration

No environment variables required. LRCLIB is a free service with no authentication.

## Sync Types

LRCLIB provides two types of lyrics:

- **LINE_SYNCED**: Time-synced lyrics with timestamps for each line
- **UNSYNCED**: Plain text lyrics without timing information

## Usage Examples

### Get lyrics for a track

```typescript
import { getLyrics } from './lrclib.lyrics';

const lyrics = await getLyrics('Bohemian Rhapsody', 'Queen', 354); // duration in seconds
console.log(lyrics.syncType); // 'LINE_SYNCED' or 'UNSYNCED'
console.log(lyrics.lines); // Array of {startTimeMs, words}
```

### Get lyrics with fallback

```typescript
import { getLyricsWithFallback } from './lrclib.lyrics';

// Tries exact match, then search, then simplified name
const lyrics = await getLyricsWithFallback('Bohemian Rhapsody (Remastered 2011)', 'Queen');
```

### Search for lyrics

```typescript
import { searchLyrics, searchLyricsByTrack } from './lrclib.lyrics';

// General search
const results = await searchLyrics('queen bohemian');

// Search by track and artist
const results = await searchLyricsByTrack('Bohemian Rhapsody', 'Queen');
```

### Get best match (prioritizes synced)

```typescript
import { getBestLyrics } from './lrclib.lyrics';

const lyrics = await getBestLyrics('Bohemian Rhapsody', 'Queen');
// Returns synced lyrics if available, otherwise plain
```

### Export to LRC format

```typescript
import { toLrcFormat } from './lrclib.lyrics';

const lrcString = toLrcFormat(lyrics, true); // include metadata
// Returns:
// [ti:Bohemian Rhapsody]
// [ar:Queen]
// [al:A Night at the Opera]
// [by:Sargam]
//
// [00:00.00]Is this the real life?
// [00:03.50]Is this just fantasy?
// ...
```

### Check if lyrics are synced

```typescript
import { isSynced } from './lrclib.lyrics';

if (isSynced(lyrics)) {
    // Use timestamps for karaoke display
}
```

## API Response Structure

LRCLIB returns:

- `id`: Unique lyrics ID
- `trackName`: Track name
- `artistName`: Artist name
- `albumName`: Album name
- `duration`: Track duration in seconds
- `instrumental`: Whether track is instrumental
- `plainLyrics`: Plain text lyrics
- `syncedLyrics`: LRC format synced lyrics

## LRC Timestamp Format

Synced lyrics use standard LRC timestamp format:

- `[mm:ss.xx]` where `xx` is centiseconds (hundredths of a second)
- Example: `[01:23.45]These are the words`

## Differences from Reference Implementation

1. **Get by ID**: Added support for fetching lyrics by LRCLIB ID
2. **Better Types**: Full TypeScript interfaces for all structures
3. **Error Handling**: Consistent error handling with AppError
4. **Utilities**: Added `isSynced()`, `getLyricsDuration()` helper functions
5. **Clean API**: Separated parsing logic from API calls
