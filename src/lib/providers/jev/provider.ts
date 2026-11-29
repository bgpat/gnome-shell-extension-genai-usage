import { googleFaviconUrl } from '../../googleFaviconUrl.js';
import type { Provider } from '../provider.js';

const loadRuntime = () => import('../../../gjs/providers/jev.js');

export const JEV_PROVIDER_ID = 'jev';

export function createJevProvider(): Provider {
    return {
        id: JEV_PROVIDER_ID,
        displayName: 'Jev',
        defaultIconUrl: googleFaviconUrl('https://console.typesafe.ai'),
        showsCreditBalance: true,
        requiresUnofficial: true,
        refresh: async (settings, cancellable) => {
            const { refreshJev } = await loadRuntime();
            return refreshJev(settings.allowUnofficial(JEV_PROVIDER_ID), cancellable);
        },
        preferences: {
            columnHeaderNote: 'Uses a TypeSafe console session to read available credits.',
            emptyQuotaLabel: 'Available credits',
            changeUnofficialSource: async (enable, context) => {
                const { changeJevUsageSource } = await loadRuntime();
                return changeJevUsageSource(enable, context);
            },
        },
    };
}
