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

export async function getSongs({
    id,
    limit,
    offset,
    page,
    sortBy,
    sortOrder,
}: ArtistContentInput): Promise<Paginated<Song>> {
    const res = await saavnClient.get<SaavnArtistSongsResponse>('/', {
        params: {
            artistId: id,
            // ! Saavn artist endpoints are 0-based, unlike search and browse (1-based).
            page: page - 1,
            category: sortBy,
            sort_order: sortOrder,
            __call: SAAVN_ROUTES.ARTIST.SONGS,
        },
    });

    const data = assertData(
        res.data,
        '[Saavn] Artist songs not found',
        (d) =>
            !d.artistId?.trim() || !d.name?.trim() || !Array.isArray(d.topSongs?.songs) || d.topSongs.songs.length === 0
    );

    return createPaginatedResponse({
        items: data.topSongs.songs.map(mapSong),
        offset,
        limit,
        total: data.topSongs?.total ?? 0,
        hasNext: !data.topSongs?.last_page,
    });
}

export async function getAlbums({
    id,
    limit,
    offset,
    page,
    sortBy,
    sortOrder,
}: ArtistContentInput): Promise<Paginated<Omit<Album, 'songs'>>> {
    const res = await saavnClient.get<SaavnArtistAlbumsResponse>('/', {
        params: {
            artistId: id,
            // ! Saavn artist endpoints are 0-based, unlike search and browse (1-based).
            page: page - 1,
            category: sortBy,
            sort_order: sortOrder,
            __call: SAAVN_ROUTES.ARTIST.ALBUMS,
        },
    });

    const data = assertData(
        res.data,
        '[Saavn] Artist albums not found',
        (d) =>
            !d.artistId?.trim() ||
            !d.name?.trim() ||
            !Array.isArray(d.topAlbums?.albums) ||
            d.topAlbums.albums.length === 0
    );

    return createPaginatedResponse({
        items: data.topAlbums.albums.map(mapAlbumBase),
        offset,
        limit,
        total: data.topAlbums?.total ?? 0,
        hasNext: !data.topAlbums?.last_page,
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
