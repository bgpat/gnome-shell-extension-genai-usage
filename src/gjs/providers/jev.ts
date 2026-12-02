import Gio from 'gi://Gio';

import { unavailableSnapshot, type UsageSnapshot } from '../../lib/model.js';
import { normalizeJevBilling } from '../../lib/providers/jev/normalize.js';
import { jevProvider } from '../../lib/providers/jev/provider.js';
import { httpGet } from '../http.js';
import { appendLog } from '../log.js';
import { clearKeyringSecret, lookupKeyringSecret, storeKeyringSecret, type KeyringEntry } from '../keyring.js';
import type { ProviderEnableContext } from '../../lib/providers/provider.js';

const CONSOLE = 'https://console.typesafe.ai';
const cookieEntry = {
    providerId: jevProvider.id,
    name: 'Cookie',
} satisfies KeyringEntry;
const unavailable = (reason: string) => unavailableSnapshot(jevProvider.id, jevProvider.displayName, 'unofficial', reason);

export async function changeJevEnabled(
    enable: boolean,
    { settings, cancellable, promptForSecret }: ProviderEnableContext,
): Promise<boolean> {
    if (!enable) {
        await deactivateJev(settings, cancellable);
        return !cancellable.is_cancelled();
    }

    if (cancellable.is_cancelled())
        return false;
    appendLog('debug', 'Services: checking the saved Jev session.', 'user');
    const snapshot = await refreshJev(cancellable);
    if (cancellable.is_cancelled())
        return false;
    if (snapshot.availability.state === 'available') {
        if (!settings.set_boolean('enabled', true))
            throw new Error('The setting could not be saved.');
        appendLog('debug', 'Services: reused the saved Jev session.', 'user');
        return true;
    }

    appendLog('info', 'Services: requesting a Jev cookie because the saved session is unavailable.', 'user');
    return promptForSecret({
        title: 'Enable Jev',
        instructions: 'Paste the full Cookie request header from the TypeSafe console Billing page.',
        placeholder: 'Cookie: session_id=****',
        help: {
            uri: 'https://github.com/bgpat/gnome-shell-extension-genai-usage/blob/main/docs/jev.md',
            label: 'Setup guide',
            onOpen: () => appendLog('info', 'Services: opened the Jev setup guide.', 'user'),
        },
        validate: (value, attempt, setStatus) => activateJev(value, settings, attempt, setStatus),
    });
}

export async function refreshJev(cancellable: Gio.Cancellable): Promise<UsageSnapshot> {
    let rawCookie: string | null;
    try {
        rawCookie = await lookupKeyringSecret(cookieEntry, cancellable);
    } catch {
        return unavailable('Could not access the GNOME keyring. Check that it is installed and unlocked');
    }
    if (rawCookie === null)
        return unavailable('Turn Jev off and back on in Services to enter a TypeSafe cookie');

    const cookie = parseJevCookie(rawCookie);
    if (!cookie)
        return unavailable('Save the full TypeSafe Cookie request header value in Services');

    return fetchJevBilling(cookie, cancellable);
}

async function fetchJevBilling(cookie: string, cancellable: Gio.Cancellable): Promise<UsageSnapshot> {
    try {
        const response = await httpGet({
            url: `${CONSOLE}/api/billing/overview`,
            noRedirect: true,
            headers: {
                Accept: 'application/json',
                Cookie: cookie,
                Origin: CONSOLE,
                Referer: `${CONSOLE}/billing`,
                'Sec-Fetch-Site': 'same-origin',
                'Sec-Fetch-Mode': 'cors',
                'Sec-Fetch-Dest': 'empty',
                'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
            },
            cancellable,
            timeoutSec: 25,
        });
        if (response.status === 401 || (response.status >= 300 && response.status < 400)
            || (response.status === 200 && response.contentType === 'text/html'))
            return unavailable('Sign in to the TypeSafe console again and turn Jev off and back on in Services');
        if (response.status !== 200)
            return unavailable(`TypeSafe billing request failed (HTTP ${response.status})`);

        return normalizeJevBilling(JSON.parse(response.body), Date.now())
            ?? unavailable('TypeSafe billing response did not contain an available credit balance');
    } catch {
        return unavailable('Could not read the TypeSafe billing response');
    }
}

async function activateJev(
    value: string,
    settings: Gio.Settings,
    cancellable: Gio.Cancellable,
    setStatus: (message: string) => void,
): Promise<string | undefined> {
    const cookie = parseJevCookie(value);
    if (!cookie) {
        appendLog('warn', 'Services: Jev Cookie header format was rejected.', 'user');
        return 'Paste the full Cookie request header value on one line.';
    }

    setStatus('Checking the TypeSafe session…');
    appendLog('info', 'Services: validating the Jev session.', 'user');
    const snapshot = await fetchJevBilling(cookie, cancellable);
    if (cancellable.is_cancelled())
        return undefined;
    if (snapshot.availability.state === 'unavailable') {
        appendLog('warn', `Services: Jev validation failed. ${snapshot.availability.reason}`, 'user');
        return snapshot.availability.reason;
    }

    setStatus('Saving the cookie in the GNOME keyring…');
    return saveJevActivation(cookie, settings, cancellable);
}

async function deactivateJev(settings: Gio.Settings, cancellable: Gio.Cancellable): Promise<void> {
    try {
        await clearKeyringSecret(cookieEntry, cancellable);
    } catch {
        throw new Error('Could not remove the Jev cookie. Check that the GNOME keyring is installed and unlocked.');
    }
    if (!settings.set_boolean('enabled', false))
        throw new Error('The setting could not be saved.');
}

async function saveJevActivation(cookie: string, settings: Gio.Settings, cancellable: Gio.Cancellable): Promise<string | undefined> {
    try {
        if (!await storeKeyringSecret(cookieEntry, jevProvider.displayName, cookie, cancellable))
            throw new Error('Could not save the cookie');
    } catch {
        if (cancellable.is_cancelled())
            await discardJevCookie();
        appendLog('warn', 'Services: could not save the Jev cookie in the keyring.', 'user');
        return 'Could not save the cookie in the GNOME keyring. Check that it is installed and unlocked.';
    }

    try {
        if (!cancellable.is_cancelled() && settings.set_boolean('enabled', true))
            return undefined;
    } catch {
        appendLog('warn', 'Services: could not write the Jev enabled setting.', 'user');
    }

    await discardJevCookie();
    return 'Could not enable Jev. Try again.';
}

async function discardJevCookie(): Promise<void> {
    try {
        await clearKeyringSecret(cookieEntry, new Gio.Cancellable());
    } catch {
        appendLog('warn', 'Services: could not remove the Jev cookie after an incomplete activation.', 'user');
    }
}

function parseJevCookie(value: string): string | undefined {
    const cookie = value.trim().replace(/^Cookie:[ \t]*/i, '');
    return cookie.includes('=') && /^[\x20-\x7e]+$/.test(cookie) ? cookie : undefined;
}
