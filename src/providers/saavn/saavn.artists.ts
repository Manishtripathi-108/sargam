import type { Album } from '../../types/core/album.model';
import type { Artist } from '../../types/core/artist.model';
import type { Paginated } from '../../types/core/pagination.model';
import type { PlaylistBase } from '../../types/core/playlist.model';
import type { Song } from '../../types/core/song.model';
import type { SaavnArtistAlbumsResponse, SaavnArtistResponse, SaavnArtistSongsResponse } from '../../types/saavn';
import { assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { ArtistContentInput, PaginationInput } from '../provider.types';
import { readOffsetPage } from '../shared/pagination.reader';
import { saavnClient } from './saavn.client';
import { mapAlbumBase, mapArtist, mapArtistSimilar, mapPlaylistBase, mapSong } from './saavn.mapper';
import SAAVN_ROUTES from './saavn.routes';
import { fetchStationSongs } from './saavn.songs';

export async function getById(id: string): Promise<Artist> {
    const res = await saavnClient.get<SaavnArtistResponse>('/', {
        params: {
            artistId: id,
            __call: SAAVN_ROUTES.ARTIST.DETAILS,
        },
    });

    return mapArtist(assertData(res.data, '[Saavn] Artist not found', (d) => !d.artistId?.trim() || !d.name?.trim()));
}

export async function getByLink(link: string): Promise<Artist> {
    const token = extractId(link, 'saavn', 'artist');

    const res = await saavnClient.get<SaavnArtistResponse>('/', {
        params: {
            token,
            type: 'artist',
            __call: SAAVN_ROUTES.ARTIST.LINK,
        },
    });

    return mapArtist(assertData(res.data, '[Saavn] Artist not found', (d) => !d.artistId?.trim() || !d.name?.trim()));
}

export async function getSongs(params: ArtistContentInput): Promise<Paginated<Song>> {
    return getArtistPage<SaavnArtistSongsResponse, Song>(
        params,
        SAAVN_ROUTES.ARTIST.SONGS,
        '[Saavn] Artist songs not found',
        (data) => {
            const songs = data.topSongs;
            return {
                items: Array.isArray(songs?.songs) ? songs.songs.map(mapSong) : [],
                total: songs?.total,
                hasNext: !songs?.last_page,
            };
        }
    );
}

export async function getAlbums(params: ArtistContentInput): Promise<Paginated<Omit<Album, 'songs'>>> {
    return getArtistPage<SaavnArtistAlbumsResponse, Omit<Album, 'songs'>>(
        params,
        SAAVN_ROUTES.ARTIST.ALBUMS,
        '[Saavn] Artist albums not found',
        (data) => {
            const albums = data.topAlbums;
            return {
                items: Array.isArray(albums?.albums) ? albums.albums.map(mapAlbumBase) : [],
                total: albums?.total,
                hasNext: !albums?.last_page,
            };
        }
    );
}

async function getArtistPage<T extends { artistId: string; name: string }, U>(
    { id, offset, limit, sortBy, sortOrder }: ArtistContentInput,
    endpoint: string,
    message: string,
    map: (data: T) => { items: U[]; total?: number; hasNext: boolean }
): Promise<Paginated<U>> {
    const fetchPage = async (page: number) => {
        const res = await saavnClient.get<T>('/', {
            params: { artistId: id, page, category: sortBy, sort_order: sortOrder, __call: endpoint },
        });
        return map(assertData(res.data, message, (data) => !data.artistId?.trim() || !data.name?.trim()));
    };

    // The artist endpoints use fixed, zero-based pages and do not accept a page size.
    const first = await fetchPage(0);
    const pageSize = assertData(first.items, message).length;
    if (first.total !== undefined && offset >= first.total) {
        return createPaginatedResponse({ items: [], total: first.total, offset, limit, hasNext: false });
    }
    return readOffsetPage({
        offset,
        limit,
        pageSize,
        fetchPage: (page) => (page === 0 ? Promise.resolve(first) : fetchPage(page)),
    });
}

export async function getSimilar({ id, limit, offset }: PaginationInput): Promise<Paginated<Artist>> {
    const res = await saavnClient.get<SaavnArtistResponse>('/', {
        params: {
            artistId: id,
            __call: SAAVN_ROUTES.ARTIST.DETAILS,
        },
    });

    const data = assertData(
        res.data,
        '[Saavn] Similar artists not found',
        (d) =>
            !d.artistId?.trim() || !d.name?.trim() || !Array.isArray(d.similarArtists) || d.similarArtists.length === 0
    );
    const similar = data.similarArtists.map(mapArtistSimilar);
    const paginated = similar.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: similar.length,
        offset,
        limit,
    });
}

export async function getPlaylists({ id, limit, offset }: PaginationInput): Promise<Paginated<PlaylistBase>> {
    const res = await saavnClient.get<SaavnArtistResponse>('/', {
        params: {
            artistId: id,
            __call: SAAVN_ROUTES.ARTIST.DETAILS,
        },
    });

    const data = assertData(res.data, '[Saavn] Artist not found', (d) => !d.artistId?.trim() || !d.name?.trim());
    const rawPlaylists = assertData(
        [...(data.dedicated_artist_playlist ?? []), ...(data.featured_artist_playlist ?? [])],
        '[Saavn] Artist playlists not found'
    );
    const seen = new Set<string>();
    const uniquePlaylists: PlaylistBase[] = [];

    for (const item of rawPlaylists) {
        if (!item?.id || seen.has(item.id)) continue;
        seen.add(item.id);
        uniquePlaylists.push(mapPlaylistBase(item));
    }

    const paginated = uniquePlaylists.slice(offset, offset + limit);
    return createPaginatedResponse({
        items: paginated,
        total: uniquePlaylists.length,
        offset,
        limit,
    });
}

export async function getRadio({ id, limit, offset }: PaginationInput): Promise<Paginated<Song>> {
    const artist = await getById(id);

    const stationRes = await saavnClient.get<{ stationid?: string }>('/', {
        params: {
            artistid: id,
            name: artist.name,
            query: artist.name,
            __call: SAAVN_ROUTES.BROWSE.ARTIST_STATION,
        },
    });

    const stationId = assertData(stationRes.data?.stationid, '[Saavn] Failed to create artist radio station');
    const songs = assertData(await fetchStationSongs(stationId, limit), '[Saavn] Artist radio tracks not found');
    return createPaginatedResponse({
        items: songs,
        total: songs.length,
        offset,
        limit,
        hasNext: songs.length >= limit,
    });
}
