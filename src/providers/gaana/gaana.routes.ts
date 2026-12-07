const GAANA_ROUTES = {
    BASE: 'https://gaana.com/apiv2',
    BASE_V2: 'https://apiv2.gaana.com',
    BASE_REC: 'https://rec.gaana.com',
    BASE_API: 'https://api.gaana.com',
    BASE_STREAM: 'https://gaana.com/api',

    /** Endpoints served under `https://gaana.com/apiv2` via `?type=...` query parameter */
    WEB: {
        SEARCH: 'search',
        SEARCH_TRENDING: 'searchTrending',
        SONG_DETAILS: 'songDetail',
        SONG_LYRICS: 'songLyrics',
        SONG_SIMILAR: 'songSimilar',
        ALBUM_DETAILS: 'albumDetail',
        ARTIST_DETAILS: 'artistDetail',
        ARTIST_TRACKS: 'artistTrackList',
        ARTIST_ALBUMS: 'artistAlbumList',
        ARTIST_PLAYLISTS: 'artistPlaylist',
        PLAYLIST_DETAILS: 'playlistDetail',
        TRENDING_SONGS: 'miscTrendingSongs',
        NEW_RELEASES: 'miscNewRelease',
        ALBUM_LIST: 'albumList',
        GENRE_LIST: 'genreList',
    },

    /** Endpoints served under `https://apiv2.gaana.com` */
    V2: {
        SONG_LYRICS_URL: '/lyrics/url',
        ARTIST_TRACKS: '/home/artist/tracks/{id}',
        ARTIST_ALBUMS: '/home/artist/album/{id}',
        ARTIST_PLAYLISTS: '/home/artist/playlist/{id}',
        ARTIST_SIMILAR: '/player/similar-artists/{id}',
        PLAYLIST_CHARTS: '/home/playlist/top-charts',
        BROWSE_TRENDING: '/home/trending/songs',
        BROWSE_NEW_RELEASES: '/home/album/new-releases',
        BROWSE_RADIO: '/home/radio',
    },

    /** Endpoints served under `https://rec.gaana.com` (requires `deviceId` header) */
    REC: {
        SIMILAR_ALBUMS: '/recommendation/similarAlbums/{id}',
        SIMILAR_ARTISTS: '/recommendation/similarArtist/{id}',
        RECOMMENDED_SONGS: '/recommendation/recommendedSongs/{id}',
    },

    /** Endpoints served under `https://api.gaana.com/?request_type=web` */
    API: {
        ARTIST_LIST: { type: 'artist', subtype: 'artist_list' },
        ARTIST_SIMILAR: { type: 'artist', subtype: 'similar_artist' },
        ARTIST_TRACKS: { type: 'artist', subtype: 'artist_track_listing' },
        ARTIST_ALBUMS: { type: 'artist', subtype: 'artist_album' },
        FEATURED_PLAYLISTS: { type: 'playlist', subtype: 'playlist_home_featured' },
        FEATURED_ALBUMS: { type: 'album', subtype: 'featured_album' },
    },

    /** Endpoints served under `https://gaana.com/api` */
    STREAM: {
        URL: '/stream-url',
    },
} as const;

export default GAANA_ROUTES;
