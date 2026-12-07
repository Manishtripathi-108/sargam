const APPLE_MUSIC_ROUTES = {
    BASE: 'https://amp-api.music.apple.com/v1',
    WEB_HOME: 'https://music.apple.com/',
    CATALOG_SEARCH: '/catalog/{storefront}/search',
    CATALOG_SONGS: '/catalog/{storefront}/songs',
    SYLLABLE_LYRICS: '/catalog/{storefront}/songs/{id}/syllable-lyrics',
    LYRICS: '/catalog/{storefront}/songs/{id}/lyrics',
} as const;

export default APPLE_MUSIC_ROUTES;
