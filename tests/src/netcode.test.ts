import { describe, expect, test } from "vitest";
import { InterpClock } from "../../client/src/interpClock";
import { Config } from "../../server/src/config";
import { Game } from "../../server/src/game/game";
import { LagCompensation, PositionHistory } from "../../server/src/game/lagCompensation";
import type { Player } from "../../server/src/game/objects/player";
import {
    createSelfSignedCert,
    derPositiveInteger,
} from "../../server/src/net/selfSignedCert";
import {
    loadWebTransportLib,
    parsePeerAddress,
    WebTransportGameServer,
    type WebTransportHandlers,
} from "../../server/src/net/webTransportServer";
import type { ServerLogger } from "../../server/src/utils/logger";
import { GameConfig, TeamMode } from "../../shared/gameConfig";
import * as net from "../../shared/net/net";
import {
    copyContinuousInput,
    DatagramType,
    decodeFastState,
    decodeInputDatagram,
    decodePing,
    encodeFastState,
    encodeFrame,
    encodeInputDatagram,
    encodePing,
    FrameReader,
    MaxDatagramSize,
    NetPingKind,
    readDatagramType,
    seq16Diff,
    seq32Diff,
} from "../../shared/net/netcode";
import { ObjectType } from "../../shared/net/objectSerializeFns";
import { PredictionFireMode } from "../../shared/net/updateMsg";
import { v2 } from "../../shared/utils/v2";
import { createGame } from "./gameTestHelpers";

describe("sequence helpers", () => {
    test("16 bit wrap", () => {
        expect(seq16Diff(5, 3)).toBe(2);
        expect(seq16Diff(3, 5)).toBe(-2);
        expect(seq16Diff(1, 0xffff)).toBe(2);
        expect(seq16Diff(0xffff, 1)).toBe(-2);
        expect(seq16Diff(7, 7)).toBe(0);
    });

    test("32 bit wrap", () => {
        expect(seq32Diff(10, 0xfffffff0)).toBe(26);
        expect(seq32Diff(0xfffffff0, 10)).toBe(-26);
        expect(seq32Diff(1000, 970)).toBe(30);
    });
});

describe("reliable stream framing", () => {
    test("frames survive arbitrary chunking", () => {
        const payloads = [
            new Uint8Array([1, 2, 3]),
            new Uint8Array(0),
            new Uint8Array(3000).fill(9),
        ];
        const bytes = new Uint8Array(payloads.reduce((n, p) => n + p.byteLength + 4, 0));
        let off = 0;
        for (const p of payloads) {
            const f = encodeFrame(p);
            bytes.set(f, off);
            off += f.byteLength;
        }
        for (const chunkSize of [1, 2, 3, 5, 7, 64, 4096]) {
            const reader = new FrameReader(1 << 20);
            const out: Uint8Array[] = [];
            for (let i = 0; i < bytes.byteLength; i += chunkSize) {
                out.push(...reader.push(bytes.subarray(i, i + chunkSize)));
            }
            expect(out.map((f) => [...f])).toEqual(payloads.map((p) => [...p]));
            expect(reader.bufferedBytes).toBe(0);
        }
    });

    test("oversized frames are rejected", () => {
        const reader = new FrameReader(1024);
        expect(() => reader.push(encodeFrame(new Uint8Array(1025)))).toThrow();
    });
});

describe("datagrams", () => {
    test("input datagram keeps continuous fields and drops discrete ones", () => {
        const msg = new net.InputMsg();
        msg.seq = 42;
        msg.moveUp = true;
        msg.moveLeft = true;
        msg.shootStart = true;
        msg.shootHold = true;
        msg.toMouseDir = v2.normalize(v2.create(0.3, -0.7));
        msg.toMouseLen = 33;
        msg.addInput(3);
        msg.useItem = "bandage";
        msg.inputId = 65000;

        const data = encodeInputDatagram(msg);
        expect(readDatagramType(data)).toBe(DatagramType.Input);
        expect(data.byteLength).toBeLessThan(32);
        const out = decodeInputDatagram(data);
        expect(out.seq).toBe(42);
        expect(out.moveUp).toBe(true);
        expect(out.moveLeft).toBe(true);
        expect(out.moveDown).toBe(false);
        expect(out.inputId).toBe(65000);
        expect(out.toMouseDir.x).toBeCloseTo(msg.toMouseDir.x, 2);
        expect(out.toMouseDir.y).toBeCloseTo(msg.toMouseDir.y, 2);
        // never carried unreliably
        expect(out.shootStart).toBe(false);
        expect(out.shootHold).toBe(false);
        expect(out.inputs).toEqual([]);
        expect(out.useItem).toBe("");
    });

    test("fast state round trip uses the update quantization", () => {
        const players = Array.from({ length: 10 }, (_, i) => ({
            id: 100 + i,
            pos: v2.create(10.123 + i * 37.7, 900.4 - i * 11.1),
            dir: v2.normalize(v2.create(Math.cos(i), Math.sin(i))),
        }));
        const data = encodeFastState({
            seq: 65535,
            serverTime: 0xfffffff0,
            ack: 200,
            activeId: 100,
            activePos: players[0].pos,
            activeLayer: 1,
            prediction: {
                inputId: 1234,
                moveAge: 0.05,
                speed: 12,
                shootSpeed: 9,
                waterSpeed: 8,
                waterShootSpeed: 6,
                itemSpeed: 7,
                waterItemSpeed: 5,
                usingItem: false,
                itemTimeLeft: 0,
                actionBusy: false,
                slowdownLeft: 0,
                tickInterval: 0.01,
                treeClimbing: false,
                gun: {
                    mode: PredictionFireMode.Auto,
                    cooldown: 0.1,
                    fireCooldown: 0.09,
                    slowdownTime: 0.2,
                    burstCount: 1,
                    burstDelay: 0,
                    bursts: [],
                    ammo: 30,
                    buffered: false,
                },
            },
            players,
        });
        expect(data.byteLength).toBeLessThanOrEqual(MaxDatagramSize);
        const out = decodeFastState(data);
        expect(out.seq).toBe(65535);
        expect(out.serverTime).toBe(0xfffffff0);
        expect(out.ack).toBe(200);
        expect(out.activeLayer).toBe(1);
        expect(out.prediction?.inputId).toBe(1234);
        expect(out.prediction?.gun?.ammo).toBe(30);
        expect(out.players.length).toBe(10);

        // identical to what a player part update would carry
        const s = new net.BitStream(new ArrayBuffer(64));
        s.writeMapPos(players[3].pos);
        s.writeUnitVec(players[3].dir, 8);
        s.index = 0;
        const pos = s.readMapPos();
        const dir = s.readUnitVec(8);
        expect(out.players[3]).toEqual({ id: 103, pos, dir });
    });

    test("fast state is capped to one datagram", () => {
        const players = Array.from({ length: 400 }, (_, i) => ({
            id: i,
            pos: v2.create(i, i),
            dir: v2.create(1, 0),
        }));
        const data = encodeFastState({
            seq: 1,
            serverTime: 1,
            ack: 0,
            activeId: 0,
            activePos: null,
            activeLayer: 0,
            prediction: null,
            players,
        });
        expect(data.byteLength).toBeLessThanOrEqual(MaxDatagramSize);
        const out = decodeFastState(data);
        expect(out.players.length).toBeGreaterThan(100);
        expect(out.players[0].id).toBe(0);
    });

    test("ping", () => {
        const p = encodePing(DatagramType.Ping, NetPingKind.ServerRequest, 0xdeadbeef);
        expect(decodePing(p)).toEqual({
            kind: NetPingKind.ServerRequest,
            stamp: 0xdeadbeef,
        });
        expect(decodePing(new Uint8Array(5))).toBe(null);
    });
});

const wtLib = await loadWebTransportLib().catch(() => undefined);

describe.skipIf(!wtLib)("webtransport server", () => {
    test("joins are checked with the client address and rejections are answered", async () => {
        const port = 20000 + Math.floor(Math.random() * 20000);
        const checkedIps: string[] = [];
        const openedIps: string[] = [];
        const handlers: WebTransportHandlers = {
            checkJoin: (ip, query) => {
                checkedIps.push(ip);
                const gameId = new URLSearchParams(query).get("gameId") ?? "";
                return Promise.resolve(
                    gameId === "good"
                        ? { ok: true, gameId, ip, disconnectReason: "" }
                        : { ok: false, status: 403 },
                );
            },
            isMsgRateLimited: () => false,
            onOpen: (conn) => openedIps.push(conn.ip),
            onMsg: () => {},
            onDatagram: () => {},
            onDrain: () => {},
            onClose: () => {},
        };
        const silent = { info() {}, warn() {}, error() {} } as unknown as ServerLogger;
        const server = new WebTransportGameServer(
            {
                enabled: true,
                host: "127.0.0.1",
                port,
                selfSigned: true,
                rolloutPercent: 100,
            },
            true,
            undefined,
            handlers,
            silent,
        );
        expect(await server.start()).toBe(true);
        const hash = server.info!.certHashes![0];
        const connect = (gameId: string) => {
            const client = new wtLib!.WebTransport(
                `https://127.0.0.1:${port}/play?gameId=${gameId}`,
                {
                    serverCertificateHashes: [
                        { algorithm: "sha-256", value: Buffer.from(hash, "hex") },
                    ],
                },
            );
            client.closed.catch(() => {});
            return client;
        };

        try {
            const start = performance.now();
            const rejected = connect("bad");
            await expect(rejected.ready).rejects.toBeDefined();
            expect(performance.now() - start).toBeLessThan(3000);

            const accepted = connect("good");
            await accepted.ready;
            const stream = await accepted.createBidirectionalStream();
            const writer = stream.writable.getWriter();
            await writer.write(encodeFrame(new Uint8Array([1])));
            for (let i = 0; i < 100 && !openedIps.length; i++) {
                await new Promise((resolve) => setTimeout(resolve, 20));
            }
            expect(checkedIps).toEqual(["127.0.0.1", "127.0.0.1"]);
            expect(openedIps).toEqual(["127.0.0.1"]);
            accepted.close();
        } finally {
            server.stop();
        }
    }, 20000);
});

describe("helpers", () => {
    test("peer address parsing", () => {
        expect(parsePeerAddress("1.2.3.4:5678")).toBe("1.2.3.4");
        expect(parsePeerAddress("[::1]:5678")).toBe("::1");
        expect(parsePeerAddress("::ffff:10.0.0.1:443")).toBe("10.0.0.1");
    });

    test("self signed certificate is short lived ECDSA", async () => {
        const { X509Certificate } = await import("node:crypto");
        const cert = createSelfSignedCert(["localhost", "127.0.0.1"]);
        const x509 = new X509Certificate(cert.cert);
        expect(x509.publicKey.asymmetricKeyType).toBe("ec");
        const days =
            (new Date(x509.validTo).getTime() - new Date(x509.validFrom).getTime()) /
            86400000;
        expect(days).toBeLessThanOrEqual(14);
        expect(x509.checkHost("localhost")).toBe("localhost");
        expect(x509.checkIP("127.0.0.1")).toBe("127.0.0.1");
        expect(cert.hash).toMatch(/^[0-9a-f]{64}$/);
    });

    test("certificate serial numbers use minimal DER integers", () => {
        const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
        expect(hex(derPositiveInteger(Uint8Array.from([0x00, 0x01, 0x02])))).toBe(
            "02020102",
        );
        expect(hex(derPositiveInteger(Uint8Array.from([0x00, 0x00, 0x80])))).toBe(
            "02020080",
        );
        expect(hex(derPositiveInteger(Uint8Array.from([0x80, 0x01])))).toBe("0203008001");
        expect(hex(derPositiveInteger(Uint8Array.from([0x00])))).toBe("020100");
    });

    test("interp clock rejects duplicate and outdated snapshots", () => {
        const clock = new InterpClock();
        expect(clock.onSnapshot(1000, 0)).toBe(true);
        expect(clock.onSnapshot(1030, 30)).toBe(true);
        // same tick from the other channel, and a late one
        expect(clock.onSnapshot(1030, 35)).toBe(false);
        expect(clock.onSnapshot(1000, 40)).toBe(false);
        expect(clock.compare(1060)).toBeGreaterThan(0);
        expect(clock.compare(1030)).toBe(0);
        expect(clock.compare(1000)).toBeLessThan(0);
        // wraps around
        const wrap = new InterpClock();
        expect(wrap.onSnapshot(0xffffffe0, 0)).toBe(true);
        expect(wrap.onSnapshot(0x10, 48)).toBe(true);
        expect(wrap.onSnapshot(0xfffffff0, 50)).toBe(false);
        // a big jump back is a server reset, not a late packet
        const reset = new InterpClock();
        expect(reset.onSnapshot(100000, 0)).toBe(true);
        expect(reset.onSnapshot(99000, 10)).toBe(false);
        expect(reset.onSnapshot(5, 20)).toBe(true);
    });
});

async function createCapturingGame() {
    Config.logging.logDate = false;
    Config.logging.debugLogs = false;
    Config.logging.infoLogs = false;
    Config.logging.warnLogs = true;
    Config.logging.errorLogs = true;
    if (Config.webhooks) Config.webhooks.mapGeneration = "";

    const sent = new Map<string, Uint8Array[]>();
    const datagrams = new Map<string, Uint8Array[]>();
    const game = new Game(
        "netcode-test",
        { mapName: "main", teamMode: TeamMode.Solo },
        (id, data) => {
            if (!sent.has(id)) sent.set(id, []);
            sent.get(id)!.push(data.slice());
        },
        () => {},
        () => {},
    );
    game.sendSocketDatagram = (id, data) => {
        if (!datagrams.has(id)) datagrams.set(id, []);
        datagrams.get(id)!.push(data.slice());
    };
    await game.init();
    return { game, sent, datagrams };
}

/** Client side mirror of the delta state, enough to detect desyncs. */
class MiniClient {
    objects = new Map<number, ObjectType>();
    errors: string[] = [];
    updates = 0;

    m_getTypeById(id: number) {
        const type = this.objects.get(id);
        if (type === undefined) {
            throw new Error(`part update for unknown object ${id}`);
        }
        return type;
    }

    receive(buf: Uint8Array) {
        const stream = new net.MsgStream(buf.slice().buffer);
        while (true) {
            const type = stream.deserializeMsgType();
            if (type === net.MsgType.None) break;
            const s = stream.getStream();
            if (type === net.MsgType.Update) {
                const msg = new net.UpdateMsg();
                try {
                    msg.deserialize(s, this);
                } catch (err) {
                    this.errors.push(String(err));
                    return;
                }
                this.updates++;
                for (const id of msg.delObjIds) this.objects.delete(id);
                for (const obj of msg.fullObjects) this.objects.set(obj.__id, obj.__type);
            } else {
                const factory = messageFactories[type as net.MsgType];
                if (!factory) return;
                factory().deserialize(s);
            }
            stream.stream.readAlignToNextByte();
        }
    }
}

const messageFactories: Partial<
    Record<net.MsgType, () => { deserialize(s: net.BitStream): void }>
> = {
    [net.MsgType.Joined]: () => new net.JoinedMsg(),
    [net.MsgType.Map]: () => new net.MapMsg(),
    [net.MsgType.AliveCounts]: () => new net.AliveCountsMsg(),
    [net.MsgType.Leaderboard]: () => new net.LeaderboardMsg(),
    [net.MsgType.Kill]: () => new net.KillMsg(),
    [net.MsgType.Pickup]: () => new net.PickupMsg(),
};

function deliver(sent: Map<string, Uint8Array[]>, player: Player, client: MiniClient) {
    const list = sent.get(player.socketId) ?? [];
    for (const buf of list) client.receive(buf);
    list.length = 0;
}

function tick(game: Game, seconds = 0.03) {
    game.update(seconds);
    game.netSync();
}

describe("server input handling", () => {
    test("datagram input is deduplicated and never carries shooting", async () => {
        const { game } = await createCapturingGame();
        const player = game.playerBarn.addTestPlayer({});
        tick(game);

        const datagram = (id: number, up: boolean) => {
            const msg = new net.InputMsg();
            msg.inputId = id;
            msg.moveUp = up;
            msg.shootStart = true;
            msg.shootHold = true;
            return decodeInputDatagram(encodeInputDatagram(msg));
        };

        // before any reliable input datagrams are ignored
        player.handleInputDatagram(datagram(5, true));
        expect(player.moveUp).toBe(false);

        const reliable = new net.InputMsg();
        reliable.inputId = 10;
        player.handleReliableInput(reliable);
        expect(player.predictInputId).toBe(10);

        // older / duplicate datagram: ignored
        player.handleInputDatagram(datagram(9, true));
        player.handleInputDatagram(datagram(10, true));
        expect(player.moveUp).toBe(false);

        // newer datagram: movement applied, shooting not
        player.handleInputDatagram(datagram(11, true));
        expect(player.moveUp).toBe(true);
        expect(player.predictInputId).toBe(11);
        expect(player.shootHold).toBe(false);
        expect(player.shootStart).toBe(false);

        // late reliable copy of an older input that also pressed shoot: the shot
        // is applied, the newer movement state is kept
        const lateShot = new net.InputMsg();
        lateShot.inputId = 11;
        lateShot.moveUp = false;
        lateShot.moveDown = true;
        lateShot.shootStart = true;
        lateShot.shootHold = true;
        player.handleReliableInput(lateShot);
        expect(player.shootStart).toBe(true);
        expect(player.shootHold).toBe(true);
        expect(player.moveUp).toBe(false);
        expect(player.moveDown).toBe(true);

        const older = new net.InputMsg();
        older.inputId = 8;
        older.moveLeft = true;
        older.shootHold = false;
        player.handleReliableInput(older);
        // continuous part ignored (older than 11), discrete part applied
        expect(player.moveLeft).toBe(false);
        expect(player.moveDown).toBe(true);
        expect(player.shootHold).toBe(false);
        expect(player.predictInputId).toBe(11);
    });

    test("copyContinuousInput only touches continuous fields", () => {
        const dst = new net.InputMsg();
        dst.shootStart = true;
        dst.inputs = [4];
        dst.useItem = "soda";
        const src = new net.InputMsg();
        src.moveRight = true;
        src.toMouseLen = 12;
        copyContinuousInput(dst, src);
        expect(dst.moveRight).toBe(true);
        expect(dst.toMouseLen).toBe(12);
        expect(dst.shootStart).toBe(true);
        expect(dst.inputs).toEqual([4]);
        expect(dst.useItem).toBe("soda");
    });
});

describe("congestion skip and resync", () => {
    test("no permanent desync after skipped updates", async () => {
        const { game, sent } = await createCapturingGame();
        const center = v2.create(game.map.width / 2, game.map.height / 2);
        const watcher = game.playerBarn.addTestPlayer({ pos: center });
        const mover = game.playerBarn.addTestPlayer({
            pos: v2.add(center, v2.create(5, 0)),
        });
        const client = new MiniClient();

        for (let i = 0; i < 5; i++) tick(game);
        deliver(sent, watcher, client);
        expect(client.errors).toEqual([]);
        expect(client.updates).toBeGreaterThan(0);

        // congestion: updates for the watcher are paused
        watcher.setNetCongested(true);
        const updatesBefore = client.updates;

        const loots: number[] = [];
        for (let i = 0; i < 6; i++) {
            game.lootBarn.addLoot("bandage", v2.add(center, v2.create(2 + i, 3)), 0, 1);
        }
        tick(game);
        // objects the client never heard about get destroyed again, freeing ids
        for (const loot of game.lootBarn.loots.slice(-6)) {
            loots.push(loot.__id);
        }
        for (const loot of game.lootBarn.loots.slice(-3)) loot.destroy();
        mover.pos = v2.add(mover.pos, v2.create(3, 3));
        mover.setPartDirty();
        tick(game);
        // a new player joins and another object appears, possibly reusing ids
        const joiner = game.playerBarn.addTestPlayer({
            pos: v2.add(center, v2.create(-4, 0)),
        });
        game.lootBarn.addLoot("soda", v2.add(center, v2.create(1, -3)), 0, 1);
        for (let i = 0; i < 4; i++) tick(game);

        deliver(sent, watcher, client);
        // nothing delta encoded reached the client while congested
        expect(client.updates).toBe(updatesBefore);

        // congestion clears: one resync brings the client to the exact server view
        watcher.setNetCongested(false);
        tick(game);
        deliver(sent, watcher, client);
        expect(client.errors).toEqual([]);
        expect(client.updates).toBe(updatesBefore + 1);

        const serverView = new Map<number, ObjectType>();
        for (const obj of watcher.visibleObjects) serverView.set(obj.__id, obj.__type);
        expect(new Map([...client.objects].sort())).toEqual(
            new Map([...serverView].sort()),
        );
        expect(client.objects.get(joiner.__id)).toBe(ObjectType.Player);

        // and keeps up with normal deltas afterwards
        for (let i = 0; i < 5; i++) tick(game);
        deliver(sent, watcher, client);
        expect(client.errors).toEqual([]);
        const after = new Map<number, ObjectType>();
        for (const obj of watcher.visibleObjects) after.set(obj.__id, obj.__type);
        expect(new Map([...client.objects].sort())).toEqual(new Map([...after].sort()));
    });

    test("fast state datagrams keep flowing while congested", async () => {
        const { game, datagrams } = await createCapturingGame();
        const center = v2.create(game.map.width / 2, game.map.height / 2);
        const a = game.playerBarn.addTestPlayer({ pos: center });
        game.playerBarn.addTestPlayer({ pos: v2.add(center, v2.create(3, 0)) });
        game.netSockets.set(a.socketId, { transport: "webtransport", datagrams: true });

        tick(game);
        a.setNetCongested(true);
        tick(game);
        tick(game);
        const list = datagrams.get(a.socketId) ?? [];
        expect(list.length).toBe(3);
        const state = decodeFastState(list[2]);
        expect(state.activeId).toBe(a.__id);
        expect(state.players.length).toBe(2);
        expect(state.seq).toBe(3);
    });
});

describe("lag compensation", () => {
    function withLagComp<T>(enabled: boolean, fn: () => T): T {
        const cfg = Config.netcode.lagCompensation;
        const prev = cfg.enabled;
        cfg.enabled = enabled;
        try {
            return fn();
        } finally {
            cfg.enabled = prev;
        }
    }

    async function withLagCompAsync<T>(enabled: boolean, fn: () => Promise<T>) {
        const cfg = Config.netcode.lagCompensation;
        const prev = cfg.enabled;
        cfg.enabled = enabled;
        try {
            return await fn();
        } finally {
            cfg.enabled = prev;
        }
    }

    test("position history interpolates, clamps and forgets teleports", () => {
        const h = new PositionHistory();
        expect(h.sample(0)).toBeUndefined();
        h.record(0, v2.create(0, 0));
        h.record(10, v2.create(1, 0));
        h.record(20, v2.create(2, 0));
        expect(h.sample(15)).toEqual(v2.create(1.5, 0));
        expect(h.sample(100)).toEqual(v2.create(2, 0));
        expect(h.sample(-50)).toEqual(v2.create(0, 0));
        // a teleport drops the history so nothing is interpolated across it
        h.record(30, v2.create(50, 0));
        expect(h.length).toBe(1);
        expect(h.sample(5)).toEqual(v2.create(50, 0));
        // ring buffer keeps the newest samples
        for (let i = 0; i < 200; i++) {
            h.record(100 + i * 10, v2.create(50 + i * 0.1, 0));
        }
        expect(h.length).toBe(64);
        expect(h.sample(100 + 199 * 10)!.x).toBeCloseTo(69.9);
        expect(h.sample(100 + 190 * 10 + 5)!.x).toBeCloseTo(69.05);
        expect(h.sample(0)!.x).toBeCloseTo(50 + 136 * 0.1);
    });

    test("rewind comes from the server measured rtt and is capped", () => {
        const lc = new LagCompensation();
        const shooter = { netRttMs: 60 } as Player;
        const interp = 1000 / Config.netSyncTps;
        expect(withLagComp(false, () => lc.rewindMsFor(shooter))).toBe(0);
        withLagComp(true, () => {
            expect(lc.rewindMsFor(shooter)).toBeCloseTo(60 + interp);
            expect(lc.rewindMsFor({ netRttMs: 500 } as Player)).toBe(
                Config.netcode.lagCompensation.maxRewindMs,
            );
            // not measured yet (bots, no pong yet)
            expect(lc.rewindMsFor({ netRttMs: -1 } as Player)).toBe(0);
            expect(lc.rewindMsFor(undefined)).toBe(0);
        });
    });

    // the target moves 4 units sideways, the shot goes where it stood 100ms ago
    function shootAtOldPosition(enabled: boolean) {
        return withLagCompAsync(enabled, async () => {
            const game = await createGame(TeamMode.Solo, "test_normal");
            const center = v2.create(game.map.width / 2, game.map.height / 2);
            const shooter = game.playerBarn.addTestPlayer({
                pos: v2.add(center, v2.create(0, -5)),
            });
            const target = game.playerBarn.addTestPlayer({ pos: v2.copy(center) });
            shooter.netRttMs = 100;
            const dt = 0.01;
            for (let i = 0; i < 12; i++) game.update(dt);
            for (let i = 1; i <= 8; i++) {
                target.pos = v2.add(center, v2.create(0.5 * i, 0));
                game.grid.updateObject(target);
                game.update(dt);
            }
            const health = target.health;
            const dir = v2.create(0, 1);
            game.bulletBarn.fireBullet({
                bulletType: "bullet_m9",
                gameSourceType: "m9",
                pos: v2.add(shooter.pos, v2.mul(dir, 1.5)),
                dir,
                layer: shooter.layer,
                damageMult: 1,
                damageType: GameConfig.DamageType.Player,
                playerId: shooter.__id,
                varianceT: 0,
            });
            for (let i = 0; i < 20; i++) game.update(dt);
            return { damage: health - target.health, target };
        });
    }

    test("bullets hit where the shooter saw the target only when enabled", async () => {
        const off = await shootAtOldPosition(false);
        expect(off.damage).toBe(0);
        const on = await shootAtOldPosition(true);
        expect(on.damage).toBeGreaterThan(0);
        // the target was not moved by the rewind
        expect(on.target.pos.x - off.target.pos.x).toBeCloseTo(0);
    });

    test("no rewind for shooters without a measured latency", async () => {
        const res = await withLagCompAsync(true, async () => {
            const game = await createGame(TeamMode.Solo, "test_normal");
            const p = game.playerBarn.addTestPlayer({});
            game.update(0.01);
            return { history: p.posHistory.length, rewind: game.lagComp.rewindMsFor(p) };
        });
        expect(res.history).toBe(1);
        expect(res.rewind).toBe(0);
    });
});
