/**
 * Doc-extract smoke: 5 VU, 2 min. Never calls a paid LLM (expect LLM disabled on target).
 * Upload tiny PDF → 200/202/400 (not 5xx). Separate zip-bomb/zip-slip → 400.
 *
 *   k6 run -e BASE_URL="$BASE_URL" -e LOAD_EMAIL="$LOAD_EMAIL" -e LOAD_PASSWORD="$LOAD_PASSWORD" \
 *     k6/doc_extract_smoke.js
 *
 * Do not add this to peak/soak campaigns (CPU / optional LLM).
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { login, baseUrl } from './lib.js';

http.setResponseCallback(http.expectedStatuses(200, 202, 400));

export const options = {
  scenarios: {
    upload_smoke: {
      executor: 'constant-vus',
      vus: 5,
      duration: '2m',
      exec: 'uploadTiny',
    },
    zip_reject: {
      executor: 'constant-vus',
      vus: 1,
      duration: '30s',
      exec: 'zipBomb',
    },
  },
  thresholds: {
    checks: ['rate>0.99'],
    'http_req_duration{name:doc_extract_upload}': ['p(95)<2000'],
    'http_req_failed{name:doc_extract_upload}': ['rate<0.05'],
  },
};

const TINY_PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a];

export function setup() {
  return { headers: login() };
}

function postMultipart(path, filename, bytes, headers, tags) {
  const b = baseUrl();
  return http.post(`${b}${path}`, { file: http.file(bytes, filename, 'application/octet-stream') }, {
    headers,
    tags,
    timeout: '30s',
  });
}

export function uploadTiny(data) {
  const bytes = new Uint8Array(TINY_PDF).buffer;
  const res = postMultipart(
    '/api/doc-extract/jobs',
    'tiny.pdf',
    bytes,
    data.headers,
    { name: 'doc_extract_upload' },
  );
  check(res, {
    'upload not 5xx': (r) => r.status < 500,
    'upload 200/202/400': (r) => r.status === 200 || r.status === 202 || r.status === 400,
    'no llm key leak': (r) => !String(r.body || '').includes('sk-') && !String(r.body || '').includes('INBOUND_LLM_API_KEY'),
  });
  sleep(0.5);
}

export function zipBomb(data) {
  const zip = zipWithDeclaredSize('../x.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46]), 200 * 1024 * 1024);
  const res = postMultipart(
    '/api/doc-extract/jobs',
    'bomb.zip',
    zip,
    data.headers,
    { name: 'doc_extract_zip_bomb' },
  );
  check(res, {
    'zip-bomb or zip-slip is 400': (r) => r.status === 400,
    'zip reject not 5xx': (r) => r.status < 500,
  });
  sleep(0.5);
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c ^= bytes[i];
    for (let j = 0; j < 8; j += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function u16(n) {
  const b = new Uint8Array(2);
  const v = new DataView(b.buffer);
  v.setUint16(0, n, true);
  return b;
}

function u32(n) {
  const b = new Uint8Array(4);
  const v = new DataView(b.buffer);
  v.setUint32(0, n, true);
  return b;
}

/** Stored ZIP whose uncompressed-size header is `declared` (zip-bomb declared-size path). */
function zipWithDeclaredSize(name, payload, declared) {
  const nameBytes = new TextEncoder().encode(name);
  const crc = crc32(payload);
  const local = new Uint8Array([
    ...u32(0x04034b50),
    ...u16(20),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u32(crc),
    ...u32(payload.length),
    ...u32(declared >>> 0),
    ...u16(nameBytes.length),
    ...u16(0),
  ]);
  const central = new Uint8Array([
    ...u32(0x02014b50),
    ...u16(20),
    ...u16(20),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u32(crc),
    ...u32(payload.length),
    ...u32(declared >>> 0),
    ...u16(nameBytes.length),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u16(0),
    ...u32(0),
    ...u32(0),
  ]);
  const localLen = local.length + nameBytes.length + payload.length;
  const end = new Uint8Array([
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(1),
    ...u16(1),
    ...u32(central.length + nameBytes.length),
    ...u32(localLen),
    ...u16(0),
  ]);
  const out = new Uint8Array(localLen + central.length + nameBytes.length + end.length);
  let o = 0;
  out.set(local, o); o += local.length;
  out.set(nameBytes, o); o += nameBytes.length;
  out.set(payload, o); o += payload.length;
  out.set(central, o); o += central.length;
  out.set(nameBytes, o); o += nameBytes.length;
  out.set(end, o);
  return out.buffer;
}
