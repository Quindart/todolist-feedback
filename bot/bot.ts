import { GitHubError, type Ci, type GitHub, type PullRequest } from './github.ts';
import type { SlackCall } from './slack.ts';

/** Thẻ đã đăng của mỗi PR. */
export type Cards = Record<string, { ts: string; content: string; open: boolean }>;

export interface BotOptions {
  github: GitHub;
  slack: SlackCall;
  channel: string;
  allowedUsers: string[];
  cards: Cards;
  save(cards: Cards): void;
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const CI_TEXT: Record<Ci, string> = { pending: '⏳ CI đang chạy', success: '✅ CI xanh', failure: '❌ CI đỏ' };

/** Nhánh duy nhất bot được merge vào. */
const TARGET = 'main';
const MAX_DESCRIPTION = 1500;

/** Đổi Markdown của GitHub sang định dạng của Slack, cắt theo dòng khi quá dài. */
export function renderDescription(body: string | null, url: string): string {
  const lines = (body ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().split('\n');
  let text = '';
  for (const line of lines) {
    // Escape trước, nên mô tả không chèn được <!channel> hay mention.
    const converted = escape(line.slice(0, 500))
      .replace(/^#{1,6}\s+(.+)$/, (_, heading: string) => `*${heading.replaceAll('**', '')}*`)
      .replace(/^(\s*)[-*]\s+/, '$1• ')
      .replace(/\*\*(.+?)\*\*/g, '*$1*')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)|]+)\)/g, '<$2|$1>');
    if (text && text.length + converted.length > MAX_DESCRIPTION) return `${text.trimEnd()}\n<${url}|Xem tiếp trên GitHub>`;
    text += (text && '\n') + converted;
  }
  return text || '_Không có mô tả._';
}

export function renderCard(pr: PullRequest, ci: Ci) {
  const title = `PR #${pr.number} · ${pr.title}`;
  const status = pr.merged ? '🟣 Đã merge' : pr.state === 'closed' ? '⚪ Đã đóng, không merge' : CI_TEXT[ci];
  const details = [
    status,
    ...(pr.state === 'open' && pr.draft ? ['bản nháp'] : []),
    ...(pr.state === 'open' && pr.mergeable === false ? ['⚠️ xung đột với main'] : []),
    ...(pr.base.ref === TARGET ? [] : [`⚠️ nhắm vào nhánh ${escape(pr.base.ref)}`]),
    `${pr.changed_files} file, +${pr.additions} −${pr.deletions}`,
    `${escape(pr.head.ref)} · ${escape(pr.user.login)}`,
  ].join(' · ');
  const button = (action_id: string, text: string, extra: object = {}) => ({
    type: 'button', action_id, text: { type: 'plain_text', text }, value: `${pr.number}:${pr.head.sha}`, ...extra,
  });
  const confirm = (question: string, yes: string) => ({
    confirm: {
      title: { type: 'plain_text', text: `PR #${pr.number}` },
      text: { type: 'plain_text', text: question },
      confirm: { type: 'plain_text', text: yes },
      deny: { type: 'plain_text', text: 'Thôi' },
    },
  });
  return {
    text: escape(title),
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `*<${pr.html_url}|${escape(title)}>*` } },
      { type: 'context', elements: [{ type: 'mrkdwn', text: details }] },
      { type: 'section', text: { type: 'mrkdwn', text: renderDescription(pr.body, pr.html_url) } },
      ...(pr.state === 'open'
        ? [{
            type: 'actions',
            elements: [
              button('pr_merge', 'Merge', { style: 'primary', ...confirm('Approve và merge vào main? Máy ảo sẽ tự deploy sau đó.', 'Merge') }),
              button('pr_close', 'Cancel', { style: 'danger', ...confirm('Đóng PR này mà không merge?', 'Đóng PR') }),
              button('pr_comment', 'Comment'),
            ],
          }]
        : []),
    ],
  };
}

/** Lỗi có nội dung viết sẵn cho người dùng. */
class Refusal extends Error {}

const explain = (error: unknown): string => {
  if (error instanceof Refusal) return error.message;
  if (error instanceof GitHubError) return `GitHub từ chối: ${error.message}`;
  return 'Có lỗi xảy ra, xem log của bot.';
};

export function createBot({ github, slack, channel, allowedUsers, cards, save }: BotOptions) {
  // Mọi việc chạy lần lượt, nên bấm hai lần liền nhau không merge hay đăng thẻ hai lần.
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };

  /** false: thẻ đã bị xoá trong Slack, cần đăng thẻ mới. */
  async function update(ts: string, card: object): Promise<boolean> {
    try {
      await slack('chat.update', { channel, ts, ...card });
      return true;
    } catch (error) {
      if ((error as Error).message.endsWith('message_not_found')) return false;
      throw error;
    }
  }

  async function refresh(number: number): Promise<void> {
    const pr = await github.pull(number);
    const card = renderCard(pr, pr.state === 'open' ? await github.ci(pr.head.sha) : 'success');
    const content = JSON.stringify(card);
    const current = cards[number];
    if (current?.content === content) return;
    const updated = current && (await update(current.ts, card));
    const ts = updated ? current.ts : (await slack('chat.postMessage', { channel, unfurl_links: false, ...card })).ts;
    cards[number] = { ts, content, open: pr.state === 'open' };
    save(cards);
  }

  /** Đăng thẻ cho PR mới, cập nhật thẻ của PR đang mở hoặc vừa đóng. */
  const poll = () =>
    inOrder(async () => {
      const open = await github.openNumbers();
      const justClosed = Object.keys(cards).map(Number).filter((number) => cards[number]!.open && !open.includes(number));
      for (const number of [...justClosed, ...open]) {
        // Một PR lỗi không được chặn các PR còn lại.
        await refresh(number).catch((error) => console.error(`PR #${number}: ${error.message}`));
      }
    });

  /** Chỉ gọi khi việc trên GitHub đã xong, nên Slack lỗi thì ghi log chứ không báo người bấm là thất bại. */
  const reply = (number: number, text: string) =>
    slack('chat.postMessage', { channel, thread_ts: cards[number]?.ts, text, unfurl_links: false }).catch((error) =>
      console.error(`PR #${number}: không trả lời được trong thread: ${error.message}`),
    );

  async function fresh(number: number, sha: string): Promise<PullRequest> {
    const pr = await github.pull(number);
    if (pr.state !== 'open') throw new Refusal(`PR #${number} đã đóng hoặc đã merge.`);
    if (pr.head.sha !== sha) throw new Refusal(`PR #${number} vừa có commit mới. Xem lại rồi bấm lần nữa.`);
    return pr;
  }

  async function merge(number: number, sha: string, user: { id: string; name: string }) {
    const pr = await fresh(number, sha);
    if (pr.base.ref !== TARGET) throw new Refusal(`PR #${number} nhắm vào nhánh ${pr.base.ref}, bot chỉ merge vào ${TARGET}.`);
    if (pr.draft) throw new Refusal(`PR #${number} còn là bản nháp.`);
    if (pr.mergeable === false) throw new Refusal(`PR #${number} đang xung đột với main.`);
    const ci = await github.ci(sha);
    if (ci !== 'success') throw new Refusal(`Chưa merge được: ${CI_TEXT[ci]}.`);
    await github.approve(number, sha, `Duyệt từ Slack bởi ${user.name}.`);
    await github.merge(number, sha, pr.title);
    await reply(number, `<@${user.id}> đã merge. Máy ảo sẽ tự deploy khi build xong.`);
  }

  async function close(number: number, sha: string, user: { id: string }) {
    await fresh(number, sha);
    await github.close(number);
    await reply(number, `<@${user.id}> đã đóng PR.`);
  }

  async function act(user: { id: string }, number: number, work: () => Promise<void>): Promise<void> {
    try {
      await inOrder(work);
    } catch (error) {
      console.error(`PR #${number}: ${(error as Error).message}`);
      await slack('chat.postEphemeral', { channel, user: user.id, text: explain(error) });
    }
    // Lỗi hay không thì thẻ cũng phải khớp với GitHub.
    await inOrder(() => refresh(number));
  }

  async function onInteraction(payload: any): Promise<void> {
    const user = { id: String(payload.user?.id), name: String(payload.user?.username ?? payload.user?.name ?? payload.user?.id) };
    const allowed = allowedUsers.includes(user.id);

    if (payload.type === 'block_actions') {
      if (payload.channel?.id !== channel) return;
      const action = payload.actions?.[0];
      const match = /^(\d+):([0-9a-f]{40})$/.exec(action?.value ?? '');
      if (!match) return;
      const number = Number(match[1]);
      const sha = match[2]!;
      if (!allowed) {
        await slack('chat.postEphemeral', { channel, user: user.id, text: 'Bạn không có quyền dùng nút này.' });
      } else if (action.action_id === 'pr_merge') {
        await act(user, number, () => merge(number, sha, user));
      } else if (action.action_id === 'pr_close') {
        await act(user, number, () => close(number, sha, user));
      } else if (action.action_id === 'pr_comment') {
        // Không xếp hàng: trigger_id chỉ dùng được trong 3 giây.
        await slack('views.open', { trigger_id: payload.trigger_id, view: commentForm(number) });
      }
    } else if (payload.type === 'view_submission' && payload.view?.callback_id === 'pr_comment' && allowed) {
      const number = Number(payload.view.private_metadata);
      const text = String(payload.view.state.values.comment.text.value ?? '').trim();
      if (!text) return;
      await act(user, number, async () => {
        const url = await github.comment(number, `${text}\n\n— ${user.name}, gửi từ Slack`);
        await reply(number, `<@${user.id}> đã <${url}|comment>:\n${escape(text).slice(0, 2500).replace(/^/gm, '> ')}`);
      });
    }
  }

  return { poll, onInteraction };
}

const commentForm = (number: number) => ({
  type: 'modal',
  callback_id: 'pr_comment',
  private_metadata: String(number),
  title: { type: 'plain_text', text: `Comment PR #${number}` },
  submit: { type: 'plain_text', text: 'Gửi' },
  close: { type: 'plain_text', text: 'Thôi' },
  blocks: [{
    type: 'input',
    block_id: 'comment',
    label: { type: 'plain_text', text: 'Nội dung' },
    element: { type: 'plain_text_input', action_id: 'text', multiline: true, max_length: 3000 },
  }],
});
