import type { LyricsDocument, LyricsTrackIdentity } from '../../../types/core/lyrics.model';
import { AppError } from '../../../utils/error.utils';
import type { LyricsSearchInput } from '../provider.types';
import { fetchLrclib } from './lrclib.client';
import { mapCandidate, mapDocument } from './lrclib.mapper';
import { matchesDuration, matchesTrack } from './lrclib.match';
import { recordSchema, searchSchema } from './lrclib.response';
import routes from './lrclib.routes';

async function getRecord(path: string, params?: Record<string, string | number | undefined>) {
    const raw = await fetchLrclib(path, params);
    if (raw === undefined) return null;
    const record = recordSchema.safeParse(raw);
    if (!record.success) throw new AppError('Invalid LRCLIB record', 502);
    return record.data;
}

async function findTracks({ title, artist, album, duration_ms }: Omit<LyricsSearchInput, 'limit'>) {
    const raw = await fetchLrclib(routes.search, { track_name: title, artist_name: artist, album_name: album });
    const results = searchSchema.safeParse(raw);
    if (!results.success) throw new AppError('Invalid LRCLIB search response', 502);
    const seen = new Set<number>();
    return results.data.filter((record) => {
        if (seen.has(record.id) || !matchesDuration(record.duration, duration_ms)) return false;
        seen.add(record.id);
        return true;
    });
}

export async function search(query: LyricsSearchInput) {
    return (await findTracks(query)).slice(0, query.limit).map(mapCandidate);
}

export async function getById(id: string): Promise<LyricsDocument | null> {
    if (!/^[1-9]\d*$/u.test(id) || !Number.isSafeInteger(Number(id))) {
        throw new AppError('LRCLIB requires a positive numeric track ID', 400);
    }
    const record = await getRecord(routes.byId(id));
    return record && mapDocument(record);
}

/** Resolve a recording by signature, then try one verified search result if the signature misses. */
export async function lookup(track: LyricsTrackIdentity): Promise<LyricsDocument | null> {
    const { title, artist, album, duration_ms } = track;
    if (!title || !artist) throw new AppError('LRCLIB requires title and artist for lookup', 400);

    const identity = { title, artist, album, duration_ms };
    const seconds = duration_ms === undefined ? undefined : duration_ms / 1000;
    const record = await getRecord(routes.lookup, {
        track_name: title,
        artist_name: artist,
        album_name: album,
        duration: seconds !== undefined && seconds >= 1 && seconds <= 3600 ? seconds : undefined,
    });
    if (record && matchesTrack(identity, record)) return mapDocument(record);

    const results = await findTracks(identity);
    const matches = results.filter((item) => matchesTrack(identity, item));
    const best = matches.find((item) => item.hasWordSync) ?? matches.find((item) => item.hasSyncedLyrics) ?? matches[0];
    if (!best) return null;
    const selected = await getRecord(routes.byId(String(best.id)));
    if (!selected) return null;
    if (selected.id !== best.id) throw new AppError('Unexpected lyrics record ID', 502);
    return matchesTrack(identity, selected) ? mapDocument(selected) : null;
}
