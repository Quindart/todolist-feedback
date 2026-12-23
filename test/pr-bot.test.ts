import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createBot, renderDescription, type Cards } from '../bot/bot.ts';
import { createGitHub, GitHubError, type Ci, type GitHub, type PullRequest } from '../bot/github.ts';

const SHA = 'a'.repeat(40);

function setup() {
  const pr: PullRequest = {
    number: 8, title: 'fix: <nút> (FB-12)', body: '## Vấn đề\nNút hỏng', html_url: 'https://github.com/o/r/pull/8', state: 'open', merged: false, draft: false,
    mergeable: true, additions: 40, deletions: 12, changed_files: 3, user: { login: 'hermes' }, head: { ref: 'fix/FB-12', sha: SHA },
  };
  const world = { pr, ci: 'success' as Ci, mergeError: undefined as Error | undefined };
  const github: string[] = [];
  const slack: { method: string; body: any }[] = [];
  const cards: Cards = {};
  const fake: GitHub = {
    openNumbers: async () => (pr.state === 'open' ? [8] : []),
    pull: async () => ({ ...pr }),
    ci: async () => world.ci,
    approve: async (_, sha, body) => void github.push(`approve ${sha} ${body}`),
    merge: async (_, sha, title) => {
      if (world.mergeError) throw world.mergeError;
      github.push(`merge ${sha} ${title}`);
      Object.assign(pr, { state: 'closed', merged: true });
    },
    close: async () => { github.push('close'); pr.state = 'closed'; },
    comment: async (_, body) => { github.push(`comment ${body}`); return 'https://c'; },
  };
  const bot = createBot({
    github: fake, channel: 'C1', allowedUsers: ['U1'], cards, save: () => {},
    slack: async (method, body) => { slack.push({ method, body }); return { ok: true, ts: '1.1' }; },
  });
  const click = (action_id: string, over: object = {}) =>
    bot.onInteraction({
      type: 'block_actions', user: { id: 'U1', username: 'qd' }, channel: { id: 'C1' }, trigger_id: 'T',
      actions: [{ action_id, value: `8:${SHA}` }], ...over,
    });
  const methods = () => slack.map(({ method }) => method);
  const ephemeral = () => slack.filter(({ method }) => method === 'chat.postEphemeral').map(({ body }) => body.text);
  return { world, pr, bot, github, slack, cards, click, methods, ephemeral };
}

test('đăng một thẻ có 3 nút, chỉ cập nhật khi có thay đổi', async () => {
  const { bot, slack, world, methods, pr } = setup();
  world.ci = 'pending';
  await bot.poll();
  await bot.poll();
  assert.deepEqual(methods(), ['chat.postMessage']);
  const { blocks } = slack[0]!.body;
  assert.match(blocks[0].text.text, /&lt;nút&gt;/);
  assert.equal(blocks[2].text.text, '*Vấn đề*\nNút hỏng');
  assert.deepEqual(blocks[3].elements.map((button: any) => button.text.text), ['Merge', 'Cancel', 'Comment']);
  world.ci = 'success';
  await bot.poll();
  assert.equal(slack[1]!.method, 'chat.update');
  assert.equal(slack[1]!.body.ts, '1.1');
  // Đóng trên GitHub thì thẻ mất nút.
  pr.state = 'closed';
  await bot.poll();
  await bot.poll();
  assert.equal(slack.length, 3);
  assert.equal(slack[2]!.body.blocks.length, 3);
});

test('mô tả PR: đổi định dạng, chặn mention, cắt khi quá dài', () => {
  const url = 'https://github.com/o/r/pull/8';
  assert.equal(
    renderDescription('<!-- mẫu -->\r\n## **Cách sửa**\r\n- **Đổi** `a` & [xem](https://x.vn/a)\r\n\r\n\r\n<!channel>', url),
    '*Cách sửa*\n• *Đổi* `a` &amp; <https://x.vn/a|xem>\n\n&lt;!channel&gt;',
  );
  assert.equal(renderDescription(null, url), '_Không có mô tả._');
  const long = renderDescription(Array(100).fill('x'.repeat(50)).join('\n'), url);
  assert.ok(long.length < 1600 && long.endsWith(`<${url}|Xem tiếp trên GitHub>`));
  // Slack từ chối khối dài hơn 3000 ký tự.
  assert.ok(renderDescription(Array(9).fill('&'.repeat(5000)).join('\n'), url).length < 3000);
});

test('Merge: approve rồi merge đúng commit, bấm hai lần chỉ merge một lần', async () => {
  const { bot, click, github, ephemeral, slack } = setup();
  await bot.poll();
  await Promise.all([click('pr_merge'), click('pr_merge')]);
  assert.deepEqual(github, [`approve ${SHA} Duyệt từ Slack bởi qd.`, `merge ${SHA} fix: <nút> (FB-12)`]);
  assert.deepEqual(ephemeral(), ['PR #8 đã đóng hoặc đã merge.']);
  assert.match(JSON.stringify(slack.findLast(({ method }) => method === 'chat.update')), /Đã merge/);
});

const refusals: [string, (s: ReturnType<typeof setup>) => void, RegExp][] = [
  ['CI đỏ', ({ world }) => { world.ci = 'failure'; }, /CI đỏ/],
  ['CI đang chạy', ({ world }) => { world.ci = 'pending'; }, /CI đang chạy/],
  ['có commit mới', ({ pr }) => { pr.head = { ...pr.head, sha: 'b'.repeat(40) }; }, /commit mới/],
  ['bản nháp', ({ pr }) => { pr.draft = true; }, /bản nháp/],
  ['xung đột', ({ pr }) => { pr.mergeable = false; }, /xung đột/],
];
for (const [name, change, message] of refusals) {
  test(`không approve, không merge khi ${name}`, async () => {
    const s = setup();
    change(s);
    await s.click('pr_merge');
    assert.deepEqual(s.github, []);
    assert.match(s.ephemeral()[0], message);
  });
}

test('GitHub từ chối merge thì báo lý do cho người bấm', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { world, click, ephemeral } = setup();
  world.mergeError = new GitHubError(405, 'Review required');
  await click('pr_merge');
  assert.deepEqual(ephemeral(), ['GitHub từ chối: Review required']);
});

test('người ngoài danh sách và kênh khác không làm được gì', async () => {
  const { click, bot, github, ephemeral, methods } = setup();
  for (const id of ['pr_merge', 'pr_close', 'pr_comment']) await click(id, { user: { id: 'U9' } });
  await click('pr_merge', { channel: { id: 'C2' } });
  await bot.onInteraction({
    type: 'view_submission', user: { id: 'U9' },
    view: { callback_id: 'pr_comment', private_metadata: '8', state: { values: { comment: { text: { value: 'x' } } } } },
  });
  assert.deepEqual(github, []);
  assert.equal(ephemeral().length, 3);
  assert.ok(!methods().includes('views.open'));
});

test('Cancel đóng PR mà không merge', async () => {
  const { bot, click, github, slack } = setup();
  await bot.poll();
  await click('pr_close');
  assert.deepEqual(github, ['close']);
  assert.match(JSON.stringify(slack.at(-1)), /Đã đóng, không merge/);
});

test('Comment mở ô nhập rồi gửi lên PR kèm tên người viết', async () => {
  const { bot, click, github, slack } = setup();
  await bot.poll();
  await click('pr_comment');
  const { method, body } = slack.at(-1)!;
  assert.equal(method, 'views.open');
  assert.equal(body.trigger_id, 'T');
  await bot.onInteraction({
    type: 'view_submission', user: { id: 'U1', username: 'qd' },
    view: { ...body.view, state: { values: { comment: { text: { value: ' đổi <màu> ' } } } } },
  });
  assert.deepEqual(github, ['comment đổi <màu>\n\n— qd, gửi từ Slack']);
  assert.equal(slack.at(-1)!.body.thread_ts, '1.1');
  assert.match(slack.at(-1)!.body.text, /> đổi &lt;màu&gt;/);
});

test('GitHub client: ký JWT, dùng lại token và gộp trạng thái CI', async (t) => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const seen: { route: string; auth: string }[] = [];
  let runs: object[] = [];
  const server = createServer((req, res) => {
    seen.push({ route: `${req.method} ${req.url}`, auth: req.headers.authorization! });
    res.setHeader('connection', 'close');
    if (req.url!.endsWith('/access_tokens')) res.end(JSON.stringify({ token: 'tok', expires_at: new Date(3_600_000).toISOString() }));
    else if (req.url!.includes('/check-runs')) res.end(JSON.stringify({ check_runs: runs }));
    else { res.statusCode = 405; res.end('{"message":"Not mergeable"}'); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const github = createGitHub({
    repo: 'o/r', appId: '1', installationId: '2', now: () => 0,
    privateKey: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
    apiUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  });
  const done = (conclusion: string) => ({ status: 'completed', conclusion });
  for (const [value, expected] of [
    [[], 'pending'], [[done('success'), { status: 'in_progress', conclusion: null }], 'pending'],
    [[done('success'), done('skipped')], 'success'], [[done('success'), done('failure')], 'failure'],
  ] as [object[], Ci][]) {
    runs = value;
    assert.equal(await github.ci(SHA), expected);
  }
  await assert.rejects(github.merge(8, SHA, 'x'), (error: GitHubError) => error.status === 405 && error.message === 'Not mergeable');
  assert.equal(seen.filter(({ route }) => route.endsWith('/access_tokens')).length, 1);
  assert.equal(seen[1]!.auth, 'Bearer tok');
  const [header, claims, signature] = seen[0]!.auth.replace('Bearer ', '').split('.') as [string, string, string];
  assert.ok(verify('RSA-SHA256', Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, 'base64url')));
});
