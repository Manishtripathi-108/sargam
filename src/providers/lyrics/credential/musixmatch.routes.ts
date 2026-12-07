const MUSIXMATCH_ROUTES = {
    BASE: 'https://apic.musixmatch.com/ws/1.1',
    APP_ID: 'web-desktop-app-v1.0',
    TOKEN_GET: '/token.get',
    TRACK_SEARCH: '/track.search',
    TRACK_RICHSYNC: '/track.richsync.get',
    TRACK_SUBTITLE: '/track.subtitle.get',
    TRACK_LYRICS: '/track.lyrics.get',
} as const;

export default MUSIXMATCH_ROUTES;
