import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import { runProcess } from './subprocess.js';

export interface KeyringEntry {
    schemaName: string;
    // Secret Service lookup attributes are public metadata.
    attributes: Record<string, string>;
}

export async function lookupKeyringSecret(entry: KeyringEntry, cancellable: Gio.Cancellable): Promise<string | null> {
    const helper = Gio.File.new_for_uri(import.meta.url).get_parent()?.get_child('keyringLookup.js').get_path();
    if (!helper)
        throw new Error('Keyring helper path is unavailable');
    const result = await runProcess({
        argv: ['gjs', '-m', helper, entry.schemaName, JSON.stringify(entry.attributes)],
        timeoutSec: 5,
        cancellable,
    });
    if (result.exitCode !== 0 || result.timedOut)
        throw new Error('Keyring helper failed');
    const secret: unknown = JSON.parse(result.stdout);
    if (secret !== null && typeof secret !== 'string')
        throw new Error('Invalid keyring helper response');
    return secret;
}

export async function openKeyring(entry: KeyringEntry) {
    const { default: Secret } = await import('gi://Secret?version=1');
    const fields = Object.fromEntries(
        Object.keys(entry.attributes).map(name => [name, Secret.SchemaAttributeType.STRING]),
    );
    const schema = new Secret.Schema(entry.schemaName, Secret.SchemaFlags.NONE, fields);
    return { Secret, schema };
}

export async function storeKeyringSecret(
    entry: KeyringEntry,
    label: string,
    secret: string,
    cancellable: Gio.Cancellable,
): Promise<boolean> {
    const { Secret, schema } = await openKeyring(entry);
    const collection = GLib.getenv('GENAI_USAGE_DEV_SESSION_KEYRING') === '1'
        ? Secret.COLLECTION_SESSION
        : Secret.COLLECTION_DEFAULT;
    return new Promise((resolve, reject) => {
        Secret.password_store(
            schema, entry.attributes, collection, label, secret, cancellable,
            (_source, result) => finish(result, value => Secret.password_store_finish(value), resolve, reject),
        );
    });
}

export async function clearKeyringSecret(entry: KeyringEntry, cancellable: Gio.Cancellable): Promise<void> {
    const { Secret, schema } = await openKeyring(entry);
    await new Promise<boolean>((resolve, reject) => {
        Secret.password_clear(schema, entry.attributes, cancellable, (_source, result) => {
            finish(result, value => Secret.password_clear_finish(value), resolve, reject);
        });
    });
}

export function finish<T>(result: Gio.AsyncResult, read: (result: Gio.AsyncResult) => T, resolve: (value: T) => void, reject: (error: unknown) => void): void {
    try {
        resolve(read(result));
    } catch (error) {
        reject(error);
    }
}
