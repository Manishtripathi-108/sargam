import { resolveProvider, type ServiceOptions } from '../providers';
import type { BrowseEntityType } from '../types/core/browse.model';
import { executeProvider } from '../utils/error.utils';
import type { Pagination } from '../validators/pagination.validators';

export const getBrowseModules = (opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).browse.getModules(), 'Failed to fetch browse modules');

export const getTrending = (
    params: Pagination & {
        type?: BrowseEntityType;
        language?: string;
        opts: ServiceOptions;
    }
) => executeProvider(() => resolveProvider(params.opts).browse.getTrending(params), 'Failed to fetch trending');

export const getCharts = (params: Pagination & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getCharts(params), 'Failed to fetch charts');

export const getNewReleases = (params: Pagination & { language?: string; opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getNewReleases(params), 'Failed to fetch new releases');

export const getBrowseAlbums = (params: Pagination & { language?: string; opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getAlbums(params), 'Failed to fetch albums');

export const getFeaturedPlaylists = (params: Pagination & { opts: ServiceOptions }) =>
    executeProvider(
        () => resolveProvider(params.opts).browse.getFeaturedPlaylists(params),
        'Failed to fetch featured playlists'
    );

export const getAlbumsByYear = (
    params: Pagination & {
        year: string | number;
        language?: string;
        opts: ServiceOptions;
    }
) =>
    executeProvider(
        () => resolveProvider(params.opts).browse.getAlbumsByYear(params),
        'Failed to fetch albums by year'
    );

export const getGenres = (params: Pagination & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getGenres(params), 'Failed to fetch genres');

export const getGenreById = (params: Pagination & { id: string; opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getGenreById(params), 'Failed to fetch genre');

export const getMoods = (params: Pagination & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getMoods(params), 'Failed to fetch moods');

export const getStations = (params: Pagination & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getStations(params), 'Failed to fetch stations');

export const getStationSongs = (params: { id: string; language?: string; limit: number; opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getStationSongs(params), 'Failed to fetch station songs');

export const getTopSearches = (opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).browse.getTopSearches(), 'Failed to fetch top searches');

export const getTopShows = (params: Pagination & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).browse.getTopShows(params), 'Failed to fetch top shows');
