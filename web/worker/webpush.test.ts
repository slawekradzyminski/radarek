import { expect, it } from 'vitest';
import { encrypt, fromBase64Url, send, toBase64Url, vapidFrom, type Target } from './webpush';

// The example of RFC 8291, section 5.
const TO: Target = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/secret-address',
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};
const OURS = fromBase64Url('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');

async function jwkPair(name: string, usages: string[]) {
  const [x, y] = [toBase64Url(OURS.slice(1, 33)), toBase64Url(OURS.slice(33))];
  const jwk = { kty: 'EC', crv: 'P-256', x, y, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' };
  const algorithm = { name, namedCurve: 'P-256' };
  return {
    jwk,
    privateKey: await crypto.subtle.importKey('jwk', jwk, algorithm, false, usages),
    publicKey: await crypto.subtle.importKey('raw', OURS, algorithm, true, name === 'ECDSA' ? ['verify'] : []),
  };
}

it('encrypts the example of RFC 8291 to the byte', async () => {
  const out = await encrypt('When I grow up, I want to be a watermelon', TO, { salt: fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw'), keys: await jwkPair('ECDH', ['deriveBits']) });
  expect(toBase64Url(out)).toBe(
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

it('signs for the push service, anew after some hours', async () => {
  const { jwk, publicKey } = await jwkPair('ECDSA', ['sign']);
  const vapid = vapidFrom(JSON.stringify(jwk), 'mailto:test@example.com');
  expect(vapid.publicKey).toBe(toBase64Url(OURS));
  const now = new Date('2026-12-28T12:00:00Z');
  const header = await vapid.authorization(TO.endpoint, now);
  const [, token, k] = header.match(/^vapid t=(.+), k=(.+)$/)!;
  expect(k).toBe(vapid.publicKey);
  const [head, claims, signature] = token.split('.');
  expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, fromBase64Url(signature), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
  expect(JSON.parse(new TextDecoder().decode(fromBase64Url(claims)))).toEqual({ aud: 'https://fcm.googleapis.com', exp: now.getTime() / 1000 + 43_200, sub: 'mailto:test@example.com' });
  expect(await vapid.authorization(TO.endpoint, new Date('2026-12-28T17:00:00Z'))).toBe(header);
  expect(await vapid.authorization(TO.endpoint, new Date('2026-12-28T19:00:00Z'))).not.toBe(header);
});

it('tells apart a browser that is gone, a busy service and a refusal, and names no address', async () => {
  const { jwk } = await jwkPair('ECDSA', ['sign']);
  const now = new Date('2026-12-28T12:00:00Z');
  const answer = (status: number, headers = {}) => send({ text: 'x', ttl: 60, urgency: 'high' }, TO, vapidFrom(JSON.stringify(jwk), 'mailto:a@example.com'), now, async () => new Response(null, { status, headers }));
  expect(await answer(201)).toEqual({ is: 'sent' });
  expect(await answer(404)).toEqual({ is: 'gone' });
  expect(await answer(410)).toEqual({ is: 'gone' });
  expect(await answer(429, { 'retry-after': '120' })).toEqual({ is: 'later', after: 120, why: 'HTTP 429 from fcm.googleapis.com' });
  expect(await answer(503, { 'retry-after': 'Mon, 28 Dec 2026 12:05:00 GMT' })).toMatchObject({ is: 'later', after: 300 });
  expect(await answer(500)).toMatchObject({ is: 'later', after: 0 });
  expect(await answer(403)).toEqual({ is: 'refused', why: 'HTTP 403 from fcm.googleapis.com' });
  expect(await send({ text: 'x', ttl: 60, urgency: 'high' }, TO, vapidFrom(JSON.stringify(jwk), 'mailto:a@example.com'), now, async () => { throw new TypeError('secret-address'); })).toEqual({ is: 'later', after: 0, why: 'network' });
});
