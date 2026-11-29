import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { KNOWN_PROVIDER_IDS } from '../src/lib/providers/registry.js';

const schemaDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'schemas');

describe('GSettings schema', () => {
    test('compiles strictly and names provider schemas per id', () => {
        const mainXml = readFileSync(
            join(schemaDir, 'org.gnome.shell.extensions.genai-usage.gschema.xml'),
            'utf8',
        );
        expect(mainXml).toContain('id="org.gnome.shell.extensions.genai-usage"');
        expect(mainXml).toContain('path="/org/gnome/shell/extensions/genai-usage/"');
        expect(mainXml).not.toContain('genai-usage.provider');

        const providerSchema = 'org.gnome.shell.extensions.genai-usage.provider';
        const providerXml = readFileSync(join(schemaDir, `${providerSchema}.gschema.xml`), 'utf8');
        expect(providerXml).toContain(`<schema id="${providerSchema}">`);
        for (const id of KNOWN_PROVIDER_IDS) {
            const path = `/org/gnome/shell/extensions/genai-usage/providers/${id}/`;
            expect(providerXml).toContain(
                `<schema id="${providerSchema}.${id}" path="${path}" extends="${providerSchema}">`,
            );
        }

        const dir = mkdtempSync(join(tmpdir(), 'genai-schema-'));
        try {
            const compiled = spawnSync(
                'glib-compile-schemas',
                ['--strict', '--targetdir', dir, schemaDir],
                { encoding: 'utf8' },
            );
            expect(compiled.status, compiled.stderr).toBe(0);
            const xmlNames = readdirSync(schemaDir).filter(name => name.endsWith('.gschema.xml'));
            expect(xmlNames.length).toBe(2);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
