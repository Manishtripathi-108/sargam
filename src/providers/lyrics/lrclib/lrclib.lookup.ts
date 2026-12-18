import type {
    LyricsCandidate,
    LyricsDocument,
    LyricsTrack,
    LyricsTrackIdentity,
} from '../../../types/core/lyrics.model';
import { AppError } from '../../../utils/error.utils';
import { hasSequentialSpans } from '../../../utils/lyrics/timing.utils';
import type { LyricsSearchInput } from '../provider.types';
import { fetchLrclib } from './lrclib.client';
import { mapCandidate, mapDocument, mapTrack } from './lrclib.mapper';
import { matchesDuration, matchesTrack } from './lrclib.match';
import { recordSchema, searchSchema, type LrclibRecord } from './lrclib.response';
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
    const seen = new Set<string>();
    return results.data.map(mapCandidate).filter(({ id, track }) => {
        if (seen.has(id) || !matchesDuration(track.duration_ms, duration_ms)) return false;
        seen.add(id);
        return true;
    });
}

export async function search(query: LyricsSearchInput) {
    return (await findTracks(query)).slice(0, query.limit);
}

export async function getById(id: string): Promise<LyricsDocument | null> {
    if (!/^[1-9]\d*$/u.test(id) || !Number.isSafeInteger(Number(id))) {
        throw new AppError('LRCLIB requires a positive numeric track ID', 400);
    }
    const record = await getRecord(routes.byId(id));
    return record && mapDocument(record);
}

const WORD = 3;
const PARTIAL_WORD = 2;
const LINE = 1;
const PLAIN = 0;

function advertisedRank({ sync_levels }: LyricsCandidate) {
    if (sync_levels?.includes('word')) return WORD;
    return sync_levels?.includes('line') ? LINE : PLAIN;
}

function actualRank(doc: LyricsDocument) {
    let rank = PLAIN;
    for (const { text, timing, spans } of doc.lines) {
        if (timing && rank === PLAIN) rank = LINE;
        if (!spans?.length) continue;
        if (hasSequentialSpans(text, timing?.start_ms ?? 0, spans)) return WORD;
        rank = PARTIAL_WORD;
    }
    return rank;
}

/** Check the JSON signature before parsing YAML, then recheck its more precise duration. */
function verifiedDocument(identity: LyricsTrack, record: LrclibRecord | null) {
    if (!record || !matchesTrack(identity, mapTrack(record))) return null;
    const doc = mapDocument(record);
    return matchesDuration(doc.track.duration_ms, identity.duration_ms) ? doc : null;
}

/** A signature hit may be a less complete copy. Only fetch potential upgrades for the same recording. */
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
    let best = verifiedDocument(identity, record);
    let rank = best ? actualRank(best) : -1;
    if (best?.instrumental || rank === WORD) return best;

    const directId = record?.id.toString();
    const results = await findTracks(best?.track ?? identity);
    results.sort((a, b) => advertisedRank(b) - advertisedRank(a));
    for (const item of results) {
        if (advertisedRank(item) <= rank) break;
        if (item.id === directId || !matchesTrack(identity, item.track)) continue;
        if (best && (item.instrumental || !matchesTrack(best.track, item.track))) continue;

        const selected = await getRecord(routes.byId(item.id));
        if (!selected) continue;
        if (String(selected.id) !== item.id) throw new AppError('Unexpected lyrics record ID', 502);
        const doc = verifiedDocument(identity, selected);
        if (!doc || (best && (doc.instrumental || !matchesTrack(best.track, doc.track)))) continue;
        const quality = actualRank(doc);
        if (quality <= rank) continue;
        best = doc;
        rank = quality;
        if (rank === WORD || doc.instrumental) break;
    }
    return best;
}
