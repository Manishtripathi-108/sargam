const LRCLIB_ROUTES = {
    base: 'https://lrclib.net/api/',
    lookup: 'get',
    byId: (id: string) => 'get/' + id,
    search: 'v2/search',
} as const;

export default LRCLIB_ROUTES;
