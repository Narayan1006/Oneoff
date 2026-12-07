// @ts-expect-error node:fs is available in Vitest's Node runner without @types/node in browser tsconfig
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import typesTs from './types.ts?raw';

const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd();
const openapi = readFileSync(`${cwd}/../docs/openapi.yaml`, 'utf8') as string;

function extractYamlSchemaProps(yamlText: string, schemaName: string): string[] {
  const schemaRegex = new RegExp(`^    ${schemaName}:\\r?\\n([\\s\\S]*?)(?=^    \\w+:|(?![\\s\\S]))`, 'm');
  const match = schemaRegex.exec(yamlText);
  if (!match) {
    throw new Error(`Schema ${schemaName} not found in docs/openapi.yaml`);
  }
  const propsBlockMatch = / {6}properties:\r?\n([\s\S]*)$/.exec(match[1]);
  if (!propsBlockMatch) return [];
  const props: string[] = [];
  for (const line of propsBlockMatch[1].split(/\r?\n/)) {
    const propMatch = /^ {8}([a-zA-Z0-9_]+):/.exec(line);
    if (propMatch) props.push(propMatch[1]);
  }
  return props;
}

function extractTsInterfaceFields(tsText: string, interfaceName: string): string[] {
  const ifaceRegex = new RegExp(`export interface ${interfaceName}\\s*\\{([\\s\\S]*?)\\n\\}`, 'm');
  const match = ifaceRegex.exec(tsText);
  if (!match) {
    throw new Error(`Interface ${interfaceName} not found in frontend/src/api/types.ts`);
  }
  const fields: string[] = [];
  for (const line of match[1].split(/\r?\n/)) {
    const fieldMatch = /^\s{2}([a-zA-Z0-9_]+)\??:/.exec(line);
    if (fieldMatch) fields.push(fieldMatch[1]);
  }
  return fields;
}

describe('OpenAPI <-> TypeScript types parity', () => {
  it.each([
    { schema: 'ComponentSummary', iface: 'ComponentSummary' },
    { schema: 'ClaimResponse', iface: 'ClaimResponse' },
    { schema: 'QuotaResponse', iface: 'QuotaResponse' },
    { schema: 'OwnedComponentSummary', iface: 'OwnedComponentSummary' },
    { schema: 'MeResponse', iface: 'MeResponse' },
  ])('$iface matches OpenAPI schema $schema', ({ schema, iface }) => {
    const specProps = extractYamlSchemaProps(openapi, schema);
    const tsFields = extractTsInterfaceFields(typesTs, iface);
    expect(specProps.length).toBeGreaterThan(0);
    for (const prop of specProps) {
      expect(tsFields, `Missing ${iface}.${prop} from ${schema}`).toContain(prop);
    }
  });

  it('QuotaResponse.activeHold uses id (matching ClaimResponse), not claimId', () => {
    const quotaMatch = /export interface QuotaResponse\s*\{([\s\S]*?)\n\}/.exec(typesTs);
    expect(quotaMatch).not.toBeNull();
    const block = quotaMatch![1];
    expect(block).toContain('id: string');
    expect(block).not.toContain('claimId: string');
  });
});
