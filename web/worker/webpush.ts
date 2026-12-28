/**
 * Web Push with nothing but Web Crypto: a message encrypted for one browser
 * (RFC 8291, RFC 8188) and our signature for the push service (VAPID, RFC 8292).
 * Tested on the example of RFC 8291.
 */
export interface Target {
  endpoint: string;
  /** The browser's public key and secret, base64url as it gives them. */
  p256dh: string;
  auth: string;
}

const utf8 = new TextEncoder();

export const toBase64Url = (bytes: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const fromBase64Url = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const join = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

/** Throws when it is not a point of the curve. */
export const browserKey = (p256dh: string): Promise<CryptoKey> => crypto.subtle.importKey('raw', fromBase64Url(p256dh), ECDH, true, []);

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Every push service takes 4096 bytes: the header, the text, its end mark and the tag. */
export const MAX_TEXT = 4096 - 86 - 17;

/** `fixed`: only for the test, which must repeat the example of the RFC. */
export async function encrypt(text: string, to: Target, fixed?: { salt: Uint8Array; keys: CryptoKeyPair }): Promise<Uint8Array> {
  const plain = utf8.encode(text);
  if (plain.length > MAX_TEXT) throw new Error(`message of ${plain.length} bytes`);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ours = fixed?.keys ?? ((await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair);
  const theirs = await browserKey(to.p256dh);
  const ourPublic = new Uint8Array((await crypto.subtle.exportKey('raw', ours.publicKey)) as ArrayBuffer);
  // The Worker's types call it `$public`; the runtime takes the standard name.
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs } as never, ours.privateKey, 256));
  const secret = await hkdf(fromBase64Url(to.auth), shared, join(utf8.encode('WebPush: info\0'), fromBase64Url(to.p256dh), ourPublic), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, utf8.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, secret, utf8.encode('Content-Encoding: nonce\0'), 12);
  // 2 marks the last record, and there is only one.
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(plain, Uint8Array.of(2))));
  return join(salt, Uint8Array.of(0, 0, 16, 0, ourPublic.length), ourPublic, body);
}

export interface Vapid {
  /** What a browser needs to subscribe, base64url. */
  publicKey: string;
  /** The Authorization header for one push service. */
  authorization(endpoint: string, now: Date): Promise<string>;
}

/** `secret`: the private key as JWK, made by scripts/push-key.mjs. */
export function vapidFrom(secret: string, subject: string): Vapid {
  const jwk = JSON.parse(secret) as { x: string; y: string; d: string };
  const publicKey = toBase64Url(join(Uint8Array.of(4), fromBase64Url(jwk.x), fromBase64Url(jwk.y)));
  let key: Promise<CryptoKey> | undefined;
  /** One signature serves many messages; used for at most half of its 12 hours. */
  const signed = new Map<string, { until: number; header: Promise<string> }>();
  const sign = async (aud: string, now: Date) => {
    key ??= crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const part = (x: unknown) => toBase64Url(utf8.encode(JSON.stringify(x)));
    const data = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: subject })}`;
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await key, utf8.encode(data));
    return `vapid t=${data}.${toBase64Url(signature)}, k=${publicKey}`;
  };
  return {
    publicKey,
    authorization(endpoint, now) {
      const { origin } = new URL(endpoint);
      let one = signed.get(origin);
      if (!one || one.until <= now.getTime()) signed.set(origin, (one = { until: now.getTime() + 6 * 3_600_000, header: sign(origin, now) }));
      return one.header;
    },
  };
}

export interface Push {
  text: string;
  /** How long the push service may keep it for a device that is off, in seconds. */
  ttl: number;
  urgency: 'high' | 'normal';
  /** A later message of the same topic replaces one not delivered yet. */
  topic?: string;
}

export type Sent = { is: 'sent' } | { is: 'gone' } | { is: 'later'; after: number; why: string } | { is: 'refused'; why: string };

const TIMEOUT_MS = 10_000;

/** One message to one browser. Its address never gets into `why`. */
export async function send(push: Push, to: Target, vapid: Vapid, now: Date, fetcher: typeof fetch = fetch): Promise<Sent> {
  let res: Response;
  try {
    res = await fetcher(to.endpoint, {
      method: 'POST',
      // The host was checked when it was saved; do not follow it elsewhere.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        authorization: await vapid.authorization(to.endpoint, now),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(Math.max(0, Math.round(push.ttl))),
        urgency: push.urgency,
        ...(push.topic && { topic: push.topic }),
      },
      body: await encrypt(push.text, to),
    });
  } catch (e) {
    return { is: 'later', after: 0, why: (e as Error).name === 'TimeoutError' ? 'timeout' : 'network' };
  }
  await res.body?.cancel();
  if (res.ok) return { is: 'sent' };
  if (res.status === 404 || res.status === 410) return { is: 'gone' };
  const why = `HTTP ${res.status} from ${new URL(to.endpoint).hostname}`;
  if (res.status === 429 || res.status >= 500) {
    const header = res.headers.get('retry-after') ?? '';
    const after = /^\d+$/.test(header) ? Number(header) : (Date.parse(header) - now.getTime()) / 1000;
    return { is: 'later', after: after > 0 ? Math.round(after) : 0, why };
  }
  return { is: 'refused', why };
}
