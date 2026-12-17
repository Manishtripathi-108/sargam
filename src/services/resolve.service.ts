import { resolveProvider } from '../providers';
import { executeProvider } from '../utils/error.utils';
import { detectLinkTarget, type MusicEntity } from '../utils/url.utils';
import type { Provider } from '../validators/provider.validators';

export const resolveLink = async ({
    link,
    provider,
    type,
}: {
    link: string;
    provider?: Provider;
    type?: MusicEntity;
}) => {
    let targetProvider = provider;
    let targetEntity = type;

    if (!targetProvider || !targetEntity) {
        const detected = detectLinkTarget(link);
        targetProvider = targetProvider ?? detected.provider;
        targetEntity = targetEntity ?? detected.entity;
    }

    const client = resolveProvider({ provider: targetProvider });

    switch (targetEntity) {
        case 'song':
            return executeProvider(() => client.songs.getByLink(link), 'Failed to resolve song link');
        case 'album':
            return executeProvider(() => client.albums.getByLink(link), 'Failed to resolve album link');
        case 'artist':
            return executeProvider(() => client.artists.getByLink(link), 'Failed to resolve artist link');
        case 'playlist':
            return executeProvider(() => client.playlists.getByLink(link), 'Failed to resolve playlist link');
        case 'label':
            return executeProvider(() => client.labels.getByLink(link), 'Failed to resolve label link');
    }
};
