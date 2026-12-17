import type { BrowseEntityType } from '../../types/core/browse.model';
import { AppError } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import type { Pagination } from '../../validators/pagination.validators';
import * as QobuzFeatured from './qobuz.featured';

export async function getModules() {
    return QobuzFeatured.getDiscoveryContent();
}

export async function getTrending({
    type = 'album',
    limit,
    offset,
}: Pagination & {
    type?: BrowseEntityType;
    language?: string;
}) {
    if (type === 'playlist') {
        const res = await QobuzFeatured.getFeaturedPlaylists({ limit, offset });
        return createPaginatedResponse({
            items: res.playlists.items,
            total: res.playlists.total,
            offset,
            limit,
        });
    }
    if (type === 'song') {
        throw new AppError('[Qobuz] Trending songs are not supported; use type=album or type=playlist', 501);
    }

    const res = await QobuzFeatured.getFeaturedAlbums('most-streamed', {
        limit,
        offset,
    });
    return createPaginatedResponse({
        items: res.albums.items,
        total: res.albums.total,
        offset,
        limit,
    });
}

export async function getNewReleases({ limit, offset }: Pagination & { language?: string }) {
    const res = await QobuzFeatured.getFeaturedAlbums('new-releases-full', {
        limit,
        offset,
    });
    return createPaginatedResponse({
        items: res.albums.items,
        total: res.albums.total,
        offset,
        limit,
    });
}

export async function getAlbums({ limit, offset }: Pagination & { language?: string }) {
    const res = await QobuzFeatured.getFeaturedAlbums('new-releases', {
        limit,
        offset,
    });
    return createPaginatedResponse({
        items: res.albums.items,
        total: res.albums.total,
        offset,
        limit,
    });
}

export async function getFeaturedPlaylists({ limit, offset }: Pagination) {
    const res = await QobuzFeatured.getFeaturedPlaylists({ limit, offset });
    return createPaginatedResponse({
        items: res.playlists.items,
        total: res.playlists.total,
        offset,
        limit,
    });
}

export async function getCharts({ limit, offset }: Pagination) {
    const res = await QobuzFeatured.getFeaturedAlbums('best-sellers', {
        limit,
        offset,
    });
    return createPaginatedResponse({
        items: res.albums.items,
        total: res.albums.total,
        offset,
        limit,
    });
}

export async function getGenres({ limit, offset }: Pagination) {
    const res = await QobuzFeatured.getGenres({ limit, offset });
    return createPaginatedResponse({
        items: res.genres.items,
        total: res.genres.total,
        offset,
        limit,
    });
}

export async function getGenreById({ id, limit, offset }: Pagination & { id: string }) {
    const [genre, albums] = await Promise.all([
        QobuzFeatured.getGenreById(Number(id)),
        QobuzFeatured.getAlbumsByGenre(Number(id), 'new-releases', { limit, offset }).catch(() => null),
    ]);

    return {
        genre,
        albums: albums?.albums ?? null,
    };
}

export async function getAlbumsByYear(): Promise<never> {
    throw new AppError('[Qobuz] Top albums by year is not supported by this provider', 501);
}

export async function getMoods(): Promise<never> {
    throw new AppError('[Qobuz] Moods are not supported by this provider', 501);
}

export async function getStations(): Promise<never> {
    throw new AppError('[Qobuz] Radio stations are not supported by this provider', 501);
}

export async function getStationSongs(): Promise<never> {
    throw new AppError('[Qobuz] Radio stations are not supported by this provider', 501);
}

export async function getTopSearches(): Promise<never> {
    throw new AppError('[Qobuz] Top searches are not supported by this provider', 501);
}

export async function getTopShows(): Promise<never> {
    throw new AppError('[Qobuz] Top shows are not supported by this provider', 501);
}
