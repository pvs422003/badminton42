import Peer, { DataConnection } from 'peerjs';
import { EquippedGear, MultiplayerRole } from '../data/types';
import { AthleteAnimState } from '../game/characterRig';
import { ShotType, TimingGrade } from '../game/constants';

export type RoomStatus = 'idle' | 'creating' | 'waiting' | 'joining' | 'connected' | 'error';

export interface PeerLoadoutInfo {
  displayName: string;
  racketId: string;
  gear: EquippedGear;
  pointsToWin: number;
  maxStamina: number;
  currentStamina: number;
}

export type PvpPacket =
  | { type: 'hello'; payload: PeerLoadoutInfo }
  | { type: 'start_match'; pointsToWin: number; serverIsHost: boolean }
  | {
      type: 'pose';
      x: number;
      z: number;
      vx: number;
      vz: number;
      jumpHeight: number;
      jumpVy: number;
      stamina: number;
      maxStamina: number;
      animState: AthleteAnimState;
      forehand: boolean;
      chargeRatio: number;
    }
  | {
      type: 'shot';
      x: number;
      y: number;
      z: number;
      vx: number;
      vy: number;
      vz: number;
      shotType: ShotType;
      isJumpSmash: boolean;
      timing: TimingGrade;
      speedKmh: number;
    }
  | {
      type: 'point_sync';
      hostScore: number;
      guestScore: number;
      serverIsHost: boolean;
      reason: string;
      winnerIsHost: boolean;
      matchOver: boolean;
    }
  | {
      type: 'serve_sync';
      serverIsHost: boolean;
      hostScore: number;
      guestScore: number;
    }
  | { type: 'rematch_request' }
  | { type: 'leave' };

export interface RoomStateSnapshot {
  status: RoomStatus;
  role: MultiplayerRole | null;
  roomCode: string;
  message: string;
  peerInfo: PeerLoadoutInfo | null;
  pointsToWin: number;
}

const ROOM_PREFIX = 'badminton42-pvp-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export class MultiplayerService {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private state: RoomStateSnapshot = {
    status: 'idle',
    role: null,
    roomCode: '',
    message: '',
    peerInfo: null,
    pointsToWin: 11,
  };
  private localHello: PeerLoadoutInfo | null = null;
  private stateListeners = new Set<(snap: RoomStateSnapshot) => void>();
  private packetListeners = new Set<(pkt: PvpPacket) => void>();
  private connectTimeout: number | null = null;

  public getState(): RoomStateSnapshot {
    return { ...this.state };
  }

  public isConnected(): boolean {
    return this.state.status === 'connected' && this.conn !== null && this.conn.open;
  }

  public onStateChange(listener: (snap: RoomStateSnapshot) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  public onPacket(listener: (pkt: PvpPacket) => void): () => void {
    this.packetListeners.add(listener);
    return () => this.packetListeners.delete(listener);
  }

  private updateState(partial: Partial<RoomStateSnapshot>): void {
    this.state = { ...this.state, ...partial };
    const snap = this.getState();
    for (const cb of this.stateListeners) {
      cb(snap);
    }
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeout !== null) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
  }

  public createRoom(localInfo: PeerLoadoutInfo, pointsToWin: number): void {
    this.disconnect(false);
    const roomCode = generateRoomCode();
    this.localHello = { ...localInfo, pointsToWin };
    this.updateState({
      status: 'creating',
      role: 'host',
      roomCode,
      pointsToWin,
      peerInfo: null,
      message: 'Dang khoi tao phong dau...',
    });

    const peerId = `${ROOM_PREFIX}${roomCode}`;
    const peer = new Peer(peerId, { debug: 0 });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.updateState({
        status: 'waiting',
        message: 'Phong da san sang. Gui ma cho ban be de vao solo.',
      });
    });

    peer.on('connection', (incoming) => {
      if (this.peer !== peer) return;
      if (this.conn && this.conn.open) {
        incoming.close();
        return;
      }
      this.attachConnection(incoming);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const errType = (err as { type?: string }).type ?? 'unknown';
      const msg =
        errType === 'unavailable-id'
          ? 'Ma phong bi trung, vui long tao lai.'
          : 'Khong the ket noi may chu phong dau. Kiem tra mang.';
      this.updateState({ status: 'error', message: msg });
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      if (this.state.status === 'waiting') {
        this.updateState({ status: 'error', message: 'Mat ket noi may chu phong.' });
      }
    });
  }

  public joinRoom(roomCodeRaw: string, localInfo: PeerLoadoutInfo): void {
    const code = roomCodeRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      this.updateState({
        status: 'error',
        message: 'Ma phong khong hop le (can 6 ky tu).',
      });
      return;
    }

    this.disconnect(false);
    this.localHello = { ...localInfo };
    this.updateState({
      status: 'joining',
      role: 'guest',
      roomCode: code,
      peerInfo: null,
      message: `Dang ket noi vao phong ${code}...`,
    });

    const peer = new Peer({ debug: 0 });
    this.peer = peer;

    this.connectTimeout = window.setTimeout(() => {
      if (this.state.status === 'joining') {
        this.disconnect(false);
        this.updateState({
          status: 'error',
          message: `Khong tim thay phong ${code} hoac het thoi gian cho.`,
        });
      }
    }, 12000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(`${ROOM_PREFIX}${code}`, { reliable: true });
      this.attachConnection(conn);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      this.clearConnectTimeout();
      const errType = (err as { type?: string }).type ?? 'unknown';
      const msg =
        errType === 'peer-unavailable'
          ? `Ma phong ${code} khong ton tai hoac chu phong da dong.`
          : 'Loi ket noi vao phong. Vui long thu lai.';
      this.updateState({ status: 'error', message: msg });
    });
  }

  private attachConnection(conn: DataConnection): void {
    this.conn = conn;

    conn.on('open', () => {
      if (this.conn !== conn) return;
      this.clearConnectTimeout();
      this.updateState({
        status: 'connected',
        message: 'Da ket noi voi ban be. San sang thi dau!',
      });
      if (this.localHello) {
        this.send({ type: 'hello', payload: this.localHello });
      }
    });

    conn.on('data', (raw) => {
      if (this.conn !== conn || !raw || typeof raw !== 'object') return;
      const pkt = raw as PvpPacket;
      if (pkt.type === 'hello') {
        this.updateState({
          peerInfo: pkt.payload,
          pointsToWin:
            this.state.role === 'guest' ? pkt.payload.pointsToWin : this.state.pointsToWin,
          message: `Da ghep doi voi ${pkt.payload.displayName}.`,
        });
      }
      for (const cb of this.packetListeners) {
        cb(pkt);
      }
    });

    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.conn = null;
      this.clearConnectTimeout();
      for (const cb of this.packetListeners) {
        cb({ type: 'leave' });
      }
      if (this.state.role === 'host' && this.peer && !this.peer.destroyed) {
        this.updateState({
          status: 'waiting',
          peerInfo: null,
          message: 'Ban be da roi phong. Dang cho nguoi choi moi...',
        });
      } else {
        this.updateState({
          status: 'idle',
          role: null,
          roomCode: '',
          peerInfo: null,
          message: 'Da ngat ket noi khoi phong.',
        });
      }
    });

    conn.on('error', () => {
      if (this.conn !== conn) return;
      this.clearConnectTimeout();
      this.updateState({ status: 'error', message: 'Ket noi P2P bi gian doan.' });
    });
  }

  public send(packet: PvpPacket): void {
    if (this.conn && this.conn.open) {
      try {
        this.conn.send(packet);
      } catch {
        // Ignore transient send errors on closing channel
      }
    }
  }

  public disconnect(notifyPeer = true): void {
    this.clearConnectTimeout();
    if (notifyPeer && this.conn && this.conn.open) {
      this.send({ type: 'leave' });
    }
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // Ignore close errors
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore destroy errors
      }
      this.peer = null;
    }
    this.updateState({
      status: 'idle',
      role: null,
      roomCode: '',
      peerInfo: null,
      message: '',
    });
  }
}
