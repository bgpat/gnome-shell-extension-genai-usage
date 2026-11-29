import { googleFaviconUrl } from '../../googleFaviconUrl.js';
import type { Provider } from '../provider.js';

const loadRuntime = () => import('../../../gjs/providers/jev.js');

export const jevProvider = {
    id: 'jev',
    displayName: 'Jev',
} as const;

export function createJevProvider(): Provider {
    return {
        ...jevProvider,
        defaultIconUrl: googleFaviconUrl('https://console.typesafe.ai'),
        showsCreditBalance: true,
        refresh: async (_settings, cancellable) => {
            const { refreshJev } = await loadRuntime();
            return refreshJev(cancellable);
        },
        preferences: {
            columnHeaderNote: 'Uses a TypeSafe console session to read available credits.',
            emptyQuotaLabel: 'Available credits',
            changeEnabled: async (enable, context) => {
                const { changeJevEnabled } = await loadRuntime();
                return changeJevEnabled(enable, context);
            },
        },
    };
}
