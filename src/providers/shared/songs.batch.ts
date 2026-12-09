import { AppError, assertData } from '../../utils/error.utils';
import { isAxiosError } from 'axios';

/**
 * Loads individual tracks from one provider concurrently. Missing IDs are omitted and successful results retain input order.
 * @param ids - Track IDs as an array or comma-separated string.
 * @param getById - Provider lookup for a single track ID.
 * @param notFoundMessage - Public message used when every requested track is missing.
 * @returns Tracks returned by the provider for the requested IDs.
 * @throws {AppError} With status 404 when no tracks are found. Other lookup failures propagate to the caller.
 *
 * @example
 * const songs = await fetchSongsByIds(ids, getById, 'Songs not found');
 */
export async function fetchSongsByIds<T>(
    ids: string | string[],
    getById: (id: string) => Promise<T>,
    notFoundMessage: string
): Promise<T[]> {
    const idList = (Array.isArray(ids) ? ids : ids.split(',')).map((id) => id.trim()).filter(Boolean);
    const tracks = await Promise.all(
        idList.map(async (id) => {
            try {
                return await getById(id);
            } catch (error) {
                if (error instanceof AppError && error.statusCode === 404) return null;
                if (isAxiosError(error) && error.response?.status === 404) return null;
                throw error;
            }
        })
    );

    return assertData(
        tracks.filter((track) => track !== null),
        notFoundMessage
    );
}
