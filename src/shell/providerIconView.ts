import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import { appendLog } from '../gjs/log.js';
import { refreshProviderGicon } from '../gjs/providerIcon.js';
import { runShellSafe, shellErrorText } from '../gjs/shellSafe.js';
import type { ExtensionSettings } from '../gjs/settings.js';

interface IconEntry {
    key: string;
    cancellable: Gio.Cancellable;
    icon: Promise<Gio.Icon | undefined>;
    expiresAt: number;
}

export class PanelProviderIcons {
    private readonly entries = new Map<string, IconEntry>();

    constructor(private readonly settings: ExtensionSettings) {}

    get(providerId: string): Promise<Gio.Icon | undefined> {
        const current = this.entries.get(providerId);
        const key = JSON.stringify([this.settings.main.get_uint('icon-cache-token'), this.settings.iconUrl(providerId)]);
        const now = GLib.get_monotonic_time();
        if (this.settings.useWebIcons && current?.key === key && current.expiresAt > now)
            return current.icon;

        current?.cancellable.cancel();
        this.entries.delete(providerId);
        if (!this.settings.useWebIcons)
            return Promise.resolve(undefined);

        const cancellable = new Gio.Cancellable();
        const entry: IconEntry = {
            key,
            cancellable,
            expiresAt: Infinity,
            icon: Promise.resolve().then(() => {
                if (!cancellable.is_cancelled())
                    return refreshProviderGicon(providerId, this.settings, cancellable);
                return undefined;
            }).catch(error => {
                if (!cancellable.is_cancelled())
                    appendLog('warn', `Icon refresh failed for ${providerId}: ${shellErrorText(error)}`, 'background');
                return undefined;
            }).then(icon => {
                // Keep cache checks out of ordinary quota updates, and retry missing icons sooner.
                entry.expiresAt = GLib.get_monotonic_time() + (icon ? 60 : 1) * 60 * 1_000_000;
                return cancellable.is_cancelled() ? undefined : icon;
            }),
        };
        this.entries.set(providerId, entry);
        return entry.icon;
    }

    destroy(): void {
        for (const entry of this.entries.values())
            entry.cancellable.cancel();
        this.entries.clear();
    }
}

/** Insert a provider icon only if the target still belongs to the current UI. */
export function attachProviderStIcon(
    box: St.BoxLayout,
    providerId: string,
    icons: PanelProviderIcons,
    isCurrent: () => boolean,
    size = 14,
): void {
    void icons.get(providerId).then(gicon => {
        runShellSafe(`Apply icon ${providerId}`, () => {
            if (!gicon || !isCurrent())
                return;
            const icon = new St.Icon({ icon_size: size, style_class: 'genai-usage-provider-icon' });
            icon.clip_to_allocation = false;
            (icon as unknown as { gicon: Gio.Icon }).gicon = gicon;
            box.insert_child_at_index(icon, 0);
        });
    }).catch(error => {
        appendLog('warn', `Icon update failed for ${providerId}: ${shellErrorText(error)}`, 'background');
    });
}
