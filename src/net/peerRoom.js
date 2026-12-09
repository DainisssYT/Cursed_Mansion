import {
  NETWORK_PROTOCOL_VERSION,
  assignAvailableRole,
  createInputMessage,
  createJoinMessage,
  createReadyMessage,
  createStartMessage,
  createRoleAssignmentMessage,
  isValidRoleAssignmentMessage,
  isValidReadyMessage,
  isValidStartMessage,
  createRoleFilteredSnapshot,
  generateRoomCode,
  isValidInputMessage,
  isValidJoinMessage,
  normalizeRoomCode,
  roomPeerId
} from "./protocol.js";

const HANDSHAKE_TIMEOUT_MS = 12_000;
const DEFAULT_ROOM_ATTEMPTS = 8;

async function defaultPeerFactory(id) {
  const { Peer } = await import("peerjs");
  return new Peer(id, { debug: 0 });
}

function waitForOpen(target) {
  if (target.open) return Promise.resolve(target);
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      target.off?.("open", handleOpen);
      target.off?.("error", handleError);
      target.off?.("close", handleClose);
      clearTimeout(timer);
    };
    const handleOpen = () => {
      cleanup();
      resolve(target);
    };
    const handleError = (error) => {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    const handleClose = () => {
      cleanup();
      reject(new Error("The peer connection closed before it opened."));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out while connecting to the PeerJS signaling server."));
    }, HANDSHAKE_TIMEOUT_MS);
    target.once("open", handleOpen);
    target.once("error", handleError);
    target.once("close", handleClose);
  });
}

function waitForHandshakeMessage(connection) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      connection.off?.("data", handleData);
      connection.off?.("error", handleError);
      connection.off?.("close", handleClose);
      clearTimeout(timer);
    };
    const handleData = (message) => {
      if (!message || typeof message !== "object") return;
      if (message.type !== "welcome" && message.type !== "reject") return;
      cleanup();
      resolve(message);
    };
    const handleError = (error) => {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    const handleClose = () => {
      cleanup();
      reject(new Error("The host closed the connection before accepting the join request."));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("The host did not respond to the join request."));
    }, HANDSHAKE_TIMEOUT_MS);
    connection.on("data", handleData);
    connection.once("error", handleError);
    connection.once("close", handleClose);
  });
}

function isUnavailableIdError(error) {
  return error?.type === "unavailable-id";
}

export class PeerRoom {
  constructor(peer, options) {
    this.peer = peer;
    this.roomCode = options.roomCode;
    this.worldSeed = Number.isSafeInteger(options.worldSeed) ? options.worldSeed >>> 0 : 0;
    this.isHost = options.isHost;
    this.localPlayer = options.localPlayer;
    this.callbacks = options.callbacks ?? {};
    this.peerConnections = new Map();
    this.players = new Map([[this.localPlayer.id, this.localPlayer]]);
    this.started = false;
    this.connection = options.connection ?? null;
    this.inputSequence = 0;
    this.closed = false;
  }

  static async createHost({
    role,
    displayName,
    peerFactory = defaultPeerFactory,
    codeFactory = generateRoomCode,
    attempts = DEFAULT_ROOM_ATTEMPTS,
    callbacks = {},
    worldSeed = Math.floor(Math.random() * 0xffffffff)
  }) {
    if (role !== "explorer") {
      throw new Error("The host must be an Explorer in the current host-authoritative architecture.");
    }

    let lastError = null;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const roomCode = normalizeRoomCode(codeFactory());
      if (!roomCode) throw new Error("The room-code generator returned an invalid code.");
      let peer = null;
      try {
        peer = await peerFactory(roomPeerId(roomCode));
        await waitForOpen(peer);
        const localPlayer = {
          id: peer.id,
          role,
          displayName: String(displayName || "Host").trim().slice(0, 20) || "Host"
        };
        const room = new PeerRoom(peer, {
          roomCode,
          worldSeed: Number.isSafeInteger(worldSeed) ? worldSeed >>> 0 : 0,
          isHost: true,
          localPlayer,
          callbacks
        });
        peer.on("connection", (connection) => room.acceptConnection(connection));
        peer.on("error", (error) => callbacks.onError?.(error));
        peer.on("disconnected", () => callbacks.onStatus?.("disconnected"));
        callbacks.onStatus?.("host-ready");
        return room;
      } catch (error) {
        lastError = error;
        peer?.destroy?.();
        if (!isUnavailableIdError(error)) throw error;
      }
    }

    throw new Error(
      "Could not reserve a unique room code. Please try creating the room again." +
      (lastError?.message ? " " + lastError.message : "")
    );
  }

  static async join({
    roomCode,
    role,
    displayName,
    peerFactory = defaultPeerFactory,
    callbacks = {}
  }) {
    const code = normalizeRoomCode(roomCode);
    if (!code) throw new Error("Enter a valid four-letter room code.");
    // The requested role is intentionally ignored. The host owns role
    // selection and initially places every joining client in a pending seat.
    const peer = await peerFactory();
    let connection = null;
    try {
      await waitForOpen(peer);
      connection = peer.connect(roomPeerId(code), { reliable: true });
      await waitForOpen(connection);
      const handshakePromise = waitForHandshakeMessage(connection);
      connection.send(createJoinMessage(displayName));

      const handshake = await handshakePromise;
      if (handshake.type === "reject") {
        throw new Error(typeof handshake.reason === "string" ? handshake.reason : "The host rejected the join request.");
      }
      if (
        handshake.version !== NETWORK_PROTOCOL_VERSION ||
        typeof handshake.playerId !== "string" ||
        (handshake.role !== "pending" && handshake.role !== "explorer" && handshake.role !== "entity")
      ) {
        throw new Error("The host sent an invalid welcome message.");
      }

      const localPlayer = {
        id: handshake.playerId,
        role: handshake.role,
        displayName: typeof handshake.displayName === "string" ? handshake.displayName : String(displayName || "Player")
      };
      const room = new PeerRoom(peer, {
        roomCode: code,
        worldSeed: Number.isSafeInteger(handshake.worldSeed) ? handshake.worldSeed >>> 0 : 0,
        isHost: false,
        localPlayer,
        connection,
        callbacks
      });
      room.listenForHostMessages(connection);
      peer.on("error", (error) => callbacks.onError?.(error));
      peer.on("disconnected", () => callbacks.onStatus?.("disconnected"));
      connection.on("close", () => callbacks.onStatus?.("connection-lost"));
      callbacks.onStatus?.("joined");
      return room;
    } catch (error) {
      connection?.close?.();
      peer.destroy?.();
      throw error;
    }
  }

  setCallbacks(callbacks = {}) {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  getPlayers() {
    return [...this.players.values()].map((player) => ({ ...player }));
  }

  acceptConnection(connection) {
    if (!this.isHost || this.closed) {
      connection.close();
      return;
    }

    let acceptedPlayer = null;
    let lastInputSequence = -1;

    connection.on("data", (message) => {
      if (!acceptedPlayer) {
        if (!isValidJoinMessage(message)) {
          connection.send({
            version: NETWORK_PROTOCOL_VERSION,
            type: "reject",
            reason: "Invalid join request."
          });
          connection.close();
          return;
        }

        const role = assignAvailableRole(this.getPlayers(), "pending");
        if (!role) {
          connection.send({
            version: NETWORK_PROTOCOL_VERSION,
            type: "reject",
            reason: "This room already has the maximum number of players."
          });
          connection.close();
          return;
        }

        if (this.started) {
          connection.send({ version: NETWORK_PROTOCOL_VERSION, type: "reject", reason: "This expedition has already started." });
          connection.close();
          return;
        }
        const roleAfterHostSelection = [...this.players.values()].some((player) => player.role === "entity")
          ? "explorer"
          : role;
        acceptedPlayer = {
          id: connection.peer,
          role: roleAfterHostSelection,
          displayName: message.displayName,
          ready: false
        };
        this.players.set(acceptedPlayer.id, acceptedPlayer);
        this.peerConnections.set(acceptedPlayer.id, connection);
        connection.send({
          version: NETWORK_PROTOCOL_VERSION,
          type: "welcome",
          playerId: acceptedPlayer.id,
          role: acceptedPlayer.role,
          displayName: acceptedPlayer.displayName,
          roomCode: this.roomCode,
          worldSeed: this.worldSeed
        });
        this.callbacks.onPlayerJoined?.({ ...acceptedPlayer });
        this.callbacks.onPlayersChanged?.(this.getPlayers());
        return;
      }

      if (isValidReadyMessage(message)) {
        acceptedPlayer.ready = message.ready;
        this.callbacks.onPlayerReady?.({ ...acceptedPlayer });
        this.callbacks.onPlayersChanged?.(this.getPlayers());
        return;
      }
      if (!isValidInputMessage(message) || message.sequence <= lastInputSequence) return;
      lastInputSequence = message.sequence;
      this.callbacks.onInput?.({
        playerId: acceptedPlayer.id,
        role: acceptedPlayer.role,
        sequence: message.sequence,
        keys: { ...message.keys }
      });
    });

    connection.on("close", () => {
      if (!acceptedPlayer) return;
      this.peerConnections.delete(acceptedPlayer.id);
      this.players.delete(acceptedPlayer.id);
      this.callbacks.onPlayerLeft?.(acceptedPlayer.id);
      this.callbacks.onPlayersChanged?.(this.getPlayers());
    });
    connection.on("error", (error) => this.callbacks.onError?.(error));
  }

  listenForHostMessages(connection) {
    connection.on("data", (message) => {
      if (isValidRoleAssignmentMessage(message)) {
        this.localPlayer.role = message.role;
        this.callbacks.onRoleChanged?.(message.role);
        this.callbacks.onPlayersChanged?.(this.getPlayers());
        return;
      }
      if (isValidStartMessage(message)) {
        if (this.started) return;
        this.started = true;
        this.callbacks.onStart?.();
        return;
      }
      if (
        message &&
        typeof message === "object" &&
        message.version === NETWORK_PROTOCOL_VERSION &&
        message.type === "snapshot"
      ) {
        this.callbacks.onSnapshot?.(message);
      }
    });
  }

  sendReady(ready = true) {
    if (this.isHost || this.closed || !this.connection?.open) return false;
    this.localPlayer.ready = ready === true;
    this.connection.send(createReadyMessage(ready));
    this.callbacks.onReadyChanged?.(this.localPlayer.ready);
    return true;
  }

  assignEntity(playerId) {
    if (!this.isHost || this.closed || this.started || typeof playerId !== "string") return false;
    const selected = this.players.get(playerId);
    if (!selected || playerId === this.localPlayer.id) return false;

    for (const [id, player] of this.players) {
      if (id === this.localPlayer.id) continue;
      player.role = id === playerId ? "entity" : "explorer";
      const connection = this.peerConnections.get(id);
      const message = createRoleAssignmentMessage(player.role);
      if (connection?.open && message) connection.send(message);
    }
    this.callbacks.onPlayersChanged?.(this.getPlayers());
    return true;
  }

  startGame() {
    if (!this.isHost || this.closed || this.started) return false;
    const players = [...this.players.values()];
    const guests = players.filter((player) => player.id !== this.localPlayer.id);
    const entityCount = players.filter((player) => player.role === "entity").length;
    const explorerCount = players.filter((player) => player.role === "explorer").length;
    if (guests.length === 0 || entityCount !== 1 || explorerCount > 3 ||
        guests.some((player) => player.role === "pending" || player.ready !== true)) return false;

    this.started = true;
    const message = createStartMessage();
    for (const connection of this.peerConnections.values()) {
      if (connection.open) connection.send(message);
    }
    return true;
  }

  sendInput(keys) {
    if (this.isHost || this.closed || !this.connection?.open) return false;
    const message = createInputMessage(this.inputSequence, keys);
    if (!message) return false;
    this.inputSequence += 1;
    this.connection.send(message);
    return true;
  }

  broadcastSnapshot(state) {
    if (!this.isHost || this.closed) return 0;
    let sent = 0;
    for (const [playerId, connection] of this.peerConnections) {
      const player = this.players.get(playerId);
      if (!player || !connection.open) continue;
      const snapshot = createRoleFilteredSnapshot(state, player.role);
      if (!snapshot) continue;
      connection.send(snapshot);
      sent += 1;
    }
    return sent;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const connection of this.peerConnections.values()) connection.close();
    this.peerConnections.clear();
    this.connection?.close?.();
    this.players.clear();
    this.peer.destroy?.();
    this.callbacks.onStatus?.("closed");
  }
}
