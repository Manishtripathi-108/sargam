import { AppError } from '../../utils/error.utils';
import type { PaginationInput } from '../provider.types';

/* ------------------------- Not Supported functions ------------------------ */

export async function getById(_id: string): Promise<never> {
    throw new AppError('[Gaana] Labels are not supported by this provider', 501);
}

export async function getByLink(_link: string): Promise<never> {
    throw new AppError('[Gaana] Labels are not supported by this provider', 501);
}

export async function getAlbums(_params: PaginationInput): Promise<never> {
    throw new AppError('[Gaana] Labels are not supported by this provider', 501);
}
