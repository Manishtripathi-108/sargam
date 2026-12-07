import type { Album } from '../../types/core/album.model';
import type { Artist } from '../../types/core/artist.model';
import type { Paginated } from '../../types/core/pagination.model';
import type { Song } from '../../types/core/song.model';
import type { TidalArtist, TidalPaginatedResponse, TidalSearchAlbum, TidalTrack } from '../../types/tidal';
import { AppError, assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { tidalClient } from './tidal.client';
import { mapAlbumBase, mapArtist, mapSong } from './tidal.mapper';
import TIDAL_ROUTES from './tidal.routes';

export async function getById(id: string): Promise<Artist> {
    const res = await tidalClient.get<TidalArtist>(`${TIDAL_ROUTES.ARTIST.DETAILS}/${id}`);
    const artist = assertData(res.data, '[Tidal] Artist not found');
    return mapArtist(artist);
}

export async function getByIds(ids: string | string[]): Promise<Artist[]> {
    const idList = Array.isArray(ids) ? ids : ids.split(',').map((id) => id.trim());
    const artists = await Promise.all(idList.map((id) => getById(id).catch(() => null)));

    return artists.filter((artist): artist is Artist => artist !== null);
}

export async function getByLink(link: string): Promise<Artist> {
    const id = extractId(link, 'tidal', 'artist');
    return getById(id);
}

export async function getTopTracks({ id, limit, offset }: PaginationInput): Promise<Paginated<Song>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(
        TIDAL_ROUTES.ARTIST.TOP_TRACKS.replace('{id}', id),
        {
            params: {
                limit,
                offset,
            },
        }
    );

    const data = assertData(
        res.data,
        '[Tidal] Top tracks not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );

    return createPaginatedResponse({
        items: data.items.map(mapSong),
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export const getSongs = getTopTracks;

export async function getAlbums({ id, limit, offset }: PaginationInput): Promise<Paginated<Omit<Album, 'songs'>>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalSearchAlbum>>(
        TIDAL_ROUTES.ARTIST.ALBUMS.replace('{id}', id),
        {
            params: {
                limit,
                offset,
            },
        }
    );

    const data = assertData(
        res.data,
        '[Tidal] Albums not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );

    return createPaginatedResponse({
        items: data.items.map(mapAlbumBase),
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getSimilar({ id, limit, offset }: PaginationInput): Promise<Paginated<Artist>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalArtist>>(
        TIDAL_ROUTES.ARTIST.SIMILAR.replace('{id}', id),
        {
            params: {
                limit,
                offset,
            },
        }
    );

    const data = assertData(
        res.data,
        '[Tidal] Similar artists not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );

    return createPaginatedResponse({
        items: data.items.map(mapArtist),
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getRadio({ id, limit, offset }: PaginationInput): Promise<Paginated<Song>> {
    const res = await tidalClient.get<TidalPaginatedResponse<TidalTrack>>(
        TIDAL_ROUTES.ARTIST_EXTRA.RADIO.replace('{id}', id),
        {
            params: {
                limit,
                offset,
            },
        }
    );

    const data = assertData(
        res.data,
        '[Tidal] Artist radio not found',
        (d) => !Array.isArray(d.items) || d.items.length === 0
    );
    return createPaginatedResponse({
        items: data.items.map(mapSong),
        total: data.totalNumberOfItems,
        offset,
        limit,
        hasNext: offset + data.items.length < data.totalNumberOfItems,
    });
}

export async function getPlaylists(_params: PaginationInput): Promise<never> {
    throw new AppError('[Tidal] Artist playlists are not supported by this provider', 501);
}
