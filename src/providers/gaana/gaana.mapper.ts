import type { Album } from '../../types/core/album.model';
import type { Artist, ArtistBase } from '../../types/core/artist.model';
import type { BrowseCategory, BrowseStation, TopSearchItem } from '../../types/core/browse.model';
import type { ImageAsset } from '../../types/core/image.model';
import type { Playlist, PlaylistBase } from '../../types/core/playlist.model';
import type {
    GlobalSearchResult,
    SearchAlbum,
    SearchArtist,
    SearchBase,
    SearchPlaylist,
    SearchSong,
} from '../../types/core/search.model';
import type { AudioMode, QualityTag, Song, SongBase } from '../../types/core/song.model';
import type {
    GaanaAlbumArtist,
    GaanaAlbumItem,
    GaanaAlbumResponse,
    GaanaArtistBase,
    GaanaArtistItem,
    GaanaBrowseEntity,
    GaanaCustomArtworks,
    GaanaEntityInfoItem,
    GaanaGenreItem,
    GaanaPlaylistItem,
    GaanaPlaylistResponse,
    GaanaSearchAlbumItem,
    GaanaSearchArtistItem,
    GaanaSearchPlaylistItem,
    GaanaSearchTrackItem,
    GaanaSongItem,
    GlobalSearchItem,
    GlobalSearchResponse,
} from '../../types/gaana';
import { createFallbackImageAsset, decodeHtmlEntities, safeParseNumber } from '../../utils/common.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { upgradeToHttps } from '../../utils/url.utils';
import type { SearchType } from '../../validators/common.validators';

const SIZE_TOKEN_RX = /size_(?:xs|s|m|l|xl)/;
const CROP_TOKEN_RX = /crop_\d+x\d+/;
const VALID_URL_RX = /^(?:https?:)?\/\//i;
const GAANA_WEB_BASE = 'https://gaana.com';

/* -------------------------------------------------------------------------- */
/*                             TEXT & VALUE HELPERS                           */
/* -------------------------------------------------------------------------- */

const decodeGaanaEntities = (value?: string | null): string | null => {
    if (!value) return null;
    const base = decodeHtmlEntities(value) ?? value;
    return base
        .replace(/&rsquo;|&#39;/g, "'")
        .replace(/&lsquo;/g, "'")
        .replace(/&rdquo;|&ldquo;/g, '"')
        .replace(/&nbsp;/g, ' ')
        .replace(/&ndash;/g, '-')
        .replace(/&mdash;/g, '-')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();
};

export const stripHtmlTags = (html?: string | null): string | null => {
    if (!html) return null;
    const text = html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<[^>]*>/g, '')
        .replace(/\r\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n');
    const decoded = decodeGaanaEntities(text);
    return decoded && decoded.length > 0 ? decoded : null;
};

const parseCountString = (raw?: string | null): number | null => {
    if (!raw) return null;
    const cleaned = raw.trim().toUpperCase();
    if (!cleaned || cleaned.startsWith('<')) {
        const digits = Number(cleaned.replace(/[^\d.]/g, ''));
        return Number.isFinite(digits) && digits > 0 ? Math.round(digits) : null;
    }

    const match = cleaned.match(/^([\d.]+)\s*([KMB])?\+?$/);
    if (!match) return null;
    const num = Number(match[1]);
    if (!Number.isFinite(num)) return null;

    const unit = match[2];
    if (unit === 'K') return Math.round(num * 1_000);
    if (unit === 'M') return Math.round(num * 1_000_000);
    if (unit === 'B') return Math.round(num * 1_000_000_000);
    return Math.round(num);
};

const parseGaanaPopularity = (
    popularity?: string | number | null,
    playCount?: string | null,
    favorites?: string | number | null
): number | null => {
    if (typeof popularity === 'number' && Number.isFinite(popularity) && popularity > 0) {
        return popularity;
    }
    if (typeof popularity === 'string' && popularity.trim()) {
        const parts = popularity.split('~');
        const candidate = Number(parts[parts.length - 1]);
        if (Number.isFinite(candidate) && candidate > 0) {
            return candidate;
        }
    }
    const fromPlayCount = parseCountString(playCount);
    if (fromPlayCount !== null) return fromPlayCount;
    if (favorites !== undefined && favorites !== null) {
        const fav = safeParseNumber(favorites);
        if (Number.isFinite(fav) && fav > 0) return fav;
    }
    return null;
};

const parseYear = (releaseDate?: string | number | null): number | null => {
    if (typeof releaseDate === 'number') {
        return releaseDate >= 1900 && releaseDate <= 2100 ? releaseDate : null;
    }
    if (typeof releaseDate === 'string') {
        const match = releaseDate.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
        if (match) return Number(match[1]);
    }
    return null;
};

const parseTimestampToIso = (value?: string | Date | number | null): string | null => {
    if (!value) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (typeof value === 'number' || /^\d{10,13}$/.test(String(value).trim())) {
        const num = Number(value);
        const ms = num < 1e12 ? num * 1000 : num;
        const d = new Date(ms);
        return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const str = String(value).trim();
    return str.length > 0 ? str : null;
};

const getEntityInfoValue = (info: GaanaEntityInfoItem[] | undefined, key: string): unknown =>
    info?.find((item) => item.key === key)?.value;

/* -------------------------------------------------------------------------- */
/*                                IMAGE HELPERS                               */
/* -------------------------------------------------------------------------- */

const pickValidImageUrl = (candidates: Array<string | undefined | null>): string | null => {
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'string') continue;
        const trimmed = candidate.trim();
        if (!trimmed || !VALID_URL_RX.test(trimmed)) continue;
        return upgradeToHttps(trimmed);
    }
    return null;
};

export const imgFromGaana = (
    candidates: string | Array<string | undefined | null> | undefined | null,
    customArtworks?: GaanaCustomArtworks | null
): ImageAsset => {
    const list = Array.isArray(candidates) ? candidates : [candidates];
    const extraCustom = customArtworks
        ? [
              customArtworks['480x480'],
              customArtworks['175x175'],
              customArtworks['110x110'],
              customArtworks['80x80'],
              customArtworks['40x40'],
          ]
        : [];

    const primary = pickValidImageUrl([...list, ...extraCustom]);
    if (!primary) return createFallbackImageAsset();

    if (SIZE_TOKEN_RX.test(primary)) {
        return {
            low: primary.replace(SIZE_TOKEN_RX, 'size_s'),
            medium: primary.replace(SIZE_TOKEN_RX, 'size_m'),
            high: primary.replace(SIZE_TOKEN_RX, 'size_l'),
            ultra: primary.replace(SIZE_TOKEN_RX, 'size_xl'),
            original: primary.replace(SIZE_TOKEN_RX, 'size_xl'),
        };
    }

    if (CROP_TOKEN_RX.test(primary)) {
        return {
            low: primary.replace(CROP_TOKEN_RX, 'crop_80x80'),
            medium: primary.replace(CROP_TOKEN_RX, 'crop_175x175'),
            high: primary.replace(CROP_TOKEN_RX, 'crop_480x480'),
            ultra: primary.replace(CROP_TOKEN_RX, 'crop_480x480'),
            original: primary.replace(CROP_TOKEN_RX, 'crop_480x480'),
        };
    }

    return {
        low: customArtworks?.['80x80'] ? upgradeToHttps(customArtworks['80x80']) : primary,
        medium: customArtworks?.['175x175'] ? upgradeToHttps(customArtworks['175x175']) : primary,
        high: customArtworks?.['480x480'] ? upgradeToHttps(customArtworks['480x480']) : primary,
        ultra: primary,
        original: primary,
    };
};

/* -------------------------------------------------------------------------- */
/*                              QUALITY HELPERS                               */
/* -------------------------------------------------------------------------- */

const getSongQualityMetadata = (
    s?: Partial<GaanaSongItem> | null,
    isDolbySearch?: boolean
): {
    qualityTags: QualityTag[];
    audioQuality: QualityTag;
    audioModes: AudioMode[];
    isDolbyAtmos: boolean;
} => {
    const isDolbyAtmos = Boolean(s?.is_dolby === 1 || isDolbySearch);
    const hasHigh =
        s?.track_format?.mp4_aac?.extreme === '1' ||
        s?.track_format?.mp4_aac?.high === '1' ||
        s?.track_format?.mp3?.extreme === '1' ||
        s?.track_format?.mp3?.high === '1' ||
        Boolean(s?.urls?.high) ||
        !s?.track_format;

    const primaryQuality: QualityTag = hasHigh ? 'HIGH' : 'STANDARD';
    return {
        qualityTags: [primaryQuality],
        audioQuality: primaryQuality,
        audioModes: isDolbyAtmos ? ['DOLBY_ATMOS'] : [],
        isDolbyAtmos,
    };
};

/* -------------------------------------------------------------------------- */
/*                              ARTIST MAPPERS                                */
/* -------------------------------------------------------------------------- */

export const mapArtistBase = (a: GaanaArtistBase | GaanaAlbumArtist): ArtistBase => ({
    id: a.seokey?.trim() || String(a.artist_id),
    name: decodeGaanaEntities(a.name) ?? a.name,
    type: 'artist',
});

export const mapArtist = (a: GaanaArtistItem): Artist => {
    const seokey = a.seokey?.trim();
    return {
        id: seokey || String(a.artist_id),
        name: decodeGaanaEntities(a.name) ?? a.name,
        type: 'artist',
        bio: stripHtmlTags(a.desc ?? a.description),
        image: imgFromGaana([a.atw, a.artwork_bio, a.artwork_175x175, a.artwork]),
        follower_count: safeParseNumber(a.favorite_count),
        popularity: a.popularity && a.popularity > 0 ? a.popularity : safeParseNumber(a.favorite_count) || null,
        roles: (a.roles ?? []).map((r) => r.name?.trim()).filter((name): name is string => Boolean(name)),
        artist_types: (a.gener ?? []).map((g) => g.name?.trim()).filter((name): name is string => Boolean(name)),
        url: seokey ? `${GAANA_WEB_BASE}/artist/${seokey}` : null,
    };
};

export const mapEntityArtistToArtist = (e: GaanaBrowseEntity): Artist => {
    const seokey = e.seokey?.trim();
    return {
        id: seokey || String(e.entity_id),
        name: decodeGaanaEntities(e.name) ?? e.name,
        type: 'artist',
        bio: null,
        image: imgFromGaana([e.atw, e.artwork_medium, e.artwork]),
        follower_count: safeParseNumber(e.favorite_count),
        popularity: safeParseNumber(e.favorite_count) || null,
        roles: [],
        artist_types: [],
        url: seokey ? `${GAANA_WEB_BASE}/artist/${seokey}` : null,
    };
};

/* -------------------------------------------------------------------------- */
/*                                SONG MAPPERS                                */
/* -------------------------------------------------------------------------- */

export const mapSongBase = (s: GaanaSongItem): SongBase => {
    const { qualityTags, audioQuality } = getSongQualityMetadata(s);
    const artistList = (s.artist ?? []).filter((a) => Boolean(a?.name?.trim()));

    return {
        id: s.seokey?.trim() || String(s.track_id),
        name: decodeGaanaEntities(s.track_title) ?? s.track_title,
        type: 'song',
        duration_ms: safeParseNumber(s.duration) * 1000,
        explicit: Number(s.parental_warning) === 1,
        language: s.language || null,
        image: imgFromGaana([s.atw, s.artwork_large, s.artwork_web, s.artwork]),
        year: parseYear(s.release_date),
        album: {
            id: s.albumseokey?.trim() || String(s.album_id ?? ''),
            name: decodeGaanaEntities(s.album_title) ?? (s.album_title || 'Unknown Album'),
            type: 'album',
        },
        artists: artistList.map(mapArtistBase),
        quality_tags: qualityTags,
        audio_quality: audioQuality,
        isrc: s.isrc && s.isrc !== '0' ? s.isrc : null,
        version: null,
        popularity: parseGaanaPopularity(s.popularity, s.play_ct, s.total_favourite_count),
    };
};

export const mapSong = (s: GaanaSongItem): Song => {
    const seokey = s.seokey?.trim();
    const { qualityTags, audioQuality, audioModes, isDolbyAtmos } = getSongQualityMetadata(s);
    const artistList = (s.artist ?? []).filter((a) => Boolean(a?.name?.trim()));

    return {
        id: seokey || String(s.track_id),
        name: decodeGaanaEntities(s.track_title) ?? s.track_title,
        type: 'song',
        duration_ms: safeParseNumber(s.duration) * 1000,
        explicit: Number(s.parental_warning) === 1,
        language: s.language || null,
        image: imgFromGaana([s.atw, s.artwork_large, s.artwork_web, s.artwork]),
        year: parseYear(s.release_date),
        disc_number: null,
        track_number: null,
        release_date: s.release_date || null,
        copyright: s.parent_vendor_name || s.vendor_name || null,
        album: {
            id: s.albumseokey?.trim() || String(s.album_id ?? ''),
            name: decodeGaanaEntities(s.album_title) ?? (s.album_title || 'Unknown Album'),
            type: 'album',
        },
        artists: artistList.map(mapArtistBase),

        quality_tags: qualityTags,
        audio_quality: audioQuality,
        audio_modes: audioModes,
        is_dolby_atmos: isDolbyAtmos,
        bit_depth: null,
        sample_rate: null,

        bpm: null,
        key: null,
        key_scale: null,
        replay_gain: s.loudness?.integrated ? safeParseNumber(s.loudness.integrated.replace(/[^\d.-]/g, '')) : null,
        peak: s.loudness?.truePeak ? safeParseNumber(s.loudness.truePeak.replace(/[^\d.-]/g, '')) : null,

        isrc: s.isrc && s.isrc !== '0' ? s.isrc : null,
        label: s.parent_vendor_name || s.vendor_name || null,
        version: null,
        popularity: parseGaanaPopularity(s.popularity, s.play_ct, s.total_favourite_count),
        url: seokey ? `${GAANA_WEB_BASE}/song/${seokey}` : null,

        has_lyrics: Boolean(s.lyrics_url || s.lyrics_type),
        lyrics_id: s.track_id ? String(s.track_id) : null,
    };
};

export const mapEntityTrackToSong = (e: GaanaBrowseEntity): Song => {
    const info = e.entity_info;
    const seokey = e.seokey?.trim();
    const rawArtists = getEntityInfoValue(info, 'artist');
    const artistList = Array.isArray(rawArtists) ? (rawArtists as GaanaArtistBase[]) : [];
    const rawAlbum = getEntityInfoValue(info, 'album');
    const albumEntry = Array.isArray(rawAlbum)
        ? (rawAlbum[0] as { album_id?: string; name?: string; album_seokey?: string } | undefined)
        : undefined;
    const duration = getEntityInfoValue(info, 'duration') as string | number | undefined;
    const parentalWarning = getEntityInfoValue(info, 'parental_warning') as number | string | undefined;
    const isrc = getEntityInfoValue(info, 'isrc') as string | undefined;
    const playCt = getEntityInfoValue(info, 'play_ct') as string | undefined;
    const lyricsUrl = getEntityInfoValue(info, 'lyrics_url') as string | undefined;
    const artworkLarge = getEntityInfoValue(info, 'artwork_large') as string | undefined;
    const releaseDate = getEntityInfoValue(info, 'release_date') as string | undefined;
    const { qualityTags, audioQuality, audioModes, isDolbyAtmos } = getSongQualityMetadata(null);

    return {
        id: seokey || String(e.entity_id),
        name: decodeGaanaEntities(e.name) ?? e.name,
        type: 'song',
        duration_ms: safeParseNumber(duration) * 1000,
        explicit: Number(parentalWarning) === 1,
        language: e.language || null,
        image: imgFromGaana([e.atw, artworkLarge, e.artwork_medium, e.artwork]),
        year: parseYear(releaseDate),
        disc_number: null,
        track_number: null,
        release_date: releaseDate ?? null,
        copyright: null,
        album: {
            id: albumEntry?.album_seokey?.trim() || String(albumEntry?.album_id ?? ''),
            name: decodeGaanaEntities(albumEntry?.name) ?? (albumEntry?.name || 'Unknown Album'),
            type: 'album',
        },
        artists: artistList.filter((a) => Boolean(a?.name?.trim())).map(mapArtistBase),

        quality_tags: qualityTags,
        audio_quality: audioQuality,
        audio_modes: audioModes,
        is_dolby_atmos: isDolbyAtmos,
        bit_depth: null,
        sample_rate: null,

        bpm: null,
        key: null,
        key_scale: null,
        replay_gain: null,
        peak: null,

        isrc: isrc && isrc !== '0' ? isrc : null,
        label: null,
        version: null,
        popularity: parseGaanaPopularity(null, playCt, e.favorite_count),
        url: seokey ? `${GAANA_WEB_BASE}/song/${seokey}` : null,

        has_lyrics: Boolean(lyricsUrl),
        lyrics_id: e.entity_id ? String(e.entity_id) : null,
    };
};

/* -------------------------------------------------------------------------- */
/*                               ALBUM MAPPERS                                */
/* -------------------------------------------------------------------------- */

export const mapAlbumBase = (a: GaanaAlbumItem): Omit<Album, 'songs'> => {
    const seokey = a.seokey?.trim();
    const primaryArtists = (a.primaryartist ?? []).filter((art) => Boolean(art?.name?.trim()));
    const fallbackArtists = (a.artist ?? []).filter((art) => Boolean(art?.name?.trim()));
    const artists = primaryArtists.length > 0 ? primaryArtists : fallbackArtists;

    return {
        id: seokey || String(a.album_id),
        name: decodeGaanaEntities(a.title) ?? a.title,
        type: 'album',
        image: imgFromGaana([a.atw, a.artwork], a.custom_artworks),
        language: a.language || null,
        artists: artists.map(mapArtistBase),
        popularity: parseGaanaPopularity(null, a.al_play_ct, a.favorite_count) ?? 0,
        release_date: a.release_date || (a.year ? `${a.year}-01-01` : null),
        explicit: Number(a.parental_warning) === 1,
        total_songs: safeParseNumber(a.trackcount),

        quality_tags: ['HIGH'],
        audio_quality: 'HIGH',
        audio_modes: [],
        is_dolby_atmos: false,

        duration_ms: a.duration ? safeParseNumber(a.duration) * 1000 : null,
        number_of_volumes: 1,
        upc: null,
        copyright: a.parent_vendor_name || a.vendor_name || a.recordlevel || null,
        label: a.recordlevel || a.parent_vendor_name || a.vendor_name || null,
        url: seokey ? `${GAANA_WEB_BASE}/album/${seokey}` : null,
    };
};

export const mapAlbum = (res: GaanaAlbumResponse): Album => {
    const base = mapAlbumBase(res.album);
    const tracks = Array.isArray(res.tracks) ? res.tracks : [];
    const isDolbyAtmos = tracks.some((t) => t.is_dolby === 1);
    const songs = tracks.map(mapSongBase);

    return {
        ...base,
        songs,
        total_songs: base.total_songs || songs.length,
        is_dolby_atmos: isDolbyAtmos,
        audio_modes: isDolbyAtmos ? ['DOLBY_ATMOS'] : [],
    };
};

export const mapEntityAlbumToAlbumBase = (e: GaanaBrowseEntity): Omit<Album, 'songs'> => {
    const info = e.entity_info;
    const seokey = e.seokey?.trim();
    const rawPrimary = getEntityInfoValue(info, 'primaryartist') ?? getEntityInfoValue(info, 'artist');
    const artistList = Array.isArray(rawPrimary) ? (rawPrimary as GaanaArtistBase[]) : [];
    const parentalWarning = getEntityInfoValue(info, 'parental_warning') as number | string | undefined;
    const alPlayCt = getEntityInfoValue(info, 'al_play_ct') as string | undefined;
    const releaseDate = getEntityInfoValue(info, 'release_date') as string | undefined;
    const trackCount = getEntityInfoValue(info, 'trackcount') as number | string | undefined;

    return {
        id: seokey || String(e.entity_id),
        name: decodeGaanaEntities(e.name) ?? e.name,
        type: 'album',
        image: imgFromGaana([e.atw, e.artwork_medium, e.artwork]),
        language: e.language || null,
        artists: artistList.filter((a) => Boolean(a?.name?.trim())).map(mapArtistBase),
        popularity: parseGaanaPopularity(null, alPlayCt, e.favorite_count) ?? 0,
        release_date: releaseDate ?? null,
        explicit: Number(parentalWarning) === 1,
        total_songs: safeParseNumber(trackCount),

        quality_tags: ['HIGH'],
        audio_quality: 'HIGH',
        audio_modes: [],
        is_dolby_atmos: false,

        duration_ms: null,
        number_of_volumes: 1,
        upc: null,
        copyright: null,
        label: null,
        url: seokey ? `${GAANA_WEB_BASE}/album/${seokey}` : null,
    };
};

/* -------------------------------------------------------------------------- */
/*                              PLAYLIST MAPPERS                              */
/* -------------------------------------------------------------------------- */

export const mapPlaylistBase = (p: GaanaPlaylistItem): PlaylistBase => {
    const seokey = p.seokey?.trim();
    const isEditorial =
        p.createdby?.toLowerCase() === 'gaana' || p.playlist_type?.toUpperCase() === 'EPL' || p.user_id === '0';

    const trackCountFromIds = p.trackids ? p.trackids.split(',').filter(Boolean).length : 0;

    return {
        id: seokey || String(p.playlist_id),
        name: decodeGaanaEntities(p.title) ?? p.title,
        description: stripHtmlTags(p.detailed_description || p.tagline),
        type: 'playlist',
        explicit: Number(p.parental_warning) === 1,
        image: imgFromGaana([p.atw, p.artwork_large, p.artwork_web, p.artwork_175, p.artwork]),
        total_songs: safeParseNumber(p.trackcount) || trackCountFromIds,
        playlist_type: isEditorial ? 'editorial' : 'user',
        duration_ms: null,
        popularity: parseGaanaPopularity(p.popularity, p.pl_play_ct, p.favorite_count),
        url: seokey ? `${GAANA_WEB_BASE}/playlist/${seokey}` : null,
        creator: p.createdby
            ? {
                  id: String(p.user_id ?? '0'),
                  name: decodeGaanaEntities(p.createdby) ?? p.createdby,
              }
            : null,
        last_updated: parseTimestampToIso(p.modified_on),
        created_at: parseTimestampToIso(p.created_on),
    };
};

export const mapPlaylist = (res: GaanaPlaylistResponse): Playlist => {
    const base = mapPlaylistBase(res.playlist);
    const songs = Array.isArray(res.tracks) ? res.tracks.map(mapSong) : null;

    return {
        ...base,
        description: base.description ?? stripHtmlTags(res.detailed_description),
        total_songs: base.total_songs || (songs?.length ?? 0),
        songs,
    };
};

export const mapEntityPlaylistToPlaylistBase = (e: GaanaBrowseEntity): PlaylistBase => {
    const info = e.entity_info;
    const seokey = e.seokey?.trim();
    const trackIdsRaw = getEntityInfoValue(info, 'track_id') as string | undefined;
    const trackCount = trackIdsRaw ? trackIdsRaw.split(',').filter(Boolean).length : 0;
    const createdBy = getEntityInfoValue(info, 'created_by') as string | undefined;
    const createdById = getEntityInfoValue(info, 'created_by_user_id') as string | number | undefined;
    const detailedDesc = getEntityInfoValue(info, 'detailed_description') as string | undefined;
    const parentalWarning = getEntityInfoValue(info, 'parental_warning') as string | number | undefined;
    const plPlayCt = getEntityInfoValue(info, 'pl_play_ct') as string | undefined;
    const modifiedOn = getEntityInfoValue(info, 'modified_on') as string | number | undefined;
    const isEditorial = createdBy?.toLowerCase() === 'gaana' || String(createdById ?? '') === '0';

    return {
        id: seokey || String(e.entity_id),
        name: decodeGaanaEntities(e.name) ?? e.name,
        description: stripHtmlTags(detailedDesc),
        type: 'playlist',
        explicit: Number(parentalWarning) === 1,
        image: imgFromGaana([e.atw, e.artwork_medium, e.artwork]),
        total_songs: trackCount,
        playlist_type: isEditorial ? 'editorial' : 'user',
        duration_ms: null,
        popularity: parseGaanaPopularity(null, plPlayCt, e.favorite_count),
        url: seokey ? `${GAANA_WEB_BASE}/playlist/${seokey}` : null,
        creator: createdBy
            ? {
                  id: String(createdById ?? '0'),
                  name: decodeGaanaEntities(createdBy) ?? createdBy,
              }
            : null,
        last_updated: parseTimestampToIso(modifiedOn),
        created_at: null,
    };
};

/* -------------------------------------------------------------------------- */
/*                               BROWSE MAPPERS                               */
/* -------------------------------------------------------------------------- */

export const mapBrowseGenre = (g: GaanaGenreItem): BrowseCategory => {
    const seokey = g.seokey?.trim();
    return {
        id: seokey || String(g.genre_id),
        name: decodeGaanaEntities(g.name) ?? g.name,
        type: 'genre',
        slug: seokey || String(g.genre_id),
        image: imgFromGaana(g.artwork),
        url: seokey ? `${GAANA_WEB_BASE}/genre/${seokey}` : null,
    };
};

export const mapBrowseStation = (e: GaanaBrowseEntity): BrowseStation => {
    const seokey = e.seokey?.trim();
    const atwRect = getEntityInfoValue(e.entity_info, 'atw_rect') as string | undefined;
    return {
        id: seokey || String(e.entity_id),
        name: decodeGaanaEntities(e.name) ?? e.name,
        description: null,
        type: 'radio_station',
        language: e.language || null,
        station_type: e.entity_type || null,
        image: imgFromGaana([e.atw, atwRect, e.artwork]),
        url: seokey ? `${GAANA_WEB_BASE}/radio/${seokey}` : null,
    };
};

export const mapEntityToTopSearchItem = (e: GaanaBrowseEntity): TopSearchItem => {
    const seokey = e.seokey?.trim();
    const rawArtists = getEntityInfoValue(e.entity_info, 'artist');
    const artistNames = Array.isArray(rawArtists)
        ? (rawArtists as GaanaArtistBase[])
              .map((a) => a.name)
              .filter(Boolean)
              .join(', ')
        : null;
    const typePath =
        e.entity_type === 'AL'
            ? 'album'
            : e.entity_type === 'AR'
              ? 'artist'
              : e.entity_type === 'PL'
                ? 'playlist'
                : 'song';

    return {
        id: seokey || String(e.entity_id),
        name: decodeGaanaEntities(e.name) ?? e.name,
        type: typePath,
        subtitle: artistNames,
        image: imgFromGaana([e.atw, e.artwork_medium, e.artwork]),
        url: seokey ? `${GAANA_WEB_BASE}/${typePath}/${seokey}` : null,
    };
};

/* -------------------------------------------------------------------------- */
/*                               SEARCH MAPPERS                               */
/* -------------------------------------------------------------------------- */

const parseSearchArtistNames = (sti?: string, alist?: string): string[] => {
    const raw = sti?.trim() || alist?.replace(/^\[|\]$/g, '').trim() || '';
    if (!raw) return [];
    return raw
        .split(',')
        .map((name) => decodeGaanaEntities(name) ?? name.trim())
        .filter((name) => name.length > 0 && name !== 'Artist');
};

const toSearchItemType = (ty: string): Exclude<SearchType, 'all'> => {
    switch (ty) {
        case 'Album':
            return 'album';
        case 'Artist':
            return 'artist';
        case 'Playlist':
            return 'playlist';
        default:
            return 'song';
    }
};

const toSearchBase = (item: GlobalSearchItem): SearchBase => ({
    id: item.seo?.trim() || String(item.id),
    name: decodeGaanaEntities(item.ti) ?? item.ti,
    image: imgFromGaana(item.aw),
    type: toSearchItemType(item.ty),
});

export const mapGlobalSearch = (res: GlobalSearchResponse): GlobalSearchResult => {
    const groups = res.gr ?? [];
    const mixGroup = groups.find((g) => g.ty === 'Mix')?.gd ?? [];
    const tracksGroup = groups.find((g) => g.ty === 'Track')?.gd ?? [];
    const albumsGroup = groups.find((g) => g.ty === 'Album')?.gd ?? [];
    const artistsGroup = groups.find((g) => g.ty === 'Artist')?.gd ?? [];
    const playlistsGroup = groups.find((g) => g.ty === 'Playlist')?.gd ?? [];

    const firstMix = mixGroup[0];
    const songItems = tracksGroup.length > 0 ? tracksGroup : mixGroup.filter((i) => i.ty === 'Track');
    const albumItems = albumsGroup.length > 0 ? albumsGroup : mixGroup.filter((i) => i.ty === 'Album');
    const artistItems = artistsGroup.length > 0 ? artistsGroup : mixGroup.filter((i) => i.ty === 'Artist');
    const playlistItems = playlistsGroup.length > 0 ? playlistsGroup : mixGroup.filter((i) => i.ty === 'Playlist');

    return {
        topHit: firstMix
            ? {
                  type: toSearchItemType(firstMix.ty),
                  item: toSearchBase(firstMix),
              }
            : null,
        topQuery: mixGroup.filter((i) => i.ty !== 'Show').map(toSearchBase),
        artists: artistItems.map(toSearchBase),
        playlists: playlistItems.map(toSearchBase),
        songs: songItems.map((i) => ({
            id: i.seo?.trim() || String(i.id),
            name: decodeGaanaEntities(i.ti) ?? i.ti,
            type: 'song' as const,
            image: imgFromGaana(i.aw),
            artists: parseSearchArtistNames(i.sti, i.alist).join(', '),
            album: i.cat || 'Unknown Album',
            quality_tags: ['HIGH'] as QualityTag[],
        })),
        albums: albumItems.map((i) => ({
            id: i.seo?.trim() || String(i.id),
            name: decodeGaanaEntities(i.ti) ?? i.ti,
            type: 'album' as const,
            image: imgFromGaana(i.aw),
            artists: parseSearchArtistNames(i.sti, i.alist).join(', '),
            quality_tags: ['HIGH'] as QualityTag[],
        })),
    };
};

export const mapSearchSongs = (items: GaanaSearchTrackItem[]): SearchSong =>
    createPaginatedResponse({
        items: items.map((item) => {
            const artists = parseSearchArtistNames(item.sti, item.alist).map((name): ArtistBase => ({
                id: '',
                name,
                type: 'artist',
            }));
            return {
                id: item.seo?.trim() || String(item.id),
                name: decodeGaanaEntities(item.ti) ?? item.ti,
                type: 'song' as const,
                duration_ms: 0,
                explicit: Number(item.pw) === 1,
                language: item.language || item.lang?.[0] || null,
                image: imgFromGaana(item.aw),
                year: null,
                album: {
                    id: '',
                    name: decodeGaanaEntities(item.cat) ?? (item.cat || 'Unknown Album'),
                    type: 'album' as const,
                },
                artists,
                quality_tags: ['HIGH'],
                audio_quality: 'HIGH',
                isrc: item.isrc && item.isrc !== '0' ? item.isrc : null,
                version: null,
                popularity: item.scoreF ? Math.round(item.scoreF) : null,
            };
        }),
        total: items.length,
        offset: 0,
        limit: items.length,
        hasNext: false,
    });

export const mapSearchAlbums = (items: GaanaSearchAlbumItem[]): SearchAlbum =>
    createPaginatedResponse({
        items: items.map((item) => ({
            id: item.seo?.trim() || String(item.id),
            name: decodeGaanaEntities(item.ti) ?? item.ti,
            type: 'album' as const,
            image: imgFromGaana(item.aw),
            release_date: null,
            language: item.language || item.lang?.[0] || null,
            explicit: Number(item.pw) === 1,
            quality_tags: ['HIGH'],
        })),
        total: items.length,
        offset: 0,
        limit: items.length,
        hasNext: false,
    });

export const mapSearchArtists = (items: GaanaSearchArtistItem[]): SearchArtist =>
    createPaginatedResponse({
        items: items.map((item) => {
            const seokey = item.seo?.trim();
            return {
                id: seokey || String(item.id),
                name: decodeGaanaEntities(item.ti) ?? item.ti,
                type: 'artist' as const,
                image: imgFromGaana(item.aw),
                url: seokey ? `${GAANA_WEB_BASE}/artist/${seokey}` : null,
            };
        }),
        total: items.length,
        offset: 0,
        limit: items.length,
        hasNext: false,
    });

export const mapSearchPlaylists = (items: GaanaSearchPlaylistItem[]): SearchPlaylist =>
    createPaginatedResponse({
        items: items.map((item) => {
            const seokey = item.seo?.trim();
            return {
                id: seokey || String(item.id),
                name: decodeGaanaEntities(item.ti) ?? item.ti,
                type: 'playlist' as const,
                explicit: Number(item.pw) === 1,
                image: imgFromGaana(item.aw),
                total_songs: 0,
                playlist_type: item.playlistType === 1 ? ('editorial' as const) : ('user' as const),
                duration_ms: null,
                popularity: item.scoreF ? Math.round(item.scoreF) : null,
                url: seokey ? `${GAANA_WEB_BASE}/playlist/${seokey}` : null,
                creator: null,
                last_updated: null,
                created_at: null,
            };
        }),
        total: items.length,
        offset: 0,
        limit: items.length,
        hasNext: false,
    });
