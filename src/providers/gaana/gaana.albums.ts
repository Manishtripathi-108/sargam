import type { Album } from '../../types/core/album.model';
import type { Paginated } from '../../types/core/pagination.model';
import type { Song } from '../../types/core/song.model';
import type { GaanaAlbumResponse, GaanaSimilarAlbumsResponse } from '../../types/gaana';
import { assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { gaanaClient, gaanaRecClient } from './gaana.client';
import { mapAlbum, mapAlbumBase, mapSong } from './gaana.mapper';
import GAANA_ROUTES from './gaana.routes';

async function fetchRawAlbum(seokey: string): Promise<GaanaAlbumResponse> {
    const res = await gaanaClient.post<GaanaAlbumResponse>('/', null, {
        params: {
            type: GAANA_ROUTES.WEB.ALBUM_DETAILS,
            seokey,
        },
    });

    return assertData(
        res.data,
        '[Gaana] Album not found',
        (d) => d.status === 0 || !d.album?.album_id || d.album.title === 'Undefined'
    );
}

export async function getById(id: string): Promise<Album> {
    const data = await fetchRawAlbum(id);
    return mapAlbum(data);
}

export async function getByLink(link: string): Promise<Album> {
    const seokey = extractId(link, 'gaana', 'album');
    return getById(seokey);
}

export async function getSongs({ id }: PaginationInput): Promise<Paginated<Song>> {
    const album = await fetchRawAlbum(id);
    const tracks = assertData(album.tracks, '[Gaana] Album tracks not found');
    const items = tracks.map(mapSong);

    return createPaginatedResponse({
        items,
        total: items.length,
        offset: 0,
        limit: items.length,
        hasNext: false,
    });
}

export async function getSuggestions({ id }: PaginationInput): Promise<Paginated<Omit<Album, 'songs'>>> {
    let albumId = id;
    if (!/^\d+$/.test(id)) {
        const albumDetails = await fetchRawAlbum(id);
        albumId = assertData(albumDetails.album?.album_id, '[Gaana] Album ID not found for suggestions');
    }

    const res = await gaanaRecClient.get<GaanaSimilarAlbumsResponse>(
        GAANA_ROUTES.REC.SIMILAR_ALBUMS.replace('{id}', albumId)
    );

    const data = assertData(
        res.data,
        '[Gaana] Suggested albums not found',
        (d) => !Array.isArray(d.album) || d.album.length === 0
    );

    const items = data.album!.map(mapAlbumBase);
    return createPaginatedResponse({
        items,
        total: items.length,
        offset: 0,
        limit: items.length,
        hasNext: false,
    });
}
