const SAAVN_ROUTES = {
    BASE: 'https://www.jiosaavn.com/api.php',
    SEARCH: {
        ALL: 'autocomplete.get',
        SONGS: 'search.getResults',
        ALBUMS: 'search.getAlbumResults',
        ARTISTS: 'search.getArtistResults',
        PLAYLISTS: 'search.getPlaylistResults',
        TOP_ALBUMS_OF_YEAR: 'search.topAlbumsoftheYear',
        ARTIST_OTHER_TOP_SONGS: 'search.artistOtherTopSongs',
        ACTOR_OTHER_TOP_SONGS: 'search.actorOtherTopSongs',
    },
    SONG: {
        ID: 'song.getDetails',
        LINK: 'webapi.get',
        SUGGESTIONS: 'webradio.getSong',
        RECO: 'reco.getreco',
        LYRICS: 'lyrics.getLyrics',
        STATION: 'webradio.createEntityStation',
    },
    ALBUM: {
        DETAILS: 'content.getAlbumDetails',
        LINK: 'webapi.get',
        SUGGESTIONS: 'reco.getAlbumReco',
    },
    ARTIST: {
        DETAILS: 'artist.getArtistPageDetails',
        LINK: 'webapi.get',
        SONGS: 'artist.getArtistMoreSong',
        ALBUMS: 'artist.getArtistMoreAlbum',
    },
    PLAYLIST: {
        DETAILS: 'playlist.getDetails',
        LINK: 'webapi.get',
        SUGGESTIONS: 'reco.getPlaylistReco',
    },
    LABEL: {
        LINK: 'webapi.get',
    },
    BROWSE: {
        LAUNCH_DATA: 'webapi.getLaunchData',
        MODULES: 'content.getBrowseModules',
        TRENDING: 'content.getTrending',
        CHARTS: 'content.getCharts',
        ALBUMS: 'content.getAlbums',
        FEATURED_PLAYLISTS: 'content.getFeaturedPlaylists',
        STATIONS: 'webradio.getFeaturedStations',
        FEATURED_STATION: 'webradio.createFeaturedStation',
        ARTIST_STATION: 'webradio.createArtistStation',
        TOP_SEARCHES: 'content.getTopSearches',
        TOP_SHOWS: 'content.getTopShows',
        CHANNEL: 'channel.getDetails',
    },
} as const;

export default SAAVN_ROUTES;
