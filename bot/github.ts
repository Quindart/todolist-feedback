import { createSign } from 'node:crypto';

export interface PullRequest {
  number: number;
  title: string;
  /** Mô tả viết bằng Markdown. */
  body: string | null;
  html_url: string;
  state: 'open' | 'closed';
  merged: boolean;
  draft: boolean;
  /** null: GitHub chưa tính xong. */
  mergeable: boolean | null;
  additions: number;
  deletions: number;
  changed_files: number;
  user: { login: string };
  head: { ref: string; sha: string };
  base: { ref: string };
}

export type Ci = 'pending' | 'success' | 'failure';

export interface GitHub {
  openNumbers(): Promise<number[]>;
  pull(number: number): Promise<PullRequest>;
  ci(sha: string): Promise<Ci>;
  approve(number: number, sha: string, body: string): Promise<void>;
  merge(number: number, sha: string, title: string): Promise<void>;
  close(number: number): Promise<void>;
  /** Trả về link của comment. */
  comment(number: number, body: string): Promise<string>;
}

export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface GitHubOptions {
  repo: string;
  appId: string;
  installationId: string;
  privateKey: string;
  apiUrl?: string;
  now?: () => number;
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function createGitHub(options: GitHubOptions): GitHub {
  const { repo, appId, installationId, privateKey, apiUrl = 'https://api.github.com', now = Date.now } = options;
  let token = { value: '', expiresAt: 0 };

  async function request(method: string, path: string, auth: string, body?: object): Promise<any> {
    const response = await fetch(apiUrl + path, {
      method,
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${auth}`, 'user-agent': 'pr-bot' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await response.json().catch(() => ({}))) as { message?: string };
    if (!response.ok) throw new GitHubError(response.status, data.message ?? `HTTP ${response.status}`);
    return data;
  }

  async function accessToken(): Promise<string> {
    if (token.expiresAt - now() > 5 * 60_000) return token.value;
    const seconds = Math.floor(now() / 1000);
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iat: seconds - 60, exp: seconds + 540, iss: appId })}`;
    const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(privateKey, 'base64url')}`;
    const data = await request('POST', `/app/installations/${installationId}/access_tokens`, jwt, {
      repositories: [repo.split('/')[1]],
    });
    token = { value: data.token, expiresAt: Date.parse(data.expires_at) };
    return token.value;
  }

  const api = async (method: string, path: string, body?: object) =>
    request(method, `/repos/${repo}${path}`, await accessToken(), body);

  return {
    async openNumbers() {
      const pulls = (await api('GET', '/pulls?state=open&sort=created&direction=desc&per_page=50')) as { number: number }[];
      return pulls.map(({ number }) => number).reverse();
    },
    pull: (number) => api('GET', `/pulls/${number}`),
    async ci(sha) {
      const { check_runs: runs } = (await api('GET', `/commits/${sha}/check-runs?per_page=100`)) as {
        check_runs: { status: string; conclusion: string | null }[];
      };
      if (runs.some((run) => run.status === 'completed' && !['success', 'neutral', 'skipped'].includes(run.conclusion ?? ''))) return 'failure';
      return runs.length > 0 && runs.every((run) => run.status === 'completed') ? 'success' : 'pending';
    },
    async approve(number, sha, body) {
      await api('POST', `/pulls/${number}/reviews`, { event: 'APPROVE', commit_id: sha, body });
    },
    async merge(number, sha, title) {
      await api('PUT', `/pulls/${number}/merge`, { merge_method: 'squash', sha, commit_title: `${title} (#${number})` });
    },
    async close(number) {
      await api('PATCH', `/pulls/${number}`, { state: 'closed' });
    },
    async comment(number, body) {
      return (await api('POST', `/issues/${number}/comments`, { body })).html_url;
    },
  };
}
