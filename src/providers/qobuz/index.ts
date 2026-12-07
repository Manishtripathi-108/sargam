import { createPaginatedResponse } from '../../utils/pagination.utils';
import type { PaginationInput } from '../provider.types';
import * as QobuzAlbums from './qobuz.albums';
import * as QobuzArtists from './qobuz.artists';
import * as QobuzAuth from './qobuz.auth';
import * as QobuzBrowse from './qobuz.browse';
import * as QobuzFeatured from './qobuz.featured';
import * as QobuzLabels from './qobuz.labels';
import * as QobuzPlaylists from './qobuz.playlists';
import * as QobuzSearch from './qobuz.search';
import * as QobuzSongs from './qobuz.songs';

const qobuzLabelsAdapter = {
    getById: QobuzLabels.getById,
    getByLink: QobuzLabels.getByLink,
    getAlbums: async ({ id, limit, offset }: PaginationInput) => {
        const res = await QobuzLabels.getAlbums(id, { limit, offset });
        return createPaginatedResponse({
            items: res.albums.items,
            total: res.albums.total,
            offset,
            limit,
        });
    },
    search: QobuzLabels.search,
    getAllAlbums: QobuzLabels.getAllAlbums,
};

export const QobuzProvider = {
    songs: QobuzSongs,
    albums: QobuzAlbums,
    artists: QobuzArtists,
    playlists: QobuzPlaylists,
    labels: qobuzLabelsAdapter,
    browse: QobuzBrowse,
    search: QobuzSearch,
    featured: QobuzFeatured,
    auth: QobuzAuth,
};

export default QobuzProvider;
