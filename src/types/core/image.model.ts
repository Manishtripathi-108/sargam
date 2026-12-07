/**
 * Normalized artwork image URLs across progressive resolution tiers.
 * Used uniformly across songs, albums, artists, playlists, labels, and search items.
 */
export type ImageAsset = {
    /** Thumbnail artwork suitable for compact list rows (~50–160px). */
    low: string;
    /** Standard cover art for mobile cards and players (~150–320px). */
    medium: string;
    /** High-resolution cover art for detail pages (~500–640px). */
    high: string;
    /** Maximum preset size offered by the provider CDN (~1000–1280px), falling back to `high`. */
    ultra: string;
    /** Unresized source URL when exposed by the provider; otherwise matches `ultra`. */
    original: string;
};
