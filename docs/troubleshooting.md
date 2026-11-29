# Troubleshooting

## The top bar shows an em dash

The provider is enabled, but it has no quota for the selected mode. ChatGPT needs a signed-in Codex CLI. Cursor percentages need a valid Cursor session. The menu text is the specific reason.

Choose **Hide the provider** or **Show only the icon** under General if the em dash is not useful. That setting does not change the stored numbers.

## ChatGPT says Codex was not found

Install the Codex CLI, or set its absolute path on the Services page. An empty path searches `PATH` and `~/.local/bin/codex`.

If Codex is installed but not signed in, run `codex login`. The extension does not ask for a password.

## Codex times out or returns an error

`codex app-server` is experimental. Update the Codex CLI and refresh from the menu. One provider failing does not stop the other. Automatic refresh backs off after failures, up to 30 minutes. **Refresh** ignores that delay.

## Cursor shows a plan but no percentage

That is the official CLI result. `cursor-agent about` can include `subscriptionTier` and still omit quota. Enable Cursor in **Services** and sign in to the Cursor app or CLI. Quota choices appear after usage refreshes.

If loading fails:

- Sign in with the Cursor app or `cursor-agent login`.
- Install `sqlite3` if only the Cursor app database is present.
- A token that expires within 60 seconds is ignored. Sign in again. The extension does not refresh tokens.

## Icons are missing

Web download is on by default. If a download fails, no icon is shown. ChatGPT uses `https://chatgpt.com/favicon.svg` and Cursor uses `https://cursor.com/favicon.svg`. Transient errors are retried up to four times with backoff. Set another HTTPS image URL per provider on the Services page. **Clear** on the General page deletes the icon cache and reloads icons in the shell.

## Settings do not apply

They are read when the keys change. Disable and enable the extension if a build was installed while it was running. A full shell restart is required after changing files that were already imported.

## Logs

Failures are logged once per refresh with `console.warn`, with JWT-like strings removed. Journal entries are under the GNOME Shell process:

```sh
journalctl /usr/bin/gnome-shell -f
```
