import Gio from 'gi://Gio';
import type GLib from 'gi://GLib';

import { snapshotsFromJson } from '../lib/snapshotJson.js';
import type { UsageSnapshot } from '../lib/model.js';
import { LOG_BUS_NAME } from './logDBusServer.js';
import { USAGE_OBJECT_PATH } from './usageDBusServer.js';

const USAGE_INTERFACE = 'io.github.bgpat.GenaiUsage.Usage';

type Snapshots = ReadonlyMap<string, UsageSnapshot>;
const listeners = new Set<(snapshots: Snapshots) => void>();
let proxy: Gio.DBusProxy | null = null;
let signalId = 0;
let ownerId = 0;
let cancellable = new Gio.Cancellable();
let connecting: Promise<Gio.DBusProxy | null> | undefined;
let loading: Promise<Snapshots | null> | undefined;
let latest: Snapshots | undefined;

function unpack(params: GLib.Variant): Snapshots {
    const value = params.get_child_value(0).get_string();
    return snapshotsFromJson((Array.isArray(value) ? value[0] : value) ?? '');
}

function ensureProxy(): Promise<Gio.DBusProxy | null> {
    if (proxy)
        return Promise.resolve(proxy);
    if (connecting)
        return connecting;
    const request = cancellable;
    connecting = new Promise(resolve => {
        Gio.DBusProxy.new_for_bus(
            Gio.BusType.SESSION, Gio.DBusProxyFlags.DO_NOT_LOAD_PROPERTIES, null,
            LOG_BUS_NAME, USAGE_OBJECT_PATH, USAGE_INTERFACE, request, (_source, result) => {
                try {
                    const bus = Gio.DBusProxy.new_for_bus_finish(result);
                    if (request.is_cancelled()) {
                        resolve(null);
                        return;
                    }
                    proxy = bus;
                    signalId = bus.connect('g-signal', (_bus, _sender, name, params) => {
                        if (name !== 'Changed')
                            return;
                        latest = unpack(params);
                        for (const listener of listeners)
                            listener(latest);
                    });
                    ownerId = bus.connect('notify::g-name-owner', () => {
                        latest = undefined;
                        loading = undefined;
                    });
                    resolve(bus);
                } catch {
                    resolve(null);
                } finally {
                    if (!request.is_cancelled())
                        connecting = undefined;
                }
            },
        );
    });
    return connecting;
}

/** Null means the Shell service is unavailable. An empty map is a valid snapshot. */
export async function snapshotsFromShell(): Promise<Snapshots | null> {
    const request = cancellable;
    const bus = await ensureProxy();
    const owner = bus?.get_name_owner();
    if (!bus || !owner || request.is_cancelled())
        return null;
    if (latest)
        return latest;
    if (loading)
        return loading;
    const load = new Promise<Snapshots | null>(resolve => {
        bus.call('GetSnapshots', null, Gio.DBusCallFlags.NONE, -1, request, (_bus, result) => {
            try {
                const snapshots = unpack(bus.call_finish(result));
                if (request.is_cancelled() || owner !== bus.get_name_owner()) {
                    resolve(null);
                    return;
                }
                latest ??= snapshots;
                resolve(latest);
            } catch {
                resolve(null);
            }
        });
    });
    loading = load;
    try {
        return await load;
    } finally {
        if (loading === load)
            loading = undefined;
    }
}

export function subscribeShellSnapshots(listener: (snapshots: Snapshots) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function disconnectUsageClient(): void {
    cancellable.cancel();
    cancellable = new Gio.Cancellable();
    if (proxy) {
        proxy.disconnect(signalId);
        proxy.disconnect(ownerId);
    }
    proxy = null;
    connecting = undefined;
    loading = undefined;
    latest = undefined;
    listeners.clear();
}
