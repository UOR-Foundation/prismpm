/**
 * Where prism-code fetches what it pins: IPFS. Each pinned thing is a path under a CIDv1 directory (raw leaves), and
 * is read from IPFS gateways, a local kubo first, then public ones. A gateway is never trusted: bytes are taken only
 * when the caller's `admit` says they are the pinned ones (their BLAKE3 κ-label), so where they came from decides
 * nothing. Nothing is fetched from GitHub.
 *
 *   PRISM_IPFS_GATEWAYS   the gateways to ask, in order, by space or comma; each an origin such as
 *                         http://127.0.0.1:8080 or https://dweb.link. Replaces the default list.
 */
import { buildFetch } from './hosts.mjs';

/** The directory of every file prism-code pins by label (`wasm/pinned/`): `<hex 0..2>/<hex 2..>` of each label. */
export const PINNED_OBJECTS_CID = 'bafybeibnuijnquh62jtpfmquqmzpkglswt7s53nw7bz37z65gq2vz2bzxu';

/** The gateways asked when PRISM_IPFS_GATEWAYS names none: this machine's kubo, then public path gateways. */
export const DEFAULT_GATEWAYS = Object.freeze(['http://127.0.0.1:8080', 'https://dweb.link', 'https://ipfs.io', 'https://trustless-gateway.link']);

/** A CIDv1 in base32, the only form pinned. */
export const CID = /^b[a-z2-7]{58,}$/;

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** An origin a gateway may be: https anywhere, or http on this machine (a local kubo). Null for anything else. */
export function gatewayOrigin(text) {
  let u;
  try {
    u = new URL(String(text).trim());
  } catch {
    return null;
  }
  if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return null;
  if (u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname))) return u.origin;
  return null;
}

/** The gateways to ask, in order: those PRISM_IPFS_GATEWAYS names, else the default list. */
export function gateways(env = process.env) {
  const named = String(env.PRISM_IPFS_GATEWAYS ?? '').split(/[\s,]+/).filter(Boolean).map(gatewayOrigin).filter(Boolean);
  return [...new Set(named.length ? named : DEFAULT_GATEWAYS)];
}

/** Whether `url` is a read of IPFS content on one of the gateways: `<gateway>/ipfs/<cid>[/<path>]`. */
export function isGatewayRead(url, env = process.env) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return gateways(env).includes(u.origin) && /^\/ipfs\/b[a-z2-7]{58,}(?:\/|$)/.test(u.pathname) && !u.username && !u.password;
}

/** The URLs `path` under `cid` is asked at, one per gateway, in order. */
export function ipfsUrls(cid, path = '', env = process.env) {
  if (!CID.test(cid)) throw new Error(`${cid} is not a CIDv1 in base32`);
  const tail = String(path).split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return gateways(env).map((g) => `${g}/ipfs/${cid}${tail ? `/${tail}` : ''}`);
}

/** The path of a pinned file under PINNED_OBJECTS_CID, by its label. */
export const pinnedObjectPath = (label) => `${label.slice(7, 9)}/${label.slice(9)}`;

/** The first public URL of a pinned file, for a page that fetches it itself (it holds the bytes to the label too). */
export const pinnedObjectUrl = (label) => `https://dweb.link/ipfs/${PINNED_OBJECTS_CID}/${pinnedObjectPath(label)}`;

/**
 * The bytes of `path` under `cid` that `admit` takes, from the first gateway that gives them. Each gateway is asked
 * in turn, through the serverless boundary; one that does not answer, answers with an error, or gives other bytes is
 * skipped. Resolves `{ bytes, url, tried }`; `bytes` is null when no gateway gave the pinned bytes, and `tried` says
 * what each answered.
 */
export async function fetchFromIpfs(cid, path, { admit, env = process.env, fetch = globalThis.fetch, timeout = 120000 } = {}) {
  const get = buildFetch({ fetch, env });
  const tried = [];
  for (const url of ipfsUrls(cid, path, env)) {
    try {
      const response = await get(url, { signal: AbortSignal.timeout(timeout) });
      if (!response.ok) {
        tried.push(`${url} answered HTTP ${response.status}`);
        continue;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (admit(bytes)) return { bytes, url, tried };
      tried.push(`${url} gave bytes that are not the pinned ones`);
    } catch (error) {
      if (error?.code === 'build.host-not-allowed') throw error;
      tried.push(`${url} did not answer: ${error.cause?.code ?? error.message}`);
    }
  }
  return { bytes: null, url: null, tried };
}
