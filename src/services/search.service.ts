import { resolveProvider, type ServiceOptions } from '../providers';
import type { SearchParams } from '../types/core/search.model';
import { executeProvider } from '../utils/error.utils';
import type { SearchType } from '../validators/common.validators';

type SearchParamsWithOpts = SearchParams & {
    opts: ServiceOptions;
};

export const globalSearch = (
    params: SearchParamsWithOpts & {
        type: SearchType;
    }
) => {
    const search = resolveProvider(params.opts).search;

    return executeProvider(() => {
        switch (params.type) {
            case 'song':
                return search.songs(params);
            case 'album':
                return search.albums(params);
            case 'artist':
                return search.artists(params);
            case 'playlist':
                return search.playlists(params);
            case 'all':
            default:
                return search.all(params);
        }
    }, 'Search failed');
};

export const searchSongs = (params: SearchParamsWithOpts) =>
    executeProvider(() => resolveProvider(params.opts).search.songs(params), 'Song search failed');

export const searchAlbums = (params: SearchParamsWithOpts) =>
    executeProvider(() => resolveProvider(params.opts).search.albums(params), 'Album search failed');

export const searchArtists = (params: SearchParamsWithOpts) =>
    executeProvider(() => resolveProvider(params.opts).search.artists(params), 'Artist search failed');

export const searchPlaylists = (params: SearchParamsWithOpts) =>
    executeProvider(() => resolveProvider(params.opts).search.playlists(params), 'Playlist search failed');
