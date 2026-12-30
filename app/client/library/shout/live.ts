// SPDX-FileCopyrightText: 2018-2026 Guillaume Vara <guillaume.vara@gmail.com>
// SPDX-License-Identifier: GPL-3.0-or-later

// The latest shout, then the next ones as they come (server-sent events), until the returned function is called
import { isShout, type Shout } from './logic';

export function followShouts(onShout: (shout: Shout) => void, onLost: () => void, onAnswered: () => void): () => void {
  const receive = (value: unknown) => {
    if (isShout(value)) onShout(value);
  };

  const latest = new AbortController();
  const latestAsked = fetch(pageData.shoutUrl, { signal: latest.signal })
    .then(async response => {
      if (response.status === 200) receive(await response.json());
    })
    // the stream tells when the server is away
    .catch(() => {});

  const stream = new EventSource(pageData.shoutStreamUrl);
  stream.onmessage = event => receive(JSON.parse(event.data));
  stream.onerror = () => onLost();

  const opened = new Promise<void>(resolve => {
    stream.onopen = () => resolve();
  });
  void Promise.all([latestAsked, opened]).then(onAnswered);

  return () => {
    latest.abort();
    stream.close();
  };
}
