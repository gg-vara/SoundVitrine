// SPDX-FileCopyrightText: 2018-2026 Guillaume Vara <guillaume.vara@gmail.com>
// SPDX-License-Identifier: GPL-3.0-or-later

// Finding an album's cover, on MusicBrainz and the Cover Art Archive
const SEARCH_URL = 'https://musicbrainz.org/ws/2/release-group/?limit=1&fmt=json&query=';

export const coverSearchUrl = (album: string, artist: string) =>
  SEARCH_URL + encodeURIComponent(`release:${album.toLowerCase()} AND artist:${artist.toLowerCase()}`);

// an error from the service (it limits its callers) has another shape, or is no JSON at all
export function coverInAnswer(answer: string): string | undefined {
  let groups: unknown;
  try {
    groups = JSON.parse(answer)['release-groups'];
  } catch {
    return undefined;
  }
  const id = Array.isArray(groups) ? groups[0]?.id : undefined;
  return id ? `https://coverartarchive.org/release-group/${id}/front-250` : undefined;
}

// MusicBrainz sheds what it cannot answer, and asks to come back a second later. Longer each time, as many may be coming back
const RETRY_DELAYS_MS = [1000, 2000, 3000, 4000];
const isBusy = (status: number) => status === 429 || status === 503;

const searches = new Map<string, AbortController>();

// asks again while the service is busy. The last answer is given as it is
export async function fetchWhenFree(url: string, signal: AbortSignal, delaysMs = RETRY_DELAYS_MS): Promise<Response> {
  let response = await fetch(url, { signal });
  for (const delayMs of delaysMs) {
    if (!isBusy(response.status)) break;
    await new Promise(resolve => setTimeout(resolve, delayMs));
    signal.throwIfAborted();
    response = await fetch(url, { signal });
  }
  return response;
}

// a new search under the same name cancels the previous one, which then fails
export async function searchAlbumCover(name: string, album: string, artist: string): Promise<string> {
  searches.get(name)?.abort();
  const controller = new AbortController();
  searches.set(name, controller);

  if (!album || !artist) throw new Error('A cover is searched from an album and its artist');

  const response = await fetchWhenFree(coverSearchUrl(album, artist), controller.signal);
  const cover = coverInAnswer(await response.text());
  if (!cover) throw new Error(`No cover found for ${album}`);
  return cover;
}
