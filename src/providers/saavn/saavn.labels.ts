import type { Album } from '../../types/core/album.model';
import type { Label } from '../../types/core/browse.model';
import type { Paginated } from '../../types/core/pagination.model';
import type { SaavnLabelResponse } from '../../types/saavn';
import { assertData } from '../../utils/error.utils';
import { createPaginatedResponse } from '../../utils/pagination.utils';
import { extractId } from '../../utils/url.utils';
import type { PaginationInput } from '../provider.types';
import { saavnClient } from './saavn.client';
import { mapAlbumBase, mapLabel } from './saavn.mapper';
import SAAVN_ROUTES from './saavn.routes';

async function fetchRawLabel(token: string, page = 1, n = 20): Promise<SaavnLabelResponse> {
    const res = await saavnClient.get<SaavnLabelResponse>('/', {
        params: {
            token,
            type: 'label',
            p: page,
            n,
            __call: SAAVN_ROUTES.LABEL.LINK,
        },
    });

    return assertData(res.data, '[Saavn] Label not found', (d) => !d.labelId?.trim() || !d.name?.trim());
}

export async function getById(id: string): Promise<Label> {
    const raw = await fetchRawLabel(id);
    return mapLabel(raw);
}

export async function getByLink(link: string): Promise<Label> {
    const token = extractId(link, 'saavn', 'label');
    return getById(token);
}

export async function getAlbums({
    id,
    limit,
    offset,
    page,
}: PaginationInput): Promise<Paginated<Omit<Album, 'songs'>>> {
    const raw = await fetchRawLabel(id, page, limit);
    const albums = assertData(raw.topAlbums?.albums, '[Saavn] Label albums not found').map(mapAlbumBase);

    return createPaginatedResponse({
        items: albums,
        total: raw.topAlbums?.total ?? albums.length,
        offset,
        limit,
        hasNext: raw.topAlbums?.last_page !== undefined ? !raw.topAlbums.last_page : false,
    });
}
