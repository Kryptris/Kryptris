import { describe, expect, it } from 'vitest';

import {
  createLatestResource,
  type ResourceTarget,
  type SettledResource,
} from '../../src/renderer/data/latest-resource';

interface Call {
  key: string;
  token: string;
  resolve: (value: string) => void;
  reject: (error: Error) => void;
}

function harness() {
  let target: ResourceTarget<string> | null = null;
  const calls: Call[] = [];
  const commits: SettledResource<string>[] = [];
  const resource = createLatestResource<string, string>({
    target: () => target,
    fetch: (args) =>
      new Promise<string>((resolve, reject) => {
        const [key, token] = args.split('@') as [string, string];
        calls.push({ key, token, resolve, reject });
      }),
    commit: (settled) => commits.push(settled),
  });
  const want = (key: string | null, token = '0', deferred = false) => {
    target = key === null ? null : { key, token, args: `${key}@${token}`, deferred };
    resource.ensure();
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  return { resource, calls, commits, want, flush, current: () => target };
}

describe('latest resource', () => {
  it('drops a response whose key or token is no longer the target and asks again', async () => {
    const h = harness();
    h.want('a', '1');
    h.want('a', '2'); // a change arrived while the request was on the way
    expect(h.calls).toHaveLength(1);
    h.calls[0]!.resolve('old');
    await h.flush();
    expect(h.commits).toHaveLength(0);
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]).toMatchObject({ key: 'a', token: '2' });
    h.calls[1]!.resolve('new');
    await h.flush();
    expect(h.commits.map((c) => c.value)).toEqual(['new']);
  });

  it('coalesces a burst into the request in flight plus one', async () => {
    const h = harness();
    h.want('a', '1');
    for (let token = 2; token <= 11; token += 1) h.want('a', String(token));
    expect(h.calls).toHaveLength(1);
    h.calls[0]!.resolve('x');
    await h.flush();
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]!.token).toBe('11');
  });

  it('asks at once for another key and ignores the answer for the old one', async () => {
    const h = harness();
    h.want('a');
    h.want('b');
    expect(h.calls.map((c) => c.key)).toEqual(['a', 'b']);
    h.calls[0]!.resolve('for a');
    await h.flush();
    expect(h.commits).toHaveLength(0);
    h.calls[1]!.resolve('for b');
    await h.flush();
    expect(h.commits.map((c) => c.value)).toEqual(['for b']);
  });

  it('does not ask twice for the same target (second click on the same view)', async () => {
    const h = harness();
    h.want('a');
    h.want('a');
    h.resource.ensure();
    expect(h.calls).toHaveLength(1);
    h.calls[0]!.resolve('x');
    await h.flush();
    h.want('a');
    expect(h.calls).toHaveLength(1);
  });

  it('settles a synchronous throw with the thrown value as it is', async () => {
    const thrown = { name: 'KryptrisError', code: 'LOCKED', message: 'Gesperrt.', action: null };
    const commits: SettledResource<string>[] = [];
    const resource = createLatestResource<string, string>({
      target: () => ({ key: 'a', token: '1', args: 'a' }),
      fetch: () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw thrown;
      },
      commit: (settled) => commits.push(settled),
    });
    resource.ensure();
    await new Promise((resolve) => setImmediate(resolve));
    expect(commits).toHaveLength(1);
    expect(commits[0]!.error).toBe(thrown);
  });

  it('settles a failure without a retry loop; a new token retries', async () => {
    const h = harness();
    h.want('a', '1');
    h.calls[0]!.reject(new Error('read error'));
    await h.flush();
    expect(h.commits).toHaveLength(1);
    expect(h.commits[0]!.error).toBeInstanceOf(Error);
    h.resource.ensure();
    expect(h.calls).toHaveLength(1);
    h.want('a', '2');
    expect(h.calls).toHaveLength(2);
  });

  it('asks nothing while deferred and drops what arrives meanwhile', async () => {
    const h = harness();
    h.want('a', '1');
    h.want('a', '1|typing', true);
    h.calls[0]!.resolve('late');
    await h.flush();
    expect(h.commits).toHaveLength(0);
    expect(h.calls).toHaveLength(1);
  });

  it('delivers nothing and asks nothing after dispose (lock, unmount)', async () => {
    const h = harness();
    h.want('a', '1');
    h.resource.dispose();
    h.calls[0]!.resolve('entry data');
    await h.flush();
    h.want('a', '2');
    expect(h.commits).toHaveLength(0);
    expect(h.calls).toHaveLength(1);
  });

  it('counts an adopted target as settled and drops the request that was on the way', async () => {
    const h = harness();
    h.want('a', '1');
    h.want('a', '2'); // the value for token 2 arrived by push
    h.resource.adopt();
    h.calls[0]!.resolve('older than the push');
    await h.flush();
    expect(h.commits).toHaveLength(0);
    expect(h.calls).toHaveLength(1);
  });

  it('asks again for a settled target once the owner forgot its value', async () => {
    const h = harness();
    h.want('a', '1');
    h.calls[0]!.resolve('value');
    await h.flush();
    h.want(null);
    h.resource.forget();
    h.want('a', '1');
    expect(h.calls).toHaveLength(2);
    h.calls[1]!.resolve('again');
    await h.flush();
    expect(h.commits.map((settled) => settled.value)).toEqual(['value', 'again']);
  });

  it('never ends with a target that is neither settled nor on the way (random walks)', async () => {
    let seed = 20261214;
    const random = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed % n;
    };
    for (let walk = 0; walk < 300; walk += 1) {
      const h = harness();
      const open: Call[] = [];
      let taken = 0;
      let token = 0;
      for (let step = 0; step < 40; step += 1) {
        const action = random(6);
        if (action === 0) h.want(['a', 'b', 'c'][random(3)]!, String(token));
        else if (action === 1) h.want(h.current()?.key ?? 'a', String((token += 1)));
        else if (action === 2) h.want(null);
        else if (action === 3) h.want(h.current()?.key ?? 'a', `${String(token)}|typing`, true);
        else {
          open.push(...h.calls.slice(taken));
          taken = h.calls.length;
          const call = open.splice(random(Math.max(1, open.length)), 1)[0];
          if (call) {
            if (action === 4) call.resolve('v');
            else call.reject(new Error('e'));
            await h.flush();
          }
        }
        // INVARIANT (why "loading" cannot stick): a wanted, not deferred target is either the
        // last committed request or some request for its key is still unanswered.
        open.push(...h.calls.slice(taken));
        taken = h.calls.length;
        const target = h.current();
        if (target !== null && target.deferred !== true) {
          const last = h.commits[h.commits.length - 1];
          const settled =
            last !== undefined && last.key === target.key && last.token === target.token;
          const onTheWay = open.some((call) => call.key === target.key);
          expect(settled || onTheWay, `walk ${String(walk)} step ${String(step)}`).toBe(true);
        }
      }
      // answer everything: the target must end up committed
      for (let guard = 0; guard < 50; guard += 1) {
        open.push(...h.calls.slice(taken));
        taken = h.calls.length;
        const call = open.shift();
        if (!call) break;
        call.resolve('v');
        await h.flush();
      }
      const target = h.current();
      if (target !== null && target.deferred !== true) {
        const last = h.commits[h.commits.length - 1]!;
        expect([last.key, last.token]).toEqual([target.key, target.token]);
      }
    }
  });
});
