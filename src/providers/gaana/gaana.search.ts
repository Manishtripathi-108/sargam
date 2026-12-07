import type {
    GlobalSearchResult,
    SearchAlbum,
    SearchArtist,
    SearchParams,
    SearchPlaylist,
    SearchSong,
} from '../../types/core/search.model';
import type {
    GaanaSearchAlbumItem,
    GaanaSearchArtistItem,
    GaanaSearchPlaylistItem,
    GaanaSearchResponse,
    GaanaSearchTrackItem,
    GlobalSearchResponse,
} from '../../types/gaana';
import { assertData } from '../../utils/error.utils';
import { gaanaClient } from './gaana.client';
import { mapGlobalSearch, mapSearchAlbums, mapSearchArtists, mapSearchPlaylists, mapSearchSongs } from './gaana.mapper';
import GAANA_ROUTES from './gaana.routes';

export async function all(p: SearchParams): Promise<GlobalSearchResult> {
    const res = await gaanaClient.post<GlobalSearchResponse>('/', null, {
        params: {
            type: GAANA_ROUTES.WEB.SEARCH,
            keyword: p.query,
        },
    });

    const data = assertData(res.data, '[Gaana] No results found', (d): boolean => {
        const groups = d.gr;
        return !Array.isArray(groups) || groups.every((g) => !Array.isArray(g.gd) || g.gd.length === 0);
    });

    return mapGlobalSearch(data);
}

async function fetchSearchSection<T>(
    query: string,
    secType: 'track' | 'album' | 'artist' | 'playlist',
    expectedTy: 'Track' | 'Album' | 'Artist' | 'Playlist',
    notFoundMessage: string
): Promise<T[]> {
    const res = await gaanaClient.post<GaanaSearchResponse>('/', null, {
        params: {
            type: GAANA_ROUTES.WEB.SEARCH,
            secType,
            keyword: query,
        },
    });

    const data = assertData(res.data, notFoundMessage, (d) => !Array.isArray(d.gr) || d.gr.length === 0);
    const group = data.gr.find((g) => g.ty === expectedTy) ?? data.gr[0];
    return assertData(group?.gd, notFoundMessage) as T[];
}

export async function songs(p: SearchParams): Promise<SearchSong> {
    const items = await fetchSearchSection<GaanaSearchTrackItem>(p.query, 'track', 'Track', '[Gaana] No songs found');
    return mapSearchSongs(items);
}

export async function albums(p: SearchParams): Promise<SearchAlbum> {
    const items = await fetchSearchSection<GaanaSearchAlbumItem>(p.query, 'album', 'Album', '[Gaana] No albums found');
    return mapSearchAlbums(items);
}

export async function artists(p: SearchParams): Promise<SearchArtist> {
    const items = await fetchSearchSection<GaanaSearchArtistItem>(
        p.query,
        'artist',
        'Artist',
        '[Gaana] No artists found'
    );
    return mapSearchArtists(items);
}

export async function playlists(p: SearchParams): Promise<SearchPlaylist> {
    const items = await fetchSearchSection<GaanaSearchPlaylistItem>(
        p.query,
        'playlist',
        'Playlist',
        '[Gaana] No playlists found'
    );
    return mapSearchPlaylists(items);
}
