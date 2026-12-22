import { type NetTransportKind, seq16Diff, seq32Diff } from "../../../shared/net/netcode";

export class NetStats {
    transport: NetTransportKind = "websocket";

    rtt = -1;
    jitter = 0;
    rttMin = Infinity;
    rttMax = 0;

    pingLoss = 0;
    fastStateLoss = 0;

    bytesInPerSec = 0;
    bytesOutPerSec = 0;
    updatesPerSec = 0;
    fastStatesPerSec = 0;
    updateIntervalMs = 0;
    /** fast states that arrived before the update of the same tick */
    fastStateLeadPerSec = 0;
    staleUpdatesPerSec = 0;

    private pings = new Map<number, number>();
    private pingStamp = 0;
    private pingTicker = 0;
    private pingsSent = 0;
    private pingsAnswered = 0;
    private lastRttSample = -1;

    private bytesIn = 0;
    private bytesOut = 0;
    private updates = 0;
    private fastStates = 0;
    private fastStateLead = 0;
    private staleUpdates = 0;
    private lastUpdateServerTime = -1;
    private intervalSum = 0;
    private intervalCount = 0;

    private lastFastSeq = -1;
    private fastExpected = 0;
    private fastReceived = 0;

    private windowStart = performance.now();

    reset(transport: NetTransportKind) {
        Object.assign(this, new NetStats());
        this.transport = transport;
    }

    /** returns the stamp to send if a ping is due */
    tickPing(dt: number, interval = 1): number | null {
        this.pingTicker -= dt;
        if (this.pingTicker > 0) return null;
        this.pingTicker = interval;
        const now = performance.now();
        for (const [stamp, sent] of this.pings) {
            if (now - sent > 3000) this.pings.delete(stamp);
        }
        this.pingStamp = (this.pingStamp + 1) >>> 0;
        this.pings.set(this.pingStamp, now);
        this.pingsSent++;
        return this.pingStamp;
    }

    onPingEcho(stamp: number) {
        const sent = this.pings.get(stamp);
        if (sent === undefined) return;
        this.pings.delete(stamp);
        this.pingsAnswered++;
        const sample = performance.now() - sent;
        this.rtt = this.rtt < 0 ? sample : this.rtt + (sample - this.rtt) * 0.25;
        if (this.lastRttSample >= 0) {
            const d = Math.abs(sample - this.lastRttSample);
            this.jitter += (d - this.jitter) / 16;
        }
        this.lastRttSample = sample;
        this.rttMin = Math.min(this.rttMin, sample);
        this.rttMax = Math.max(this.rttMax, sample);
    }

    onBytesIn(n: number) {
        this.bytesIn += n;
    }

    onBytesOut(n: number) {
        this.bytesOut += n;
    }

    onUpdate(serverTime: number, stale: boolean, alreadyHadFastState: boolean) {
        this.updates++;
        if (stale) this.staleUpdates++;
        if (alreadyHadFastState) this.fastStateLead++;
        if (serverTime >= 0 && this.lastUpdateServerTime >= 0) {
            const d = seq32Diff(serverTime, this.lastUpdateServerTime);
            if (d > 0 && d < 1000) {
                this.intervalSum += d;
                this.intervalCount++;
            }
        }
        if (serverTime >= 0 && !stale) this.lastUpdateServerTime = serverTime;
    }

    onFastState(seq: number) {
        this.fastStates++;
        if (this.lastFastSeq >= 0) {
            const d = seq16Diff(seq, this.lastFastSeq);
            if (d > 0) {
                this.fastExpected += d;
                this.fastReceived++;
                this.lastFastSeq = seq;
            }
        } else {
            this.lastFastSeq = seq;
        }
    }

    update() {
        const now = performance.now();
        const elapsed = (now - this.windowStart) / 1000;
        if (elapsed < 1) return;
        this.windowStart = now;
        this.bytesInPerSec = this.bytesIn / elapsed;
        this.bytesOutPerSec = this.bytesOut / elapsed;
        this.updatesPerSec = this.updates / elapsed;
        this.fastStatesPerSec = this.fastStates / elapsed;
        this.fastStateLeadPerSec = this.fastStateLead / elapsed;
        this.staleUpdatesPerSec = this.staleUpdates / elapsed;
        this.updateIntervalMs = this.intervalCount
            ? this.intervalSum / this.intervalCount
            : 0;
        this.bytesIn = this.bytesOut = this.updates = this.fastStates = 0;
        this.fastStateLead = this.staleUpdates = 0;
        this.intervalSum = this.intervalCount = 0;
    }

    rollLoss() {
        // pings sent less than 3s ago may still be in flight
        const now = performance.now();
        let inFlight = 0;
        for (const sent of this.pings.values()) {
            if (now - sent <= 3000) inFlight++;
        }
        const settled = this.pingsSent - inFlight;
        if (settled > 0) {
            this.pingLoss = Math.max(0, (1 - this.pingsAnswered / settled) * 100);
        }
        if (this.fastExpected > 0) {
            this.fastStateLoss = Math.max(
                0,
                (1 - this.fastReceived / this.fastExpected) * 100,
            );
        }
        this.pingsSent = inFlight;
        this.pingsAnswered = 0;
        this.fastExpected = this.fastReceived = 0;
        this.rttMin = Infinity;
        this.rttMax = 0;
    }
}

const fmt = (n: number, digits = 0) => (Number.isFinite(n) ? n.toFixed(digits) : "-");
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB/s`;

/** Ctrl+Shift+N or ?netstats=1 */
export class NetStatsOverlay {
    private el: HTMLDivElement | null = null;
    private ticker = 0;
    private lossTicker = 0;

    visible = false;

    setVisible(visible: boolean) {
        this.visible = visible;
        if (visible && !this.el) {
            const el = document.createElement("div");
            el.id = "net-stats-overlay";
            Object.assign(el.style, {
                position: "fixed",
                top: "8px",
                right: "8px",
                zIndex: "1000",
                padding: "6px 8px",
                background: "rgba(0, 0, 0, 0.65)",
                color: "#fff",
                font: "12px/1.35 monospace",
                whiteSpace: "pre",
                pointerEvents: "none",
                borderRadius: "4px",
            } satisfies Partial<CSSStyleDeclaration>);
            document.body.appendChild(el);
            this.el = el;
        }
        if (this.el) this.el.style.display = visible ? "block" : "none";
    }

    free() {
        this.el?.remove();
        this.el = null;
    }

    update(
        dt: number,
        stats: NetStats,
        extra: {
            updatePing: number;
            interpDelay: number;
            interpJitter: number;
            predictionOn: boolean;
            corrections: number;
            avgCorrection: number;
        },
    ) {
        this.lossTicker += dt;
        if (this.lossTicker >= 5) {
            this.lossTicker = 0;
            stats.rollLoss();
        }
        if (!this.visible || !this.el) return;
        this.ticker -= dt;
        if (this.ticker > 0) return;
        this.ticker = 0.25;

        const wt = stats.transport === "webtransport";
        const lines = [
            `transport   ${wt ? "WebTransport (QUIC)" : "WebSocket (TCP)"}`,
            `ping        ${fmt(stats.rtt)} ms  (min ${fmt(stats.rttMin)} / max ${fmt(stats.rttMax)})`,
            `upd. ping   ${fmt(extra.updatePing)} ms  (input -> update ack)`,
            `jitter      ${fmt(stats.jitter, 1)} ms  (updates ${fmt(extra.interpJitter, 1)} ms)`,
            `loss        ${
                wt
                    ? `ping ${fmt(stats.pingLoss, 1)}%  state ${fmt(stats.fastStateLoss, 1)}%`
                    : `ping ${fmt(stats.pingLoss, 1)}%  (TCP retransmits hidden)`
            }`,
            `bandwidth   in ${kb(stats.bytesInPerSec)}  out ${kb(stats.bytesOutPerSec)}`,
            `server      ${fmt(stats.updatesPerSec)} upd/s  ${fmt(stats.updateIntervalMs, 1)} ms/upd`,
            wt
                ? `fast state  ${fmt(stats.fastStatesPerSec)}/s  ahead ${fmt(stats.fastStateLeadPerSec)}/s  stale upd ${fmt(stats.staleUpdatesPerSec)}/s`
                : "",
            `interp      ${fmt(extra.interpDelay)} ms delay`,
            `prediction  ${extra.predictionOn ? `on  ${fmt(extra.corrections, 1)} corr/s  avg ${fmt(extra.avgCorrection, 2)}` : "off"}`,
        ].filter(Boolean);
        this.el.textContent = lines.join("\n");
    }
}
