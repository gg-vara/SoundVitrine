// SPDX-FileCopyrightText: 2018-2026 Guillaume Vara <guillaume.vara@gmail.com>
// SPDX-License-Identifier: GPL-3.0-or-later

// How the shout panel goes : following the shouts on one side, showing them one at a time on the other. What it does to
// the page and the network comes from "effects", so this runs anywhere : see tests/shout-machine.test.ts
import { assign, enqueueActions, fromCallback, fromPromise, setup } from 'xstate';
import { changedFields, isNewTrack, isNoMusic, isWorthDisplaying, type Shout } from './logic';

export interface ShoutEffects {
  // until the returned function is called. "onAnswered" once the server has : it then only has to send
  follow: (onShout: (shout: Shout) => void, onLost: () => void, onAnswered: () => void) => () => void;
  fadeOutNotification: () => Promise<unknown>;
  toggleShutter: (open: boolean) => Promise<unknown>;
  show: (shout: Shout, changes: (keyof Shout)[]) => void;
  announce: () => void;
  millisecondsSince: (date: string) => number;
}

interface ShoutContext {
  effects: ShoutEffects;
  // what shows
  current: Shout;
  // on its way to show
  incoming: Shout | null;
  // the next to show : only the latest counts
  pending: Shout | null;
  worthDisplaying: boolean;
  open: boolean;
  // the notification has gone away, and must come back before the next track
  announced: boolean;
}

type ShoutEvent =
  | { type: 'start' }
  | { type: 'shout'; shout: Shout }
  | { type: 'stream.lost' }
  | { type: 'stream.answered' }
  | { type: 'page.shown' };

const announcesTrack = (current: Shout, shout: Shout) => !isNoMusic(shout) && isNewTrack(changedFields(current, shout));

export const shoutMachine = setup({
  types: {
    context: {} as ShoutContext,
    events: {} as ShoutEvent,
    input: {} as { effects: ShoutEffects },
  },
  actors: {
    stream: fromCallback<ShoutEvent, ShoutEffects>(({ input, sendBack }) =>
      input.follow(
        shout => sendBack({ type: 'shout', shout }),
        () => sendBack({ type: 'stream.lost' }),
        () => sendBack({ type: 'stream.answered' }),
      ),
    ),
    fadeOut: fromPromise<unknown, ShoutEffects>(({ input }) => input.fadeOutNotification()),
    toggle: fromPromise<unknown, { effects: ShoutEffects; open: boolean }>(({ input }) => input.effects.toggleShutter(input.open)),
  },
  delays: {
    // without flooding a server that is restarting
    retry: 5000,
    // for the server to answer : past it, the connection is taken for dead
    unanswered: 5000,
    // these wait for animations of .5s at most
    settle: 1000,
  },
  guards: {
    hasPending: ({ context }) => context.pending !== null,
    pendingFollowsNotification: ({ context }) =>
      context.pending !== null && context.open && context.announced && announcesTrack(context.current, context.pending),
  },
  actions: {
    keepLatest: assign({ pending: ({ event }) => (event.type === 'shout' ? event.shout : null) }),
    takePending: assign({
      incoming: ({ context }) => context.pending,
      pending: null,
      worthDisplaying: ({ context }) => context.pending !== null && isWorthDisplaying(context.pending, context.effects.millisecondsSince),
    }),
    showIncoming: enqueueActions(({ context, enqueue }) => {
      const shout = context.incoming;
      if (!shout) return;

      const announced = announcesTrack(context.current, shout);
      const changes = changedFields(context.current, shout);
      enqueue(() => context.effects.show(shout, changes));
      if (announced) enqueue(() => context.effects.announce());
      enqueue.assign({
        current: shout,
        incoming: null,
        open: context.worthDisplaying,
        announced: context.announced || announced,
      });
    }),
  },
}).createMachine({
  id: 'shout',
  type: 'parallel',
  context: ({ input }) => ({
    effects: input.effects,
    current: {},
    incoming: null,
    pending: null,
    worthDisplaying: false,
    open: false,
    announced: false,
  }),
  states: {
    connection: {
      initial: 'stopped',
      states: {
        stopped: {
          on: { start: 'following' },
        },
        following: {
          invoke: { src: 'stream', input: ({ context }) => context.effects },
          on: {
            'stream.lost': 'retrying',
            // a connection may die without a word while the tab is frozen or the device asleep, and the browser hides the
            // stream's keep-alive : following anew also gets the latest shout
            'page.shown': { target: 'following', reenter: true },
          },
          initial: 'asking',
          states: {
            // the browser may ask through another connection as dead as the last one : giving up closes it, for the next try to
            // go through a new one
            asking: {
              on: { 'stream.answered': 'answered' },
              after: { unanswered: { target: '#shout.connection.following', reenter: true } },
            },
            answered: {},
          },
        },
        retrying: {
          after: { retry: 'following' },
          // hidden tabs have their timers slowed down
          on: { 'page.shown': 'following' },
        },
      },
    },

    display: {
      initial: 'idle',
      on: { shout: { actions: 'keepLatest' } },
      states: {
        idle: {
          always: [
            { guard: 'pendingFollowsNotification', target: 'fadingOut', actions: 'takePending' },
            { guard: 'hasPending', target: 'toggling', actions: 'takePending' },
          ],
        },
        fadingOut: {
          invoke: {
            src: 'fadeOut',
            input: ({ context }) => context.effects,
            onDone: 'toggling',
            onError: 'toggling',
          },
          after: { settle: 'toggling' },
        },
        toggling: {
          invoke: {
            src: 'toggle',
            input: ({ context }) => ({ effects: context.effects, open: context.worthDisplaying }),
            onDone: 'showing',
            onError: 'showing',
          },
          after: { settle: 'showing' },
        },
        showing: {
          entry: 'showIncoming',
          always: 'idle',
        },
      },
    },
  },
});
