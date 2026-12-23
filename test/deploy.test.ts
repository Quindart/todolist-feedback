import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'node:test';

const script = fileURLToPath(new URL('../deploy/deploy.sh', import.meta.url));

// docker và curl giả: "remote" là image trên registry, "live" là image đang chạy, "broken" là image hỏng.
const DOCKER = `#!/bin/bash
cd "$FAKE"
case "$1 $2" in
  "image inspect") [[ $4 == *.Id* ]] && cat remote || echo abcdef1 ;;
  "compose -f") ! grep -qx "$(cat live)" unstartable; exit ;;
  "tag "*) [[ $3 == todolist:live ]] && echo "$2" > live && echo "run $2" >> log ;;
esac
exit 0
`;
const CURL = `#!/bin/bash
cd "$FAKE"
if [[ "$*" == */health ]]; then ! grep -qx "$(cat live)" broken; exit; fi
echo "args $*" >> args
echo "auth $(cat)" >> args
while [[ $# -gt 0 ]]; do [[ $1 == -d ]] && echo "report $2" >> log; shift; done
`;

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const write = (name: string, text: string) => writeFileSync(join(dir, name), text);
  for (const [name, body] of [['docker', DOCKER], ['curl', CURL]] as const) {
    write(name, body);
    chmodSync(join(dir, name), 0o755);
  }
  write('broken', '');
  write('unstartable', '');
  const read = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  const deploy = (remote: string) => {
    write('remote', `${remote}\n`);
    write('log', '');
    const { status } = spawnSync('bash', [script], {
      env: {
        PATH: `${dir}:${process.env.PATH}`, FAKE: dir, STATE_DIR: join(dir, 'state'), COMPOSE_FILE: 'x',
        APP_IMAGE: 'img', APP_URL: 'http://app', HEALTH_TIMEOUT_SECONDS: '0', INTERNAL_DEPLOYER_TOKEN: 'secret',
      },
    });
    return { status, log: read('log').trim().split('\n').filter(Boolean) };
  };
  return { deploy, write, read };
}

test('deploy image mới một lần và báo thành công', (t) => {
  const { deploy, read } = setup(t);
  assert.deepEqual(deploy('v1'), { status: 0, log: ['run v1', 'report {"status":"success"}'] });
  assert.deepEqual(deploy('v1'), { status: 0, log: [] });
  assert.match(read('args'), /auth Authorization: Bearer secret/);
  assert.doesNotMatch(read('args'), /args .*secret/);
});

test('image hỏng thì quay lại bản cũ, báo lỗi và không thử lại', (t) => {
  const { deploy, write } = setup(t);
  deploy('v1');
  write('broken', 'v2\n');
  assert.deepEqual(deploy('v2'), {
    status: 1, log: ['run v2', 'run v1', 'report {"status":"failed","version":"abcdef1"}'],
  });
  assert.deepEqual(deploy('v2'), { status: 0, log: [] });
  assert.deepEqual(deploy('v3').log, ['run v3', 'report {"status":"success"}']);
});

test('lần deploy đầu tiên hỏng thì báo lỗi, không có bản để quay lại', (t) => {
  const { deploy, write } = setup(t);
  write('broken', 'v1\n');
  assert.deepEqual(deploy('v1'), { status: 1, log: ['run v1'] });
});

test('không khởi động được container mới thì không báo nhầm là thành công', (t) => {
  const { deploy, write } = setup(t);
  deploy('v1');
  write('unstartable', 'v2\n');
  assert.deepEqual(deploy('v2').log, ['run v2', 'run v1', 'report {"status":"failed","version":"abcdef1"}']);
});
