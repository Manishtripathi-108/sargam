import { resolveProvider, type PaginationInput, type ServiceOptions } from '../providers';
import { executeProvider } from '../utils/error.utils';

export const getLabelById = (id: string, opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).labels.getById(id), 'Failed to fetch label');

export const getLabelByLink = (link: string, opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).labels.getByLink(link), 'Failed to fetch label');

export const getLabelAlbums = (params: PaginationInput & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).labels.getAlbums(params), 'Failed to fetch label albums');
