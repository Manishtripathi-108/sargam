import type { Album } from '../../types/core/album.model';
import type { Artist, ArtistBase } from '../../types/core/artist.model';
import type { BrowseCategory, BrowseStation, Label, TopSearchItem } from '../../types/core/browse.model';
import type { ImageAsset } from '../../types/core/image.model';
import type { Playlist, PlaylistBase } from '../../types/core/playlist.model';
import type {
    GlobalSearchResult,
    SearchAlbum,
    SearchArtist,
    SearchPlaylist,
    SearchSong,
} from '../../types/core/search.model';
import type { AudioMode, QualityTag, Song, SongBase } from '../../types/core/song.model';
import type {
    SaavnAlbumResponse,
    SaavnArtistBaseResponse,
    SaavnArtistPlaylistItem,
    SaavnArtistResponse,
    SaavnArtistSimilarItem,
    SaavnChannelItem,
    SaavnChartItem,
    SaavnFeaturedPlaylistItem,
    SaavnFeaturedStation,
    SaavnLabelResponse,
    SaavnPlaylistResponse,
    SaavnSearchAlbumResponse,
    SaavnSearchArtistResponse,
    SaavnSearchPlaylistResponse,
    SaavnSearchResponse,
    SaavnSearchSongResponse,
    SaavnSongResponse,
    SaavnTopSearchItem,
} from '../../types/saavn';
import { createFallbackImageAsset, decodeHtmlEntities, safeParseNumber } from '../../utils/common.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { upgradeToHttps } from '../../utils/url.utils';
import type { SearchType } from '../../validators/common.validators';

const IMG_SIZE_RX = /150x150|50x50|500x500/;

const imgFromSaavn = (link?: string | null): ImageAsset => {
    if (!link || link.includes('default')) return createFallbackImageAsset();

    return {
        low: upgradeToHttps(link.replace(IMG_SIZE_RX, '50x50')),
        medium: upgradeToHttps(link.replace(IMG_SIZE_RX, '150x150')),
        high: upgradeToHttps(link.replace(IMG_SIZE_RX, '500x500')),
        ultra: upgradeToHttps(link.replace(IMG_SIZE_RX, '500x500')),
        original: upgradeToHttps(link.replace(IMG_SIZE_RX, '500x500')),
    };
};

const safeOffset = (offset?: number) => Math.max(0, (offset ?? 0) - 1);

export const mapArtistBase = (a: SaavnArtistBaseResponse): ArtistBase => ({
    id: a.id,
    name: a.name,
    type: 'artist',
});

export const mapSong = (s: SaavnSongResponse): Song => {
    const isDolbyAtmos = Boolean(s.more_info?.is_dolby_content);
    const primaryQuality: QualityTag = s.more_info?.['320kbps'] === 'true' ? 'HIGH' : 'STANDARD';
    const qualityTags: QualityTag[] = [primaryQuality];
    const audioModes: AudioMode[] = isDolbyAtmos ? ['DOLBY_ATMOS'] : [];

    return {
        id: s.id,
        name: decodeHtmlEntities(s.title) ?? s.title,
        type: 'song',
        year: s.year ? Number(s.year) : null,
        release_date: s.more_info?.release_date ?? null,
        duration_ms: safeParseNumber(s.more_info?.duration) * 1000,
        explicit: s.explicit_content === '1',
        language: s.language,
        disc_number: null,
        track_number: null,
        copyright: s.more_info?.copyright_text ?? null,
        album: {
            id: s.more_info?.album_id,
            name: decodeHtmlEntities(s.more_info?.album) ?? 'unknown album',
            type: 'album',
        },
        artists: s.more_info?.artistMap?.primary_artists?.map(mapArtistBase) ?? [],
        image: imgFromSaavn(s.image),

        // Audiophile & Audio Quality
        quality_tags: qualityTags,
        audio_quality: primaryQuality,
        audio_modes: audioModes,
        is_dolby_atmos: isDolbyAtmos,
        bit_depth: null,
        sample_rate: null,

        // Music Acoustics & Volume Normalization
        bpm: null,
        key: null,
        key_scale: null,
        replay_gain: null,
        peak: null,

        // Industry & Catalog Metadata
        isrc: null,
        label: s.more_info?.label ?? null,
        version: null,
        popularity: safeParseNumber(s.play_count),
        url: s.perma_url ?? null,

        // Lyrics / Availability Flags
        has_lyrics: s.more_info?.has_lyrics === 'true',
        lyrics_id: s.more_info?.lyrics_id ?? null,
    };
};

export const mapSongBase = (s: SaavnSongResponse): SongBase => {
    const primaryQuality: QualityTag = s.more_info?.['320kbps'] === 'true' ? 'HIGH' : 'STANDARD';
    const qualityTags: QualityTag[] = [primaryQuality];

    return {
        id: s.id,
        name: decodeHtmlEntities(s.title) ?? s.title,
        type: 'song',
        year: s.year ? Number(s.year) : null,
        duration_ms: safeParseNumber(s.more_info?.duration) * 1000,
        explicit: s.explicit_content === '1',
        language: s.language,
        album: {
            id: s.more_info?.album_id ?? '',
            name: decodeHtmlEntities(s.more_info?.album) ?? 'unknown album',
            type: 'album',
        },
        artists: s.more_info?.artistMap?.primary_artists?.map(mapArtistBase) ?? [],
        image: imgFromSaavn(s.image),
        quality_tags: qualityTags,
        audio_quality: primaryQuality,
        isrc: null,
        version: null,
        popularity: safeParseNumber(s.play_count),
    };
};

export const mapArtist = (a: SaavnArtistResponse): Artist => ({
    id: a.artistId ?? a.id,
    name: decodeHtmlEntities(a.name) ?? a.name,
    type: 'artist',
    follower_count: safeParseNumber(a.follower_count),
    bio: (() => {
        try {
            return a.bio ? (JSON.parse(a.bio) as string) : null;
        } catch {
            return null;
        }
    })(),
    image: imgFromSaavn(a.image),
    popularity: safeParseNumber(a.follower_count),
    roles: [],
    artist_types: [],
    url: a.perma_url ?? null,
});

export const mapArtistSimilar = (a: SaavnArtistSimilarItem): Artist => ({
    id: a.id,
    name: decodeHtmlEntities(a.name) ?? a.name,
    type: 'artist',
    follower_count: 0,
    bio: a.bio ?? null,
    image: imgFromSaavn(a.image),
    popularity: null,
    roles: [],
    artist_types: a.dominantType ? [a.dominantType] : [],
    url: a.perma_url ?? null,
});

export const mapAlbum = (a: SaavnAlbumResponse): Album => {
    const albumId = a.id.trim();
    const isDolbyAtmos = Boolean(a.list?.some((s) => s.more_info?.is_dolby_content));
    return {
        id: albumId,
        name: decodeHtmlEntities(a.title) ?? a.title,
        type: 'album',
        release_date: a.year ? `${a.year}-01-01` : null,
        language: a.language,
        explicit: a.explicit_content === '1',
        total_songs: safeParseNumber(a.more_info?.song_count),
        popularity: safeParseNumber(a.play_count),
        artists: a.more_info?.artistMap?.primary_artists?.map(mapArtistBase) ?? [],
        image: imgFromSaavn(a.image),
        songs: a.list?.map(mapSongBase) ?? [],

        // Enriched Fields
        quality_tags: ['HIGH'],
        audio_quality: 'HIGH',
        audio_modes: isDolbyAtmos ? ['DOLBY_ATMOS'] : [],
        is_dolby_atmos: isDolbyAtmos,
        duration_ms: null,
        number_of_volumes: 1,
        upc: null,
        copyright: a.more_info?.copyright_text ?? null,
        label: a.list?.[0]?.more_info?.label ?? null,
        url: a.perma_url ?? null,
    };
};

export const mapAlbumBase = (a: SaavnAlbumResponse): Omit<Album, 'songs'> => {
    const albumList = Array.isArray(a.list) ? a.list : [];
    const isDolbyAtmos = albumList.some((s) => s.more_info?.is_dolby_content);
    const artistList = a.more_info?.artistMap?.primary_artists?.length
        ? a.more_info.artistMap.primary_artists
        : (a.more_info?.artistMap?.artists ?? []);
    const releaseDate = (a.more_info as { release_date?: string } | undefined)?.release_date;

    return {
        id: a.id,
        name: decodeHtmlEntities(a.title) ?? a.title,
        type: 'album',
        release_date: a.year ? `${a.year}-01-01` : (releaseDate ?? null),
        language: a.language || null,
        explicit: a.explicit_content === '1',
        total_songs: safeParseNumber(a.more_info?.song_count || a.list_count),
        popularity: safeParseNumber(a.play_count),
        artists: artistList.map(mapArtistBase),
        image: imgFromSaavn(a.image),

        // Enriched Fields
        quality_tags: ['HIGH'],
        audio_quality: 'HIGH',
        audio_modes: isDolbyAtmos ? ['DOLBY_ATMOS'] : [],
        is_dolby_atmos: isDolbyAtmos,
        duration_ms: null,
        number_of_volumes: 1,
        upc: null,
        copyright: a.more_info?.copyright_text ?? null,
        label: albumList[0]?.more_info?.label ?? null,
        url: a.perma_url ?? null,
    };
};

type SaavnPlaylistLike = SaavnPlaylistResponse | SaavnFeaturedPlaylistItem | SaavnChartItem | SaavnArtistPlaylistItem;

export const mapPlaylistBase = (p: SaavnPlaylistLike): PlaylistBase => {
    const moreInfo = 'more_info' in p ? p.more_info : undefined;
    const firstname = moreInfo && 'firstname' in moreInfo ? moreInfo.firstname : undefined;
    const lastname = moreInfo && 'lastname' in moreInfo ? moreInfo.lastname : undefined;
    const uid = moreInfo && 'uid' in moreInfo ? moreInfo.uid : undefined;
    const songCount =
        ('list_count' in p ? p.list_count : undefined) ??
        (moreInfo && 'song_count' in moreInfo ? moreInfo.song_count : undefined) ??
        ('numsongs' in p ? p.numsongs : undefined) ??
        ('count' in p ? p.count : undefined);

    return {
        id: p.id,
        name: decodeHtmlEntities(p.title) ?? p.title,
        description:
            'header_desc' in p && p.header_desc
                ? (decodeHtmlEntities(p.header_desc) ?? p.header_desc)
                : 'subtitle' in p && p.subtitle
                  ? (decodeHtmlEntities(p.subtitle) ?? p.subtitle)
                  : null,
        type: 'playlist',
        playlist_type: 'list_type' in p && p.list_type?.toLowerCase() === 'user' ? 'user' : 'editorial',
        explicit: ('explicit_content' in p ? p.explicit_content : undefined) === '1',
        total_songs: safeParseNumber(songCount),
        image: imgFromSaavn(p.image),
        duration_ms: null,
        popularity: null,
        url: p.perma_url ?? null,
        creator: firstname
            ? {
                  id: String(uid ?? ''),
                  name: `${firstname} ${lastname ?? ''}`.trim(),
              }
            : null,
        last_updated: moreInfo && 'last_updated' in moreInfo && moreInfo.last_updated ? moreInfo.last_updated : null,
        created_at: null,
    };
};

export const mapPlaylist = (p: SaavnPlaylistResponse): Playlist => ({
    ...mapPlaylistBase(p),
    songs: Array.isArray(p.list) ? p.list.map(mapSong) : null,
});

export const mapBrowseChannel = (c: SaavnChannelItem): BrowseCategory => ({
    id: c.id,
    name: decodeHtmlEntities(c.title) ?? c.title,
    type: 'channel',
    image: imgFromSaavn(c.image),
    url: c.perma_url ?? null,
});

export const mapBrowseStation = (s: SaavnFeaturedStation): BrowseStation => ({
    id: s.id,
    name: decodeHtmlEntities(s.title) ?? s.title,
    description: decodeHtmlEntities(s.more_info?.description ?? s.subtitle) ?? null,
    type: 'radio_station',
    language: s.more_info?.language ?? null,
    station_type: s.more_info?.featured_station_type ?? null,
    image: imgFromSaavn(s.image),
    url: s.perma_url ?? null,
});

export const mapTopSearchItem = (item: SaavnTopSearchItem): TopSearchItem => ({
    id: item.id,
    name: decodeHtmlEntities(item.title) ?? item.title,
    type: item.type,
    subtitle: decodeHtmlEntities(item.subtitle) ?? null,
    image: imgFromSaavn(item.image),
    url: item.perma_url ?? null,
});

export const mapLabel = (l: SaavnLabelResponse): Label => ({
    id: l.labelId,
    name: decodeHtmlEntities(l.name) ?? l.name,
    type: 'label',
    description: null,
    image: imgFromSaavn(l.image),
    albums_count: l.topAlbums?.total ?? l.topAlbums?.albums?.length ?? null,
    url: l.urls?.albums ?? l.urls?.songs ?? null,
    albums: l.topAlbums?.albums
        ? createPaginatedResponse({
              items: l.topAlbums.albums.map(mapAlbumBase),
              total: l.topAlbums.total ?? l.topAlbums.albums.length,
              offset: 0,
              limit: l.topAlbums.albums.length,
              hasNext: !l.topAlbums.last_page,
          })
        : undefined,
    top_songs: l.topSongs?.songs
        ? createPaginatedResponse({
              items: l.topSongs.songs.map(mapSongBase),
              total: l.topSongs.total ?? l.topSongs.songs.length,
              offset: 0,
              limit: l.topSongs.songs.length,
              hasNext: !l.topSongs.last_page,
          })
        : undefined,
});

/* -------------------------------------------------------------------------- */
/*                              search mappers                                */
/* -------------------------------------------------------------------------- */

export const mapGlobalSearch = (s: SaavnSearchResponse): GlobalSearchResult => ({
    topQuery:
        s.topquery?.data.map((i) => ({
            id: i.id,
            name: i.title,
            type: i.type as Exclude<SearchType, 'all'>,
            image: imgFromSaavn(i.image),
            artists: i.more_info?.primary_artists,
        })) ?? [],
    songs:
        s.songs?.data.map((i) => ({
            id: i.id,
            name: i.title,
            type: 'song',
            image: imgFromSaavn(i.image),
            album: i.more_info?.album ?? 'Unknown Album',
            artists: i.more_info?.primary_artists ?? 'Unknown Artists',
        })) ?? [],
    albums:
        s.albums?.data.map((i) => ({
            id: i.id,
            name: i.title,
            type: 'album',
            image: imgFromSaavn(i.image),
            artists: i.more_info?.music ?? 'Unknown Artists',
        })) ?? [],
    artists:
        s.artists?.data.map((i) => ({
            id: i.id,
            name: i.name ?? i.title,
            type: 'artist',
            image: imgFromSaavn(i.image),
        })) ?? [],
    playlists:
        s.playlists?.data.map((i) => ({
            id: i.id,
            name: i.title,
            type: 'playlist',
            image: imgFromSaavn(i.image),
        })) ?? [],
});

export const mapSearchSong = (s: SaavnSearchSongResponse, limit?: number): SearchSong =>
    createPaginatedResponse({
        items: s.results.map(mapSongBase),
        limit,
        total: s.total,
        offset: safeOffset(s.start),
    });

export const mapSearchAlbum = (a: SaavnSearchAlbumResponse, limit?: number): SearchAlbum =>
    createPaginatedResponse({
        items: a.results.map((i) => ({
            id: i.id,
            name: i.title,
            release_date: i.year ? `${i.year}-01-01` : null,
            type: 'album' as const,
            language: i.language,
            explicit: i.explicit_content === '1',
            image: imgFromSaavn(i.image),
        })),
        limit,
        total: a.total,
        offset: safeOffset(a.start),
    });

export const mapSearchPlaylist = (p: SaavnSearchPlaylistResponse, limit?: number): SearchPlaylist =>
    createPaginatedResponse({
        items: p.results.map((i) => ({
            id: i.id,
            name: i.title,
            type: 'playlist' as const,
            image: imgFromSaavn(i.image),
            total_songs: safeParseNumber(i.more_info?.song_count),
            language: i.more_info?.language,
            explicit: i.explicit_content === '1',
        })),
        limit,
        total: p.total,
        offset: safeOffset(p.start),
    });

export const mapSearchArtist = (a: SaavnSearchArtistResponse, limit?: number): SearchArtist =>
    createPaginatedResponse({
        items: a.results.map((i) => ({
            id: i.id,
            name: i.name,
            type: 'artist' as const,
            image: imgFromSaavn(i.image),
        })),
        limit,
        total: a.total,
        offset: safeOffset(a.start),
    });
