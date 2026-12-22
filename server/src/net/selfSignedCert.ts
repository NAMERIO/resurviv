import {
    createHash,
    generateKeyPairSync,
    randomBytes,
    sign,
    X509Certificate,
} from "node:crypto";

// Development only: browsers accept self signed WebTransport certificates via
// serverCertificateHashes if they are ECDSA P-256 and valid for at most 14 days.

function derLength(len: number): number[] {
    if (len < 0x80) return [len];
    const bytes: number[] = [];
    while (len > 0) {
        bytes.unshift(len & 0xff);
        len >>= 8;
    }
    return [0x80 | bytes.length, ...bytes];
}

function tlv(tag: number, ...content: Uint8Array[]): Uint8Array {
    const body = Buffer.concat(content);
    return Buffer.concat([Buffer.from([tag, ...derLength(body.length)]), body]);
}

const seq = (...c: Uint8Array[]) => tlv(0x30, ...c);
const set = (...c: Uint8Array[]) => tlv(0x31, ...c);

function oid(dotted: string): Uint8Array {
    const parts = dotted.split(".").map(Number);
    const out = [parts[0] * 40 + parts[1]];
    for (const part of parts.slice(2)) {
        const chunk: number[] = [];
        let v = part;
        do {
            chunk.unshift(v & 0x7f);
            v = Math.floor(v / 128);
        } while (v > 0);
        for (let i = 0; i < chunk.length - 1; i++) chunk[i] |= 0x80;
        out.push(...chunk);
    }
    return tlv(0x06, Buffer.from(out));
}

/** minimal DER encoding of an unsigned big endian integer */
export function derPositiveInteger(bytes: Uint8Array): Uint8Array {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start++;
    const b = Buffer.from(bytes.subarray(start));
    return tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
}

function utcTime(date: Date): Uint8Array {
    const pad = (n: number) => n.toString().padStart(2, "0");
    const str =
        pad(date.getUTCFullYear() % 100) +
        pad(date.getUTCMonth() + 1) +
        pad(date.getUTCDate()) +
        pad(date.getUTCHours()) +
        pad(date.getUTCMinutes()) +
        pad(date.getUTCSeconds()) +
        "Z";
    return tlv(0x17, Buffer.from(str, "ascii"));
}

function commonName(cn: string) {
    return seq(set(seq(oid("2.5.4.3"), tlv(0x0c, Buffer.from(cn, "utf8")))));
}

function ipBytes(ip: string): Uint8Array | null {
    const v4 = ip.split(".");
    if (v4.length === 4 && v4.every((p) => /^\d+$/.test(p) && Number(p) < 256)) {
        return Buffer.from(v4.map(Number));
    }
    return null;
}

export interface SelfSignedCert {
    cert: string;
    key: string;
    /** sha-256 of the DER certificate, hex */
    hash: string;
    notAfter: Date;
}

export function createSelfSignedCert(
    hostnames: string[] = ["localhost", "127.0.0.1"],
    validDays = 13,
): SelfSignedCert {
    const { publicKey, privateKey } = generateKeyPairSync("ec", {
        namedCurve: "prime256v1",
    });
    const spki = publicKey.export({ type: "spki", format: "der" });
    const ecdsaWithSha256 = seq(oid("1.2.840.10045.4.3.2"));

    const notBefore = new Date(Date.now() - 60 * 60 * 1000);
    const notAfter = new Date(notBefore.getTime() + validDays * 24 * 60 * 60 * 1000);

    const altNames = hostnames.map((name) => {
        const ip = ipBytes(name);
        return ip ? tlv(0x87, ip) : tlv(0x82, Buffer.from(name, "ascii"));
    });
    const subjectAltName = seq(oid("2.5.29.17"), tlv(0x04, seq(...altNames)));

    const serial = randomBytes(12);

    const name = commonName(hostnames[0] ?? "localhost");
    const tbs = seq(
        tlv(0xa0, tlv(0x02, Buffer.from([2]))),
        derPositiveInteger(serial),
        ecdsaWithSha256,
        name,
        seq(utcTime(notBefore), utcTime(notAfter)),
        name,
        spki,
        tlv(0xa3, seq(subjectAltName)),
    );
    const signature = sign("sha256", tbs, privateKey);
    const der = seq(
        tbs,
        ecdsaWithSha256,
        tlv(0x03, Buffer.concat([Buffer.from([0]), signature])),
    );

    const b64 = Buffer.from(der).toString("base64");
    const lines = b64.match(/.{1,64}/g) ?? [];
    const cert = `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;

    // sanity check: parses and verifies with its own key
    const parsed = new X509Certificate(cert);
    if (!parsed.verify(publicKey)) {
        throw new Error("generated certificate does not verify");
    }

    return {
        cert,
        key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        hash: createHash("sha256").update(der).digest("hex"),
        notAfter,
    };
}

/** SHA-256 (hex) of a PEM certificate, as used by `serverCertificateHashes`. */
export function certHash(pem: string) {
    return createHash("sha256").update(new X509Certificate(pem).raw).digest("hex");
}
