/**
 * Gaana Artist Response Types
 */
import type { GaanaAlbumItem } from './album.response';
import type { GaanaArtistBase, GaanaGenre, GaanaLoudness, GaanaRole } from './common.types';
import type { GaanaSongItem } from './song.response';

/**
 * Artist detail response from Gaana API
 */
export type GaanaArtistResponse = {
    artist: GaanaArtistItem[];
    count: string;
    status: number;
    response_time?: number;
};

/**
 * Legacy api.gaana.com artist list / similar artists response
 */
export type GaanaApiArtistListResponse = {
    artist?: GaanaArtistItem[];
    count?: number | string;
};

/**
 * Legacy api.gaana.com artist tracks response
 */
export type GaanaApiArtistTracksResponse = {
    tracks?: GaanaSongItem[];
    count?: number | string;
    status?: number;
};

/**
 * Legacy api.gaana.com artist albums response
 */
export type GaanaApiArtistAlbumsResponse = {
    album?: GaanaAlbumItem[];
    count?: number | string;
    status?: number;
};

/**
 * Complete artist details
 */
export type GaanaArtistItem = GaanaArtistBase & {
    isWebp?: number;
    popularity?: number;
    rating?: string;
    songs?: string;
    albums?: string;
    artwork?: string;
    artwork_175x175?: string;
    user_favorite?: number;
    user_rating?: number;
    meta_title?: string;
    meta_description?: string;
    meta_keywords?: string;
    meta_h1_tag?: string;
    desc?: string | null;
    description?: string | null;
    cached?: number;
    episodes?: string;
    podcasts?: string;
    atw?: string;
    favorite_count?: string;
    artwork_bio?: string;
    roles?: GaanaRole[];
    gener?: GaanaGenre[];
};

/**
 * Artist tracks/songs response
 */
export type GaanaArtistTrackResponse = {
    count: string;
    status: number;
    eof: number;
    entities: GaanaArtistEntity[];
    user_token_status: string;
};

/**
 * Entity in artist tracks/albums response
 */
export type GaanaArtistEntity = {
    language: string;
    seokey: string;
    name: string;
    artwork: string;
    atw: string;
    atwj: string;
    entity_id: string;
    entity_type: 'TR' | 'AL' | string;
    artwork_medium: string;
    favorite_count: number;
    premium_content: string;
    user_favorite: number;
    entity_info: GaanaArtistEntityInfo[];
    loudness: GaanaLoudness;
};

/**
 * Entity metadata
 */
export type GaanaArtistEntityInfo = {
    key: string;
    value?: GaanaArtistEntityInfoValue[] | GaanaArtistEntityStreamInfo | number | string;
};

/**
 * Entity info value element (artist, album, tag, etc.)
 */
export type GaanaArtistEntityInfoValue = {
    artist_id?: string;
    name?: string;
    seokey?: string;
    album_id?: string;
    album_seokey?: string;
    st?: number;
    et?: number;
    message?: string;
    short_code?: string;
    tag_id?: number;
    tag_name?: string;
};

/**
 * Stream info with quality levels
 */
export type GaanaArtistEntityStreamInfo = {
    medium?: GaanaStreamQualityInfo;
    high?: GaanaStreamQualityInfo;
    auto?: GaanaStreamQualityInfo;
    message?: string;
    expiryTime?: number;
};

/**
 * Individual stream quality info
 */
export type GaanaStreamQualityInfo = {
    message: string;
    bitRate: string;
    expiryTime: number;
};
