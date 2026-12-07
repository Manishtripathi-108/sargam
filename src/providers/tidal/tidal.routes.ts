const TIDAL_ROUTES = {
    AUTH: 'https://auth.tidal.com/v1/oauth2/token',

    BASE: 'https://api.tidal.com/v1',

    TRACK: {
        DETAILS: '/tracks',
        PLAYBACK_INFO: '/tracks/{id}/playbackinfo',
        MIXES: '/tracks/{id}/mixes',
    },

    ALBUM: {
        DETAILS: '/albums',
        TRACKS: '/albums/{id}/tracks',
        ITEMS: '/albums/{id}/items',
    },

    ARTIST: {
        DETAILS: '/artists',
        TOP_TRACKS: '/artists/{id}/toptracks',
        ALBUMS: '/artists/{id}/albums',
        SIMILAR: '/artists/{id}/similar',
    },

    PLAYLIST: {
        DETAILS: '/playlists',
        TRACKS: '/playlists/{uuid}/tracks',
        ITEMS: '/playlists/{uuid}/items',
    },

    SEARCH: {
        BASE: '/search',
        TRACKS: '/search/tracks',
        ALBUMS: '/search/albums',
        ARTISTS: '/search/artists',
        PLAYLISTS: '/search/playlists',
    },

    IMAGES: {
        BASE: 'https://resources.tidal.com/images',
        SIZES: {
            SMALL: '160x160',
            MEDIUM: '320x320',
            LARGE: '640x640',
            XL: '1280x1280',
            ORIGIN: 'origin',
        },
    },
    ALBUM_EXTRA: {
        SIMILAR: '/albums/{id}/similar',
    },
    TRACK_EXTRA: {
        RADIO: '/tracks/{id}/radio',
        MIX: '/tracks/{id}/mix',
    },
    ARTIST_EXTRA: {
        RADIO: '/artists/{id}/radio',
    },
    BROWSE: {
        EXPLORE: '/pages/explore',
        GENRES: '/genres',
        MOODS: '/moods',
        FEATURED_RECOMMENDED_ALBUMS: '/featured/recommended/albums',
        FEATURED_NEW_ALBUMS: '/featured/new/albums',
        FEATURED_TOP_TRACKS: '/featured/top/tracks',
        FEATURED_RECOMMENDED_PLAYLISTS: '/featured/recommended/playlists',
    },
} as const;

export default TIDAL_ROUTES;
