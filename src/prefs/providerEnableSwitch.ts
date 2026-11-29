import Adw from 'gi://Adw';
import type Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import { appendLog } from '../gjs/log.js';
import { publicError } from '../lib/model.js';
import type { Provider } from '../lib/providers/provider.js';

export function createProviderEnableSwitch(
    { id, displayName }: Provider,
    settings: Gio.Settings,
    changeEnabled: (enable: boolean, parent: Gtk.Window) => Promise<boolean>,
    cancellable: Gio.Cancellable,
): { widget: Gtk.Switch; reload: () => void } {
    const widget = new Gtk.Switch({ halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER });
    let busy = false;

    const reload = () => {
        const enabled = settings.get_boolean('enabled');
        widget.active = enabled;
        widget.state = enabled;
        widget.sensitive = !busy && settings.is_writable('enabled');
    };

    const change = async (enable: boolean) => {
        const parent = widget.get_root();
        if (!(parent instanceof Gtk.Window))
            return;
        busy = true;
        reload();
        try {
            if (await changeEnabled(enable, parent) && !cancellable.is_cancelled())
                appendLog('info', `Services: ${id} ${enable ? 'enabled' : 'disabled'}.`, 'user');
        } catch (error) {
            if (cancellable.is_cancelled())
                return;
            const reason = publicError(error instanceof Error ? error.message : 'The provider setting could not be updated.');
            appendLog('warn', `Services: ${id} was not changed. ${reason}`, 'user');
            const dialog = Adw.MessageDialog.new(parent, displayName, reason);
            dialog.modal = true;
            dialog.add_response('close', 'Close');
            dialog.connect('response', () => dialog.destroy());
            dialog.present();
        } finally {
            busy = false;
            if (!cancellable.is_cancelled())
                reload();
        }
    };

    widget.connect('state-set', (_switch, requested: boolean) => {
        if (requested === settings.get_boolean('enabled'))
            return false;
        if (!busy && settings.is_writable('enabled'))
            void change(requested).catch(error => {
                appendLog('error', `Services: ${id} switch failed. ${publicError(String(error))}`, 'user');
            });
        else
            reload();
        return true;
    });
    reload();
    return { widget, reload };
}
