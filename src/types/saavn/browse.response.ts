import type { SaavnAlbumResponse } from './albums.response';
import type { SaavnEntityBase } from './common.types';
import type { SaavnSongResponse } from './song.response';

export type SaavnChartItem = {
    id: string;
    title: string;
    type: string;
    image: string;
    count?: number;
    perma_url?: string;
    explicit_content?: string;
    more_info?: {
        firstname?: string;
        song_count?: string;
        follower_count?: string;
    };
};

export type SaavnFeaturedPlaylistItem = {
    id: string;
    title: string;
    subtitle?: string;
    type: string;
    image: string;
    perma_url?: string;
    explicit_content?: string;
    mini_obj?: boolean;
    more_info?: {
        uid?: string;
        firstname?: string;
        lastname?: string;
        song_count?: string;
        follower_count?: string;
        fan_count?: string;
        last_updated?: string;
        listname?: string;
        listid?: string;
        isWeekly?: string;
    };
};

export type SaavnFeaturedStation = {
    id: string;
    title: string;
    subtitle?: string;
    type: string;
    image: string;
    perma_url?: string;
    explicit_content?: string;
    more_info?: {
        description?: string;
        featured_station_type?: string;
        query?: string;
        color?: string;
        language?: string;
        station_display_text?: string;
    };
};

export type SaavnTopSearchItem = {
    id: string;
    title: string;
    subtitle?: string;
    type: string;
    image: string;
    perma_url?: string;
    explicit_content?: string;
    more_info?: {
        album?: string;
        artistMap?: unknown;
    };
};

export type SaavnChannelItem = {
    id: string;
    title: string;
    subtitle?: string;
    type: string;
    image: string;
    perma_url?: string;
    explicit_content?: string;
    more_info?: {
        badge?: string;
        sub_type?: string;
        available?: string;
        is_featured?: string;
        tags?: Record<string, string[]>;
    };
};

export type SaavnChannelDetailsResponse = SaavnEntityBase & {
    language?: string;
    top_playlists?: SaavnFeaturedPlaylistItem[];
    top_songs?: SaavnSongResponse[];
    list?: SaavnSongResponse[];
    quick_stations?: SaavnFeaturedStation[];
};

export type SaavnPaginatedDataResponse<T> = {
    data: T[];
    count: number;
    last_page: boolean;
};

export type SaavnLaunchDataResponse = {
    new_trending?: Array<SaavnSongResponse | SaavnAlbumResponse | SaavnFeaturedPlaylistItem>;
    top_playlists?: SaavnFeaturedPlaylistItem[];
    new_albums?: SaavnAlbumResponse[];
    browse_discover?: SaavnChannelItem[];
    charts?: SaavnChartItem[];
    radio?: SaavnFeaturedStation[];
    artist_recos?: SaavnFeaturedStation[];
    modules?: Record<string, unknown>;
};

export type SaavnBrowseModulesResponse = {
    new_trending?: Array<SaavnSongResponse | SaavnAlbumResponse | SaavnFeaturedPlaylistItem>;
    top_playlists?: SaavnFeaturedPlaylistItem[];
    new_albums?: SaavnAlbumResponse[];
    browse_discover?: SaavnChannelItem[];
    charts?: SaavnChartItem[];
    radio?: unknown;
    top_shows?: unknown;
};

export type SaavnLabelResponse = {
    labelId: string;
    name: string;
    image: string;
    urls?: {
        albums?: string;
        songs?: string;
    };
    availableLanguages?: string[];
    topSongs?: {
        songs: SaavnSongResponse[];
        total?: number;
        last_page?: boolean;
    };
    topAlbums?: {
        albums: SaavnAlbumResponse[];
        total?: number;
        last_page?: boolean;
    };
};
