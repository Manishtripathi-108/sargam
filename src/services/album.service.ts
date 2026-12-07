import { resolveProvider, type PaginationInput, type ServiceOptions } from '../providers';
import { executeProvider } from '../utils/error.utils';

export const getAlbumById = (id: string, opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).albums.getById(id), 'Failed to fetch album');

export const getAlbumByLink = (link: string, opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).albums.getByLink(link), 'Failed to fetch album');

export const getAlbumSongs = (params: PaginationInput & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).albums.getSongs(params), 'Failed to fetch album songs');

export const getAlbumSuggestions = (params: PaginationInput & { opts: ServiceOptions }) =>
    executeProvider(
        () => resolveProvider(params.opts).albums.getSuggestions(params),
        'Failed to fetch album suggestions'
    );
