// Đối chiếu response thật với api.spec.yaml.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parse } from 'yaml';

type Node = Record<string, any>;
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

const spec = parse(readFileSync(new URL('../api.spec.yaml', import.meta.url), 'utf8')) as { paths: Record<string, Node> };
const ajv = new Ajv2020({ strict: false, validateFormats: false });
ajv.addSchema(spec, 'spec');

export const specRoutes = (): string[] =>
  Object.entries(spec.paths)
    .flatMap(([path, item]) => METHODS.filter((method) => item[method]).map((method) => `${method.toUpperCase()} ${path}`))
    .sort();

const pointer = (...keys: string[]) => '#/' + keys.map((key) => key.replaceAll('~', '~0').replaceAll('/', '~1')).join('/');
const resolve = (ref: string): Node =>
  ref.slice(2).split('/').reduce((node: Node, key) => node[key.replaceAll('~1', '/').replaceAll('~0', '~')], spec);

export async function assertMatchesSpec(method: string, path: string, response: Response): Promise<void> {
  const name = `${method} ${path} -> ${response.status}`;
  const template = Object.keys(spec.paths).find((key) => new RegExp(`^${key.replace(/\{\w+\}/g, '[^/]+')}$`).test(path));
  assert.ok(template, `${name}: không có trong spec`);
  const documented = spec.paths[template]![method.toLowerCase()]?.responses[response.status] as Node | undefined;
  assert.ok(documented, `${name}: mã này không có trong spec`);
  const at = documented.$ref ?? pointer('paths', template, method.toLowerCase(), 'responses', String(response.status));

  const text = await response.text();
  if (!resolve(at).content) {
    assert.equal(text, '', `${name}: spec ghi là không có body`);
    return;
  }
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/, name);
  const validate = ajv.getSchema(`spec${at}/content/application~1json/schema`);
  assert.ok(validate, `${name}: spec thiếu schema`);
  assert.ok(validate(JSON.parse(text)), `${name}: ${ajv.errorsText(validate.errors)}`);
}
