// Standalone GJS entry point. Keep libsecret and its native dependencies out
// of the Shell process during keyring lookup.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import { finish, openKeyring, type KeyringEntry } from './keyring.js';

function searchItems({ schemaName, attributes }: KeyringEntry): [string[], string[]] {
    const reply = Gio.DBus.session.call_sync(
        'org.freedesktop.secrets',
        '/org/freedesktop/secrets',
        'org.freedesktop.Secret.Service',
        'SearchItems',
        new GLib.Variant('(a{ss})', [{ ...attributes, 'xdg:schema': schemaName }]),
        new GLib.VariantType('(aoao)'),
        Gio.DBusCallFlags.NO_AUTO_START,
        2000,
        null,
    );
    return reply.deepUnpack() as [string[], string[]];
}

async function lookup(entry: KeyringEntry): Promise<string | null> {
    const [unlocked, locked] = searchItems(entry);
    if (unlocked.length === 0) {
        if (locked.length > 0)
            throw new Error('Keyring item is locked');
        return null;
    }

    const { Secret, schema } = await openKeyring(entry);
    return new Promise((resolve, reject) => {
        Secret.password_lookup(schema, entry.attributes, new Gio.Cancellable(), (_source, result) => {
            finish(result, value => Secret.password_lookup_finish(value), resolve, reject);
        });
    });
}

try {
    const [schemaName, attributesJson] = ARGV;
    const entry: KeyringEntry = { schemaName, attributes: JSON.parse(attributesJson) };
    print(JSON.stringify(await lookup(entry)));
} catch {
    // Stdout is reserved for the result. Never log the cookie.
    System.exit(1);
}
