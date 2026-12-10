/**
 * Módulo de Segurança & Autenticação 100% Frontend
 *
 * - Criptografia AES-GCM 256-bit com derivação PBKDF2 para proteger o token com PIN do evento.
 * - Geração e leitura de Link Mágico (#convite=...) para QR Code sem exposição no repositório.
 */

const STORAGE_KEYS = {
  token: 'mural_gh_token_v1',
  guestName: 'mural_guest_name_v1',
  guestCategory: 'mural_guest_category_v1',
  repoOverride: 'mural_repo_override_v1',
  eventOverride: 'mural_event_override_v1'
};

const MAGIC_MASK = 'MuralColaborativoEvento2026!#';

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKeyFromPin(pin, salt) {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin.trim().toLowerCase()),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 120000,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Criptografa um token GitHub usando um PIN curto do evento.
 * Retorna uma string segura para salvar em config.js: "v1.<salt>.<iv>.<cipher>"
 */
export async function encryptTokenWithPin(token, pin) {
  if (!token || !pin) {
    throw new Error('Informe o token e o PIN do evento.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKeyFromPin(pin, salt);
  const encoded = new TextEncoder().encode(token.trim());
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return [
    'v1',
    bytesToBase64Url(salt),
    bytesToBase64Url(iv),
    bytesToBase64Url(new Uint8Array(cipherBuffer))
  ].join('.');
}

/**
 * Descriptografa o token salvo em config.js utilizando o PIN digitado pelo convidado.
 */
export async function decryptTokenWithPin(payload, pin) {
  if (!payload || !payload.startsWith('v1.')) {
    throw new Error('Token criptografado inválido.');
  }
  const parts = payload.split('.');
  if (parts.length !== 4) {
    throw new Error('Formato de chave inválido.');
  }

  const salt = base64UrlToBytes(parts[1]);
  const iv = base64UrlToBytes(parts[2]);
  const cipher = base64UrlToBytes(parts[3]);
  const key = await deriveKeyFromPin(pin, salt);

  try {
    const plainBuffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    return new TextDecoder().decode(plainBuffer);
  } catch {
    throw new Error('PIN incorreto. Verifique o código no cartão da mesa.');
  }
}

/**
 * Codifica o token para o fragmento de URL do QR Code Mágico (#convite=...).
 * Fragmentos (#...) nunca são enviados ao servidor HTTP nem gravados no git.
 */
export function encodeMagicFragment(token) {
  const raw = new TextEncoder().encode(token.trim());
  const mask = new TextEncoder().encode(MAGIC_MASK);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw[i] ^ mask[i % mask.length];
  }
  return bytesToBase64Url(out);
}

export function decodeMagicFragment(encoded) {
  try {
    const data = base64UrlToBytes(encoded);
    const mask = new TextEncoder().encode(MAGIC_MASK);
    const out = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      out[i] = data[i] ^ mask[i % mask.length];
    }
    const token = new TextDecoder().decode(out).trim();
    return token.length >= 20 ? token : null;
  } catch {
    return null;
  }
}

/**
 * Lê o fragmento #convite=... ou #token=... da URL ao abrir a página via QR Code,
 * salva no localStorage e limpa a barra de endereço.
 */
export function consumeMagicHashFromUrl() {
  const hash = window.location.hash || '';
  if (!hash || hash.length < 4) return { unlocked: false, openAdmin: false };

  const cleanHash = hash.replace(/^#/, '');
  if (cleanHash === 'admin') {
    return { unlocked: false, openAdmin: true };
  }

  const params = new URLSearchParams(cleanHash);
  const convite = params.get('convite');
  const directToken = params.get('token');

  let extracted = null;
  if (convite) {
    extracted = decodeMagicFragment(convite);
  } else if (directToken && directToken.length >= 20) {
    extracted = directToken.trim();
  }

  if (extracted) {
    saveToken(extracted);
    // Remove o fragmento da barra de endereço sem recarregar
    const cleanUrl = window.location.pathname + window.location.search;
    window.history.replaceState(null, '', cleanUrl);
    return { unlocked: true, openAdmin: false };
  }

  return { unlocked: false, openAdmin: false };
}

export function getSavedToken() {
  try {
    return localStorage.getItem(STORAGE_KEYS.token) || '';
  } catch {
    return '';
  }
}

export function saveToken(token) {
  try {
    if (token && token.trim()) {
      localStorage.setItem(STORAGE_KEYS.token, token.trim());
    } else {
      localStorage.removeItem(STORAGE_KEYS.token);
    }
  } catch {
    // Fallback silencioso se storage estiver restrito
  }
}

export function clearToken() {
  try {
    localStorage.removeItem(STORAGE_KEYS.token);
  } catch {
    // noop
  }
}

/**
 * Criptografa o token para envio direto sem pedir PIN (gera uma chave aleatória
 * para evitar texto puro no repositório e desbloqueia automaticamente no navegador).
 */
export async function encryptTokenForDirectPost(token) {
  const randomBytes = crypto.getRandomValues(new Uint8Array(18));
  const autoKey = bytesToBase64Url(randomBytes);
  const encryptedToken = await encryptTokenWithPin(token, autoKey);
  return { encryptedToken, autoKey };
}

/**
 * Tenta desbloquear automaticamente o token configurado para envio direto (sem PIN).
 */
export async function tryDecryptAutoToken(authCfg) {
  if (!authCfg || authCfg.requirePin || !authCfg.encryptedToken || !authCfg.autoKey) {
    return '';
  }
  try {
    return await decryptTokenWithPin(authCfg.encryptedToken, authCfg.autoKey);
  } catch {
    return '';
  }
}

export function getSavedGuestName() {
  try {
    return localStorage.getItem(STORAGE_KEYS.guestName) || '';
  } catch {
    return '';
  }
}

export function saveGuestName(name) {
  try {
    const clean = (name || '').trim();
    if (clean) {
      localStorage.setItem(STORAGE_KEYS.guestName, clean);
    } else {
      localStorage.removeItem(STORAGE_KEYS.guestName);
    }
  } catch {
    // noop
  }
}

export function getSavedGuestCategory() {
  try {
    return localStorage.getItem(STORAGE_KEYS.guestCategory) || '';
  } catch {
    return '';
  }
}

export function saveGuestCategory(category) {
  try {
    if (category) {
      localStorage.setItem(STORAGE_KEYS.guestCategory, category);
    }
  } catch {
    // noop
  }
}

export function getLocalOverrides() {
  try {
    const repo = JSON.parse(localStorage.getItem(STORAGE_KEYS.repoOverride) || 'null');
    const event = JSON.parse(localStorage.getItem(STORAGE_KEYS.eventOverride) || 'null');
    return { repo, event };
  } catch {
    return { repo: null, event: null };
  }
}

export function saveLocalRepoOverride(githubCfg) {
  try {
    localStorage.setItem(STORAGE_KEYS.repoOverride, JSON.stringify(githubCfg));
  } catch {
    // noop
  }
}

export function saveLocalEventOverride(eventCfg) {
  try {
    localStorage.setItem(STORAGE_KEYS.eventOverride, JSON.stringify(eventCfg));
  } catch {
    // noop
  }
}
