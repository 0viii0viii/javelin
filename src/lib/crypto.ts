/**
 * 개인정보의 비밀 값을 기기에서 잠그고 푸는 층.
 *
 * 암호를 직접 만들지 않는다 — 브라우저에 있는 WebCrypto 만 쓰고 라이브러리를 더하지 않는다.
 * 표준 조합(PBKDF2 → AES-GCM)에서 벗어나는 아이디어가 떠오르면 그건 버그다.
 *
 * 열쇠가 두 겹인 이유가 이 파일의 핵심이다:
 *
 *   잠금 비밀번호 ──PBKDF2(salt)──► KEK ──감싼다──► DEK ──AES-GCM──► 각 비밀 값
 *
 * 잠금 비밀번호로 값을 직접 암호화하면 비밀번호를 바꿀 때마다 **모든 값을 다시 암호화**해야 한다.
 * 가운데에 랜덤 DEK 를 두면 비밀번호를 바꿔도 DEK 를 새로 감싸는 것뿐이라 한 행만 바뀐다.
 */

/** OWASP 2023 권장치. 낮추면 사전 대입이 그만큼 싸진다. */
const ITERATIONS = 600_000;
const SALT_BYTES = 16;
/** AES-GCM 의 표준 nonce 길이. 12바이트가 아니면 구현마다 동작이 갈린다. */
const IV_BYTES = 12;

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

/** 잠금 비밀번호 → KEK. salt 가 같으면 항상 같은 키가 나온다. */
async function deriveKek(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * 형식 표시. 나중에 알고리즘을 바꾸더라도 옛 값을 계속 읽을 수 있게 앞에 붙인다.
 * 표시가 없으면 우리가 잠근 적 없는 글이라는 뜻이다 (암호화 전에 저장된 평문).
 */
const VERSION = '1';

/** iv 를 암호문 앞에 붙여 한 덩어리로 만든다 — 값 하나가 문자열 하나로 저장되게. */
async function seal(key: CryptoKey, plain: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, plain as BufferSource),
  );
  const packed = new Uint8Array(iv.length + ct.length);
  packed.set(iv);
  packed.set(ct, iv.length);
  return `${VERSION}.${toBase64(packed)}`;
}

/** 열쇠가 틀리면 GCM 인증이 실패해 예외가 난다 — 그게 "비밀번호가 틀렸다"는 신호다. */
async function open(key: CryptoKey, packed: string): Promise<Uint8Array | null> {
  try {
    // 표시를 붙이기 전에 저장된 것들이 있다(형식 표시 없는 base64). 그대로 읽어준다.
    const body = packed.startsWith(`${VERSION}.`) ? packed.slice(VERSION.length + 1) : packed;
    const bytes = fromBase64(body);
    const iv = bytes.slice(0, IV_BYTES);
    const ct = bytes.slice(IV_BYTES);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource,
    );
    return new Uint8Array(plain);
  } catch {
    return null;
  }
}

export interface Lock {
  salt: string;
  wrapped_dek: string;
}

/**
 * 처음 잠금을 걸 때 — 랜덤 DEK 를 만들고 잠금 비밀번호로 감싼다.
 * 돌려주는 DEK 는 메모리에만 두고 어디에도 저장하지 않는다.
 */
export async function createLock(password: string): Promise<{ lock: Lock; dek: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const kek = await deriveKek(password, salt);
  // extractable: true 인 것은 의도다 — 비밀번호를 바꿀 때 DEK 를 다시 감싸려면 꺼낼 수 있어야 한다.
  const dek = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', dek));
  return { lock: { salt: toBase64(salt), wrapped_dek: await seal(kek, raw) }, dek };
}

/** 저장된 열쇠로 DEK 를 되살린다. 비밀번호가 틀리면 null — 그 외의 실패와 구분하지 않는다. */
export async function openLock(password: string, lock: Lock): Promise<CryptoKey | null> {
  const kek = await deriveKek(password, fromBase64(lock.salt));
  const raw = await open(kek, lock.wrapped_dek);
  if (!raw) return null;
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, true, [
    'encrypt',
    'decrypt',
  ]);
}

/**
 * 잠금 비밀번호 변경 — DEK 는 그대로 두고 감싼 것만 새로 만든다.
 * 그래서 값이 아무리 많아도 이 작업은 한 행 쓰기다.
 */
export async function rewrapLock(dek: CryptoKey, password: string): Promise<Lock> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const kek = await deriveKek(password, salt);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', dek));
  return { salt: toBase64(salt), wrapped_dek: await seal(kek, raw) };
}

export async function encryptValue(dek: CryptoKey, plain: string): Promise<string> {
  return seal(dek, enc.encode(plain));
}

/** 못 읽으면 null. 값 하나가 깨져도 카드 전체가 못 열리는 일은 없어야 한다. */
export async function decryptValue(dek: CryptoKey, packed: string): Promise<string | null> {
  const bytes = await open(dek, packed);
  return bytes ? dec.decode(bytes) : null;
}
