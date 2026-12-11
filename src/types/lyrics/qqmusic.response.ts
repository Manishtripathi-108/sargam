/**
 * QQ Music Lyrics & Search API Response Types
 */

/** Singer metadata returned on QQ Music track entries. */
export interface QQMusicSinger {
    id?: number;
    name: string;
}

/** Album metadata returned on QQ Music track entries. */
export interface QQMusicAlbum {
    id?: number;
    title?: string;
    name?: string;
}

/** Unified QQ Music song search item across mobile CGI and smartbox search APIs. */
export interface QQMusicSongItem {
    id: number;
    mid: string;
    title?: string;
    name?: string;
    /** Track duration in seconds. */
    interval: number;
    singer?: QQMusicSinger[];
    album?: QQMusicAlbum;
}

/** Generic `musicu.fcg` RPC response wrapper for `req_0`. */
export interface QQMusicRpcEnvelope<T> {
    req_0?: {
        code?: number;
        data?: T;
    };
}

/** Payload from `music.search.SearchCgiService.DoSearchForQQMusicMobile`. */
export interface QQMusicMobileSearchData {
    body?: {
        item_song?: QQMusicSongItem[];
        song?: {
            list?: QQMusicSongItem[];
        };
    };
}

/** Payload from `c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg`. */
export interface QQMusicSmartboxResponse {
    code?: number;
    data?: {
        song?: {
            itemlist?: Array<{
                mid?: string;
                name?: string;
                singer?: string;
            }>;
        };
    };
}

/** Payload from `music.musichallSong.PlayLyricInfo.GetPlayLyricInfo`. */
export interface QQMusicPlayLyricInfoData {
    qrc?: unknown;
    lyric?: unknown;
    trans?: unknown;
    roma?: unknown;
}
