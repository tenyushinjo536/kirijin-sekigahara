// 友人の端末とのつなぎ方。どちらも「自分の最新の様子」を送り合うだけにして、取りこぼしは session.ts で補う
//  - GitHub Pages や手元の起動：WebRTC で端末同士を直接つなぐ（出会いの仲介だけ PeerJS の公開サーバーを使う）
//  - Claude のページ：ページを開いている人同士をつなぐ room 機能を使う
export type Packet = Record<string, unknown>;
export interface Transport {
  readonly kind: 'p2p' | 'room';
  readonly me: string;
  readonly host: boolean;
  publish(p: Packet): void;
  close(): void;
  onPacket: (from: string, p: Packet) => void;
  onPeers: (ids: string[]) => void;
  onClose: (why: string) => void;
}
export class NetError extends Error {}
const PREFIX = 'kirijin-sekigahara-',
  MAX = 4;
export const newCode = (): string => String(Math.floor(100000 + Math.random() * 900000));

// ---- Claude の room 機能 ----
interface RoomPeer {
  peer: string;
  sameTab: boolean;
  kind: string;
  presence: Record<string, unknown>;
}
interface NamedRoom {
  presence(p: Packet): Promise<void>;
  peers(): readonly RoomPeer[];
  onPeers(
    f: (c: { peers: readonly RoomPeer[]; updated: readonly RoomPeer[]; joined: readonly RoomPeer[] }) => void,
    e?: (e: { code: string }) => void
  ): () => void;
  leave(): Promise<void>;
}
interface RoomNs {
  join(name: string): Promise<NamedRoom>;
}
type ClaudeHost = { claude?: { use?: (n: string) => Promise<unknown> } };
let roomNs: Promise<RoomNs | null> | null = null;
/** Claude のページで動いているか */
export const inClaude = (): boolean => typeof (window as ClaudeHost).claude?.use === 'function';
const getRoom = (): Promise<RoomNs | null> =>
  (roomNs ??= (window as ClaudeHost).claude!.use!('room').then(
    r => r as RoomNs | null,
    () => null
  ));
export const warmUp = (): void => {
  if (inClaude()) void getRoom();
};
async function openRoom(code: string, host: boolean): Promise<Transport> {
  const ns = await Promise.race([getRoom(), new Promise<null>(r => setTimeout(() => r(null), 12000))]);
  if (!ns) throw new NetError('この開き方では部屋につながれません。招待された人がClaudeにサインインして開いた時に使えます。');
  let room: NamedRoom;
  try {
    room = await ns.join(PREFIX + code);
  } catch {
    throw new NetError('部屋を開けませんでした。少し待ってからもう一度お試しください。');
  }
  const hostOf = () => room.peers().find(p => !p.sameTab && p.kind === 'viewer' && p.presence.h === 1);
  let me = '';
  const mine = () => room.peers().find(p => p.sameTab)?.peer ?? '';
  for (let i = 0; i < 50 && !(me = mine()); i++) await new Promise(r => setTimeout(r, 100));
  if (!me) {
    void room.leave();
    throw new NetError('部屋に入れませんでした。');
  }
  if (!host) {
    let ok = false;
    for (let i = 0; i < 60 && !ok; i++) {
      ok = !!hostOf();
      if (!ok) await new Promise(r => setTimeout(r, 100));
    }
    if (!ok) {
      void room.leave();
      throw new NetError('その合言葉の部屋が見つかりません。');
    }
    if (room.peers().filter(p => p.kind === 'viewer').length > MAX) {
      void room.leave();
      throw new NetError('部屋がいっぱいです。');
    }
  } else if (hostOf()) {
    void room.leave();
    throw new NetError('同じ合言葉の部屋がすでにあります。もう一度作ってください。');
  }
  const seen = new Map<string, unknown>();
  let last = '';
  const t: Transport = {
    kind: 'room',
    me,
    host,
    publish: p => {
      void room.presence({ h: host ? 1 : 0, p }).catch(() => {});
    },
    close: () => {
      stop();
      void room.leave().catch(() => {});
    },
    onPacket: () => {},
    onPeers: () => {},
    onClose: () => {}
  };
  const stop = room.onPeers(
    c => {
      const L = c.peers.filter(p => !p.sameTab && p.kind === 'viewer');
      const ids = L.map(p => p.peer).sort(),
        k = ids.join();
      if (k !== last) {
        last = k;
        t.onPeers(ids);
        if (!host && !L.some(p => p.presence.h === 1) && seen.size) {
          t.onClose('大将が部屋を閉じました。');
          return;
        }
      }
      for (const p of L) {
        const v = p.presence.p;
        if (v && seen.get(p.peer) !== v) {
          seen.set(p.peer, v);
          t.onPacket(p.peer, v as Packet);
        }
      }
    },
    () => t.onClose('接続が切れました。')
  );
  void room.presence({ h: host ? 1 : 0 });
  return t;
}

// ---- WebRTC（PeerJS） ----
/** 仲介サーバーを自前にする時は .env の VITE_PEER_HOST などで変えられる */
const peerOptions = (): object => {
  const e = import.meta.env as Record<string, string | undefined>;
  return e.VITE_PEER_HOST
    ? {
        host: e.VITE_PEER_HOST,
        port: Number(e.VITE_PEER_PORT ?? 443),
        path: e.VITE_PEER_PATH ?? '/',
        secure: e.VITE_PEER_SECURE !== 'false'
      }
    : {};
};
async function openPeer(code: string, host: boolean): Promise<Transport> {
  const { Peer } = await import('peerjs');
  type Conn = import('peerjs').DataConnection;
  const peer = host ? new Peer(PREFIX + code, peerOptions()) : new Peer(peerOptions());
  const wait = <T>(f: (ok: (v: T) => void, ng: (e: Error) => void) => void, ms: number, msg: string) =>
    new Promise<T>((ok, ng) => {
      const t = setTimeout(() => ng(new NetError(msg)), ms);
      f(
        v => {
          clearTimeout(t);
          ok(v);
        },
        e => {
          clearTimeout(t);
          ng(e);
        }
      );
    });
  const why = (e: { type?: string }): NetError =>
    new NetError(
      e.type === 'peer-unavailable'
        ? 'その合言葉の部屋が見つかりません。'
        : e.type === 'unavailable-id'
          ? '同じ合言葉の部屋がすでにあります。もう一度作ってください。'
          : e.type === 'browser-incompatible'
            ? 'このブラウザは端末同士の接続に対応していません。'
            : '接続の仲介サーバーにつながりませんでした。通信環境を確かめてください。'
    );
  const conns = new Map<string, Conn>();
  const t: Transport = {
    kind: 'p2p',
    me: '',
    host,
    publish: () => {},
    close: () => {
      for (const c of conns.values()) c.close();
      peer.destroy();
    },
    onPacket: () => {},
    onPeers: () => {},
    onClose: () => {}
  };
  try {
    await wait<void>(
      (ok, ng) => {
        peer.on('open', () => ok());
        peer.on('error', e => ng(why(e as { type?: string })));
      },
      12000,
      '接続の仲介サーバーから返事がありません。'
    );
  } catch (e) {
    peer.destroy();
    throw e;
  }
  (t as { me: string }).me = peer.id;
  const send = (c: Conn, m: unknown) => {
    if (c.open) {
      const q = c.dataChannel?.bufferedAmount ?? 0;
      if (q < 60000) void c.send(m);
    }
  };
  if (host) {
    // 大将を中心につなぎ、ほかの人の様子も中継する
    const peers = () => {
      const ids = [...conns.keys()].sort();
      t.onPeers(ids);
      for (const c of conns.values()) send(c, { l: ids.filter(i => i !== c.peer) });
    };
    peer.on('connection', c => {
      c.on('open', () => {
        if (conns.size >= MAX - 1) {
          send(c, { x: '部屋がいっぱいです。' });
          setTimeout(() => c.close(), 400);
          return;
        }
        conns.set(c.peer, c);
        peers();
      });
      c.on('data', d => {
        const m = d as { p?: Packet };
        if (!m.p || !conns.has(c.peer)) return;
        t.onPacket(c.peer, m.p);
        for (const o of conns.values()) if (o !== c) send(o, { f: c.peer, p: m.p });
      });
      const gone = () => {
        if (conns.get(c.peer) === c) {
          conns.delete(c.peer);
          peers();
        }
      };
      c.on('close', gone);
      c.on('error', gone);
      c.on('iceStateChanged', s => {
        if (s === 'failed' || s === 'closed') gone();
      });
    });
    peer.on('disconnected', () => {
      try {
        peer.reconnect();
      } catch {
        /* 仲介が切れても、つながった相手とは続けられる */
      }
    });
    t.publish = p => {
      for (const c of conns.values()) send(c, { p });
    };
    return t;
  }
  const c = peer.connect(PREFIX + code, { reliable: false, serialization: 'json' }),
    hub = PREFIX + code;
  let others: string[] = [];
  try {
    await wait<void>(
      (ok, ng) => {
        c.on('open', () => ok());
        c.on('error', () => ng(new NetError('相手の端末につながりませんでした。')));
        peer.on('error', e => ng(why(e as { type?: string })));
      },
      15000,
      '相手の端末につながりませんでした。同じWi-Fiにつなぐか、別の回線でお試しください。'
    );
  } catch (e) {
    peer.destroy();
    throw e;
  }
  c.on('data', d => {
    const m = d as { p?: Packet; f?: string; l?: string[]; x?: string };
    if (m.x) {
      t.onClose(m.x);
      return;
    }
    if (m.l) {
      others = m.l;
      t.onPeers([hub, ...others]);
      return;
    }
    if (m.p) t.onPacket(m.f ?? hub, m.p);
  });
  const gone = () => t.onClose('大将との接続が切れました。');
  c.on('close', gone);
  c.on('iceStateChanged', s => {
    if (s === 'failed' || s === 'closed') gone();
  });
  t.publish = p => send(c, { p });
  setTimeout(() => t.onPeers([hub, ...others]), 0);
  return t;
}
export const openTransport = (code: string, host: boolean): Promise<Transport> =>
  inClaude() ? openRoom(code, host) : openPeer(code, host);
