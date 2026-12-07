export type TidalGenreOrMood = {
    name: string;
    path: string;
    hasPlaylists: boolean;
    hasArtists: boolean;
    hasAlbums: boolean;
    hasTracks: boolean;
    hasVideos?: boolean;
    image: string;
};

export type TidalMixRef = {
    id: string;
};

export type TidalPageResponse = {
    selfLink?: string;
    id: string;
    title: string;
    rows?: unknown[];
};
