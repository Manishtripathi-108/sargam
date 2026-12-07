import type { GaanaAlbumItem } from './album.response';

export type GaanaEntityInfoItem = {
    key?: string;
    value?: unknown;
};

export type GaanaBrowseEntity = {
    entity_id: string;
    entity_type: string;
    seokey: string;
    name: string;
    language?: string;
    artwork?: string;
    atw?: string;
    atwj?: string;
    artwork_medium?: string;
    favorite_count?: number | string;
    premium_content?: string;
    songs?: string;
    entity_info?: GaanaEntityInfoItem[];
    [key: string]: unknown;
};

export type GaanaEntityListResponse = {
    count?: number | string;
    status?: number | boolean;
    eof?: number;
    entities?: GaanaBrowseEntity[];
    entityDescription?: string;
};

export type GaanaAlbumListResponse = {
    album?: GaanaAlbumItem[];
    count?: number | string;
    status?: number;
};

export type GaanaGenreItem = {
    genre_id: string;
    seokey: string;
    name: string;
    albumcount?: string;
    description?: string | null;
    artwork?: string;
    [key: string]: unknown;
};

export type GaanaGenreListResponse = {
    genre?: GaanaGenreItem[];
    count?: number;
};
