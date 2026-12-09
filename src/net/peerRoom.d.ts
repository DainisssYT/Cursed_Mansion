import type { InputKeys } from "./protocol.js";

export interface PeerRoomPlayer {
  id: string;
  role: "pending" | "explorer" | "entity";
  displayName: string;
  ready?: boolean;
}

export interface PeerRoomCallbacks {
  onStatus?: (status: string) => void;
  onError?: (error: Error) => void;
  onPlayerJoined?: (player: PeerRoomPlayer) => void;
  onPlayerLeft?: (playerId: string) => void;
  onPlayersChanged?: (players: PeerRoomPlayer[]) => void;
  onPlayerReady?: (player: PeerRoomPlayer) => void;
  onRoleChanged?: (role: "explorer" | "entity") => void;
  onReadyChanged?: (ready: boolean) => void;
  onStart?: () => void;
  onInput?: (input: {
    playerId: string;
    role: "pending" | "explorer" | "entity";
    sequence: number;
    keys: Required<InputKeys>;
  }) => void;
  onSnapshot?: (snapshot: Record<string, unknown>) => void;
}

export interface PeerRoomOptions {
  role?: "explorer" | "entity";
  displayName: string;
  callbacks?: PeerRoomCallbacks;
  peerFactory?: (id?: string) => Promise<unknown> | unknown;
}

export class PeerRoom {
  readonly roomCode: string;
  worldSeed: number;
  readonly isHost: boolean;
  readonly localPlayer: PeerRoomPlayer;

  static createHost(options: Omit<PeerRoomOptions, "role"> & { role: "explorer";
    codeFactory?: () => string;
    attempts?: number;
    worldSeed?: number;
  }): Promise<PeerRoom>;

  static join(options: PeerRoomOptions & { roomCode: string }): Promise<PeerRoom>;

  setCallbacks(callbacks?: PeerRoomCallbacks): void;
  getPlayers(): PeerRoomPlayer[];
  sendReady(ready?: boolean): boolean;
  assignEntity(playerId: string): boolean;
  startGame(): boolean;
  sendInput(keys: InputKeys): boolean;
  broadcastSnapshot(state: Record<string, unknown>): number;
  close(): void;
}
