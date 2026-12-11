/**
 * Unified endpoint and mirror registry for all direct, credentialed, and fallback
 * lyrics providers. Secret keys, cookies, and tokens remain in `.env`.
 */
const LYRICS_ROUTES = {
    LRCRED: {
        BASE: 'https://lrc.red',
        TTML_PATH: '/s/{isrc}.ttml',
        SONG_JSON_PATH: '/s/{isrc}.song.json',
    },

    LRCLIB: {
        BASE: 'https://lrclib.net/api',
        GET: '/get',
        SEARCH: '/search',
    },

    KUGOU: {
        BASE: 'https://lyrics.kugou.com',
        MIRROR_BASE: 'https://krcs.kugou.com',
        // Plain HTTP is intentional: msearchcdn's HTTPS endpoint presents a mismatching shared CDN cert.
        SONG_SEARCH: 'http://msearchcdn.kugou.com/api/v3/search/song',
        SEARCH: '/search',
        DOWNLOAD: '/download',
    },

    QQMUSIC: {
        MUSICU: 'https://u.y.qq.com/cgi-bin/musicu.fcg',
        MUSICS: 'https://u.y.qq.com/cgi-bin/musics.fcg',
        SMARTBOX: 'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg',
        ORIGIN: 'https://y.qq.com',
        REFERER: 'https://y.qq.com/',
    },

    APPLE_MUSIC: {
        BASE: 'https://amp-api.music.apple.com/v1',
        WEB_ORIGIN: 'https://music.apple.com',
        WEB_HOME: 'https://music.apple.com/',
        WEB_BROWSE: 'https://music.apple.com/{storefront}/browse',
        ME_ACCOUNT: '/me/account',
        CATALOG_SEARCH: '/catalog/{storefront}/search',
        CATALOG_SONGS: '/catalog/{storefront}/songs',
        SYLLABLE_LYRICS: '/catalog/{storefront}/songs/{id}/syllable-lyrics',
        LYRICS: '/catalog/{storefront}/songs/{id}/lyrics',
    },

    SPOTIFY: {
        OPEN_HOME: 'https://open.spotify.com/',
        WEB_TOKEN: 'https://open.spotify.com/api/token',
        SERVER_TIME: 'https://open.spotify.com/api/server-time',
        API_SEARCH: 'https://api.spotify.com/v1/search',
        AUTH_TOKEN: 'https://accounts.spotify.com/api/token',
        COLOR_LYRICS: 'https://spclient.wg.spotify.com/color-lyrics/v2/track',
        // Public maintained TOTP cipher secret dictionary (supports secretDict & secretBytes JSON shapes)
        SECRETS_DICT: 'https://raw.githubusercontent.com/xyloflake/spot-secrets-go/main/secrets/secretDict.json',
    },

    DEEZER: {
        AUTH_RENEW: 'https://auth.deezer.com/login/renew',
        GRAPHQL: 'https://pipe.deezer.com/api',
        SEARCH: 'https://api.deezer.com/search/track',
        WEB_ORIGIN: 'https://www.deezer.com',
        WEB_REFERER: 'https://www.deezer.com/',
    },

    MUSIXMATCH: {
        BASE: 'https://www.musixmatch.com/ws/1.1',
        WEB_ORIGIN: 'https://www.musixmatch.com',
        SEARCH_PAGE: 'https://www.musixmatch.com/search',
        APP_ID: 'community-app-v1.0',
        TOKEN_GET: '/token.get',
        TRACK_SEARCH: '/track.search',
        TRACK_RICHSYNC: '/track.richsync.get',
        TRACK_SUBTITLE: '/track.subtitle.get',
        TRACK_LYRICS: '/track.lyrics.get',
    },

    BETTER_LYRICS: {
        GET_LYRICS: 'https://api.betterlyrics.org/getLyrics',
    },

    PAXSENIX: {
        BASE: 'https://lyrics.paxsenix.org',
        APPLE_LYRICS: '/apple-music/lyrics',
        ITUNES_SEARCH: 'https://itunes.apple.com/search',
    },

    KPOE: {
        GET_PATH: '/v2/lyrics/get',
        MIRRORS: ['https://lyricsplus.binimum.org'] as readonly string[],
    },

    LYRICS_PLUS: {
        GET_PATH: '/v2/lyrics/get',
        // Add distinct YouLyPlus/KPoe mirror origins here if hosting/using additional nodes
        // (e.g. https://lyricsplus.prjktla.my.id, https://lyricsplus.prjktla.workers.dev)
        MIRRORS: [] as readonly string[],
    },

    SIMPMUSIC: {
        // Public upstream is `https://api-lyrics.simpmusic.org/v1` (Cloudflare-challenged for headless clients);
        // configure a reachable mirror/proxy URL here when running behind one.
        BASE: '' as string,
    },
} as const;

export default LYRICS_ROUTES;
