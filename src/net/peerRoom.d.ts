import type { InputKeys } from "./protocol.js";

export interface PeerRoomPlayer {
  id: string;
  role: "explorer" | "entity";
  displayName: string;
}

export interface PeerRoomCallbacks {
  onStatus?: (status: string) => void;
  onError?: (error: Error) => void;
  onPlayerJoined?: (player: PeerRoomPlayer) => void;
  onPlayerLeft?: (playerId: string) => void;
  onPlayersChanged?: (players: PeerRoomPlayer[]) => void;
  onInput?: (input: {
    playerId: string;
    role: "explorer" | "entity";
    sequence: number;
    keys: Required<InputKeys>;
  }) => void;
  onAbility?: (ability: {
    playerId: string;
    role: "explorer" | "entity";
    sequence: number;
    ability: "barricade";
    target: { x: number; y: number };
  }) => void;
  onSnapshot?: (snapshot: Record<string, unknown>) => void;
}

export interface PeerRoomOptions {
  role: "explorer" | "entity";
  displayName: string;
  callbacks?: PeerRoomCallbacks;
  peerFactory?: (id?: string) => Promise<unknown> | unknown;
}

export class PeerRoom {
  readonly roomCode: string;
  readonly isHost: boolean;
  readonly localPlayer: PeerRoomPlayer;

  static createHost(options: PeerRoomOptions & {
    codeFactory?: () => string;
    attempts?: number;
  }): Promise<PeerRoom>;

  static join(options: PeerRoomOptions & { roomCode: string }): Promise<PeerRoom>;

  setCallbacks(callbacks?: PeerRoomCallbacks): void;
  getPlayers(): PeerRoomPlayer[];
  sendInput(keys: InputKeys): boolean;
  sendAbility(ability: "barricade", target: { x: number; y: number }): boolean;
  broadcastSnapshot(state: Record<string, unknown>): number;
  close(): void;
}
