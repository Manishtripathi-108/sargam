import { resolveProvider, type ArtistContentInput, type PaginationInput, type ServiceOptions } from '../providers';
import { executeProvider } from '../utils/error.utils';

export const getArtistById = (id: string, opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).artists.getById(id), 'Failed to fetch artist');

export const getArtistByLink = (link: string, opts: ServiceOptions) =>
    executeProvider(() => resolveProvider(opts).artists.getByLink(link), 'Failed to fetch artist');

export const getArtistSongs = (params: ArtistContentInput & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).artists.getSongs(params), 'Failed to fetch artist songs');

export const getArtistAlbums = (params: ArtistContentInput & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).artists.getAlbums(params), 'Failed to fetch artist albums');

export const getSimilarArtists = (params: PaginationInput & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).artists.getSimilar(params), 'Failed to fetch similar artists');

export const getArtistPlaylists = (params: ArtistContentInput & { opts: ServiceOptions }) =>
    executeProvider(
        () => resolveProvider(params.opts).artists.getPlaylists(params),
        'Failed to fetch artist playlists'
    );

export const getArtistRadio = (params: PaginationInput & { opts: ServiceOptions }) =>
    executeProvider(() => resolveProvider(params.opts).artists.getRadio(params), 'Failed to fetch artist radio');
