import type {
    GlobalSearchResult,
    SearchAlbum,
    SearchArtist,
    SearchPlaylist,
    SearchSong,
    SearchParams,
} from '../../types/core/search.model';
import type { SaavnSearchResponse } from '../../types/saavn';
import { assertData, notFound } from '../../utils/error.utils';
import { readOffsetPage } from '../shared/pagination.reader';
import { saavnClient } from './saavn.client';
import { mapGlobalSearch, mapSearchAlbum, mapSearchArtist, mapSearchPlaylist, mapSearchSong } from './saavn.mapper';
import SAAVN_ROUTES from './saavn.routes';

export async function all(p: SearchParams): Promise<GlobalSearchResult> {
    const res = await saavnClient.get<SaavnSearchResponse>('/', {
        params: { query: p.query, __call: SAAVN_ROUTES.SEARCH.ALL },
    });

    return mapGlobalSearch(
        assertData(
            res.data,
            '[Saavn] No results found',
            (d) =>
                !d.topquery?.data?.length &&
                !d.songs?.data?.length &&
                !d.albums?.data?.length &&
                !d.artists?.data?.length &&
                !d.playlists?.data?.length
        )
    );
}

function searchSection<T extends { results: unknown[] }, U>(
    params: SearchParams,
    endpoint: string,
    map: (data: T, limit: number) => { items: U[]; total: number },
    message: string
) {
    const { offset, limit, query } = params;
    return readOffsetPage({
        offset,
        limit,
        pageSize: limit,
        fetchPage: async (pageIndex) => {
            const res = await saavnClient.get<T>('/', {
                params: { q: query, p: pageIndex + 1, n: limit, __call: endpoint },
            });
            const data = assertData(res.data, message, (value) => !Array.isArray(value.results));
            if (offset === 0 && data.results.length === 0) throw notFound(message);
            const { items, total } = map(data, limit);
            return { items, total };
        },
    });
}

export function songs(params: SearchParams): Promise<SearchSong> {
    return searchSection(params, SAAVN_ROUTES.SEARCH.SONGS, mapSearchSong, '[Saavn] No songs found');
}

export function albums(params: SearchParams): Promise<SearchAlbum> {
    return searchSection(params, SAAVN_ROUTES.SEARCH.ALBUMS, mapSearchAlbum, '[Saavn] No albums found');
}

export function artists(params: SearchParams): Promise<SearchArtist> {
    return searchSection(params, SAAVN_ROUTES.SEARCH.ARTISTS, mapSearchArtist, '[Saavn] No artists found');
}

export function playlists(params: SearchParams): Promise<SearchPlaylist> {
    return searchSection(params, SAAVN_ROUTES.SEARCH.PLAYLISTS, mapSearchPlaylist, '[Saavn] No playlists found');
}
