// SPDX-FileCopyrightText: 2018-2026 Guillaume Vara <guillaume.vara@gmail.com>
// SPDX-License-Identifier: GPL-3.0-or-later

// An album's cover, or what tells it is searched for or missing (components.css)

import { play } from '../../shared/motion';
import { searchAlbumCover } from './search';

const FADE_SECONDS = 0.3;

// the same pseudo-element tells it is searched for, then missing. Its animation holds it transparent once ended, as Motion
// has no style to leave on a pseudo-element : it is cancelled for what comes next to be seen
function showMessage(cover: Element) {
  for (const animation of cover.getAnimations({ subtree: true })) {
    if (animation.effect instanceof KeyframeEffect && animation.effect.pseudoElement === '::before') animation.cancel();
  }
}

// the search each cover shows
const shown = new WeakMap<Element, object>();

// fades what tells it is searched for. False when another search began meanwhile, which "cover" is now for
async function fadeSearch(cover: Element): Promise<boolean> {
  const search = shown.get(cover);
  await play(cover, { opacity: [1, 0] }, FADE_SECONDS, { pseudoElement: '::before' });
  return shown.get(cover) === search;
}

async function showNoCover(cover: Element) {
  if (!(await fadeSearch(cover))) return;
  cover.firstElementChild?.removeAttribute('src');
  cover.classList.remove('searchingCover');
  cover.classList.add('noCover');
  showMessage(cover);
}

const coverOf = (event: Event) => (event.currentTarget as Element).parentElement as Element;

export async function onCoverLoaded(event: Event) {
  const cover = coverOf(event);
  if (!(await fadeSearch(cover))) return;
  cover.classList.remove('searchingCover');
}

export function onCoverBroken(event: Event) {
  void showNoCover(coverOf(event));
}

// shows on "cover" what is found for an album, nothing without one. A search under the same name cancels the previous one
export function createCoverFinder(searchName: string, cover: () => Element) {
  let asked = 0;
  return (album: string | undefined, artist: string | undefined) => {
    const current = ++asked;
    const element = cover();
    shown.set(element, {});
    showMessage(element);
    element.firstElementChild?.removeAttribute('src');
    element.classList.remove('noCover');
    element.classList.add('searchingCover');
    if (!album || !artist) return;

    searchAlbumCover(searchName, album, artist).then(
      url => {
        if (current === asked) element.firstElementChild?.setAttribute('src', url);
      },
      () => {
        if (current === asked) void showNoCover(element);
      },
    );
  };
}
