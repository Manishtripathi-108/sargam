import { resolveProvider, type PaginationInput, type ServiceOptions } from '../providers';
import { executeProvider } from '../utils/error.utils';

export const getPlaylistById = (id: string, opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).playlists.getById(id), 'Failed to fetch playlist');

export const getPlaylistByLink = (link: string, opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).playlists.getByLink(link), 'Failed to fetch playlist');

export const getPlaylistSongs = (params: PaginationInput & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).playlists.getSongs(params), 'Failed to fetch playlist songs');

export const getPlaylistSuggestions = (params: PaginationInput & { opts: ServiceOptions }) =>
    executeProvider(
        () => resolveProvider(params.opts).playlists.getSuggestions(params),
        'Failed to fetch playlist suggestions'
    );
