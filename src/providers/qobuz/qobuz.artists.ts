import type {
    QobuzArtist,
    QobuzArtistPage,
    QobuzPaginatedList,
    QobuzReleaseItem,
    QobuzSimilarArtist,
    QobuzTopTrack,
} from '../../types/qobuz';
import { AppError, assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { qobuzClient } from './qobuz.client';
import QOBUZ_ROUTES from './qobuz.routes';

export async function getById(id: string) {
    const res = await qobuzClient.get<QobuzArtist>(QOBUZ_ROUTES.ARTIST.GET, {
        params: { artist_id: id },
    });

    return assertData(res.data, '[Qobuz] Artist not found');
}

export async function getByLink(link: string) {
    const id = extractId(link, 'qobuz', 'artist');
    return getById(id);
}

export async function getPage(id: string) {
    const res = await qobuzClient.get<QobuzArtistPage>(QOBUZ_ROUTES.ARTIST.PAGE, {
        params: { artist_id: id },
    });

    return assertData(res.data, '[Qobuz] Artist page not found');
}

export async function getTopTracks({
    id,
    limit,
    offset,
}: PaginationInput): Promise<ReturnType<typeof createPaginatedResponse<QobuzTopTrack>>> {
    const artistPage = await getPage(id);
    const topTracks = assertData(artistPage.top_tracks, '[Qobuz] Top tracks not found');
    const total = topTracks.length;
    const paginatedTracks = topTracks.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginatedTracks,
        total,
        offset,
        limit,
    });
}

export const getSongs = getTopTracks;

export async function getAlbums({
    id,
    limit,
    offset,
    releaseType,
}: PaginationInput & {
    releaseType?: string;
}): Promise<ReturnType<typeof createPaginatedResponse<QobuzReleaseItem>>> {
    const artistPage = await getPage(id);
    let allReleases: QobuzReleaseItem[] = [];

    for (const release of artistPage.releases ?? []) {
        if (!releaseType || release.type === releaseType) {
            allReleases = allReleases.concat(release.items);
        }
    }

    const validReleases = assertData(allReleases, '[Qobuz] Artist albums not found');
    const total = validReleases.length;
    const paginatedReleases = validReleases.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginatedReleases,
        total,
        offset,
        limit,
    });
}

export async function getSimilar({
    id,
    limit,
    offset,
}: PaginationInput): Promise<ReturnType<typeof createPaginatedResponse<QobuzSimilarArtist | QobuzArtist>>> {
    try {
        const artistPage = await getPage(id);
        const pageItems = artistPage.similar_artists?.items ?? [];
        if (pageItems.length > 0) {
            const paginated = pageItems.slice(offset, offset + limit);
            return createPaginatedResponse({
                items: paginated,
                total: pageItems.length,
                offset,
                limit,
                hasNext: artistPage.similar_artists?.has_more || offset + paginated.length < pageItems.length,
            });
        }
    } catch {
        // Fall through to dedicated similar-artists endpoint
    }

    const res = await qobuzClient.get<{ artists: QobuzPaginatedList<QobuzArtist> }>(QOBUZ_ROUTES.ARTIST_EXTRA.SIMILAR, {
        params: {
            artist_id: id,
            limit,
            offset,
        },
    });

    const data = assertData(
        res.data,
        '[Qobuz] Similar artists not found',
        (d) => !Array.isArray(d.artists?.items) || d.artists.items.length === 0
    );
    const items = data.artists.items;
    return createPaginatedResponse({
        items,
        total: data.artists.total ?? items.length,
        offset,
        limit,
    });
}

export async function getPlaylists({ id, limit, offset }: PaginationInput) {
    const artistPage = await getPage(id);
    const items = assertData(artistPage.playlists?.items, '[Qobuz] Artist playlists not found');
    const paginated = items.slice(offset, offset + limit);

    return createPaginatedResponse({
        items: paginated,
        total: items.length,
        offset,
        limit,
        hasNext: Boolean(artistPage.playlists?.has_more) || offset + paginated.length < items.length,
    });
}

export async function getRadio(_params: PaginationInput): Promise<never> {
    throw new AppError('[Qobuz] Artist radio is not supported by this provider', 501);
}
