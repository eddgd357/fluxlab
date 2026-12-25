import type { SimulationConfig } from './types';
import { validateConfig } from './validator';

const BASE64URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const BASE64URL_LOOKUP: Int16Array = (() => {
  const table = new Int16Array(128);
  table.fill(-1);
  for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
    table[BASE64URL_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

/**
 * Standard UTF-8 string encoder via TextEncoder.
 */
function encodeUtf8(input: string): Uint8Array {
  return utf8Encoder.encode(input);
}

/**
 * Strict UTF-8 byte decoder via TextDecoder.
 */
function decodeUtf8(bytes: Uint8Array): string {
  return utf8Decoder.decode(bytes);
}

function encodeBase64Url(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const len = bytes.length;
  let i = 0;

  while (i + 2 < len) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    chunks.push(
      BASE64URL_ALPHABET[(n >>> 18) & 63],
      BASE64URL_ALPHABET[(n >>> 12) & 63],
      BASE64URL_ALPHABET[(n >>> 6) & 63],
      BASE64URL_ALPHABET[n & 63]
    );
    i += 3;
  }

  const remaining = len - i;
  if (remaining === 1) {
    const n = bytes[i] << 16;
    chunks.push(
      BASE64URL_ALPHABET[(n >>> 18) & 63],
      BASE64URL_ALPHABET[(n >>> 12) & 63]
    );
  } else if (remaining === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    chunks.push(
      BASE64URL_ALPHABET[(n >>> 18) & 63],
      BASE64URL_ALPHABET[(n >>> 12) & 63],
      BASE64URL_ALPHABET[(n >>> 6) & 63]
    );
  }

  return chunks.join('');
}

function decodeBase64Url(encoded: string): Uint8Array {
  const clean = encoded.replace(/=+$/, '');
  const len = clean.length;
  if (len === 0 || len % 4 === 1) {
    throw new Error('Invalid base64url payload length.');
  }

  const outLen = Math.floor((len * 3) / 4);
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < len; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = i + 2 < len ? clean.charCodeAt(i + 2) : -1;
    const c3 = i + 3 < len ? clean.charCodeAt(i + 3) : -1;

    const v0 = c0 < 128 ? BASE64URL_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? BASE64URL_LOOKUP[c1] : -1;
    const v2 = c2 === -1 ? 0 : c2 < 128 ? BASE64URL_LOOKUP[c2] : -1;
    const v3 = c3 === -1 ? 0 : c3 < 128 ? BASE64URL_LOOKUP[c3] : -1;

    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new Error('Invalid character in base64url payload.');
    }

    const n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outIdx++] = (n >>> 16) & 0xff;
    if (c2 !== -1 && outIdx < outLen) {
      out[outIdx++] = (n >>> 8) & 0xff;
    }
    if (c3 !== -1 && outIdx < outLen) {
      out[outIdx++] = n & 0xff;
    }
  }

  return out;
}

function cloneValidatedConfig(config: SimulationConfig): SimulationConfig {
  return {
    version: config.version,
    id: config.id,
    name: config.name,
    ...(config.description !== undefined ? { description: config.description } : {}),
    mode: config.mode,
    palette: config.palette,
    timeScale: config.timeScale,
    fluid: { ...config.fluid },
    reaction: { ...config.reaction },
    waves: { ...config.waves },
    particles: { ...config.particles },
    attractors: config.attractors.map((a) => ({
      id: a.id,
      x: a.x,
      y: a.y,
      strength: a.strength,
    })),
  };
}

/**
 * Serialize a SimulationConfig to JSON string.
 */
export function serializeConfig(config: SimulationConfig, pretty = true): string {
  return JSON.stringify(config, null, pretty ? 2 : 0);
}

/**
 * Parse and validate a serialized JSON SimulationConfig.
 * Throws an Error if JSON is invalid or fails error-level validation.
 */
export function deserializeConfig(raw: string): SimulationConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid configuration JSON: ${detail}`, { cause: err });
  }

  const candidate = parsed as SimulationConfig;
  const diagnostics = validateConfig(candidate);
  const errors = diagnostics.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    const summary = errors
      .map((e) => (e.path ? `${e.path}: ${e.message}` : e.message))
      .join('; ');
    throw new Error(`Invalid SimulationConfig: ${summary}`);
  }

  return cloneValidatedConfig(candidate);
}

/**
 * Encode a SimulationConfig into a compact URL-safe UTF-8 base64url string.
 */
export function encodeConfigToHash(config: SimulationConfig): string {
  const compactJson = serializeConfig(config, false);
  const bytes = encodeUtf8(compactJson);
  return encodeBase64Url(bytes);
}

/**
 * Decode a URL hash or base64url string back into a validated SimulationConfig.
 * Accepts raw base64url or prefixed fragments like "#<token>" or "#flux=<token>".
 * Returns null if the input is empty, corrupted, or fails validation.
 */
export function decodeConfigFromHash(hash: string): SimulationConfig | null {
  if (typeof hash !== 'string') {
    return null;
  }
  let token = hash.trim();
  if (token.startsWith('#')) {
    token = token.slice(1);
  }
  if (token.startsWith('flux=')) {
    token = token.slice(5);
  } else if (token.startsWith('config=')) {
    token = token.slice(7);
  }
  if (token.length === 0) {
    return null;
  }

  try {
    const bytes = decodeBase64Url(token);
    const json = decodeUtf8(bytes);
    return deserializeConfig(json);
  } catch {
    return null;
  }
}
