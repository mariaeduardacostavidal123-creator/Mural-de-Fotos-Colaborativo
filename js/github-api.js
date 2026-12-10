/**
 * Cliente GitHub REST API — Armazenamento Colaborativo 100% Frontend
 *
 * Arquitetura sem conflitos de merge:
 * - Cada envio cria dois arquivos imutáveis com ID único em `uploads/`:
 *   1) `uploads/<id>.jpg`  -> foto otimizada
 *   2) `uploads/<id>.json` -> nome do convidado, dedicatória, momento e data
 * - Leitura usa apenas 1 chamada à API para listar arquivos, e baixa imagens/JSONs
 *   diretamente via `raw.githubusercontent.com` (sem gastar limite da API!).
 */

const API_BASE = 'https://api.github.com';
const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif)$/i;

// Cache em memória de metadados (.json) imutáveis para economizar rede no auto-refresh
const metadataCache = new Map();

function buildHeaders(token, isWrite = false) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (isWrite) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function buildRawUrl(github, path) {
  return `https://raw.githubusercontent.com/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}/${encodeURIComponent(github.branch)}/${path}`;
}

function generatePhotoId() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '_',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds())
  ].join('');
  const rand = Math.random().toString(36).slice(2, 8);
  return `${stamp}_${rand}`;
}

function parseTimestampFromId(id) {
  const match = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(id);
  if (!match) return null;
  const [, y, m, d, hh, mm, ss] = match;
  return new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}`).toISOString();
}

/**
 * Testa a conexão com o repositório e verifica permissões do token.
 */
export async function testRepositoryConnection(github, token) {
  const url = `${API_BASE}/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}`;
  const res = await fetch(url, {
    headers: buildHeaders(token),
    cache: 'no-store'
  });

  const remaining = res.headers.get('X-RateLimit-Remaining');

  if (!res.ok) {
    if (res.status === 404) {
      throw new Error('Repositório não encontrado. Verifique o usuário, nome do repositório ou se o token tem acesso.');
    }
    if (res.status === 401) {
      throw new Error('Token inválido ou expirado. Gere um novo Fine-Grained Token no GitHub.');
    }
    throw new Error(`Erro ao acessar GitHub (HTTP ${res.status}).`);
  }

  const data = await res.json();
  const canPush = Boolean(data.permissions && data.permissions.push);

  return {
    fullName: data.full_name,
    isPrivate: data.private,
    defaultBranch: data.default_branch,
    canPush,
    rateLimitRemaining: remaining
  };
}

/**
 * Lista todas as fotos da pasta `uploads/` do repositório e carrega suas dedicatórias.
 */
export async function fetchGalleryPhotos(github, token) {
  const uploadsPath = (github.uploadsPath || 'uploads').replace(/^\/|\/$/g, '');
  const url = `${API_BASE}/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}/contents/${uploadsPath}?ref=${encodeURIComponent(github.branch || 'main')}`;

  const res = await fetch(url, {
    headers: buildHeaders(token),
    cache: 'no-store'
  });

  if (res.status === 404) {
    // Pasta uploads ainda não existe ou repositório ainda está vazio
    return { photos: [], emptyRepo: true };
  }

  if (res.status === 403) {
    const limitRemaining = res.headers.get('X-RateLimit-Remaining');
    if (limitRemaining === '0') {
      throw new Error('RATE_LIMIT');
    }
    throw new Error('Acesso negado ao repositório (HTTP 403).');
  }

  if (!res.ok) {
    throw new Error(`Não foi possível carregar as fotos (HTTP ${res.status}).`);
  }

  const entries = await res.json();
  if (!Array.isArray(entries)) {
    return { photos: [], emptyRepo: false };
  }

  const jsonMap = new Map();
  const imageFiles = [];

  for (const item of entries) {
    if (item.type !== 'file') continue;
    if (item.name.endsWith('.json')) {
      const base = item.name.slice(0, -5);
      jsonMap.set(base, item);
    } else if (IMAGE_EXT_REGEX.test(item.name)) {
      imageFiles.push(item);
    }
  }

  // Carrega metadados (.json) em paralelo com cache
  const photos = await Promise.all(
    imageFiles.map(async (imgItem) => {
      const id = imgItem.name.replace(IMAGE_EXT_REGEX, '');
      const jsonItem = jsonMap.get(id);
      const imageUrl = buildRawUrl(github, imgItem.path);

      let meta = null;
      if (jsonItem) {
        if (metadataCache.has(jsonItem.sha)) {
          meta = metadataCache.get(jsonItem.sha);
        } else {
          try {
            const rawJsonUrl = buildRawUrl(github, jsonItem.path);
            const metaRes = await fetch(rawJsonUrl, { cache: 'force-cache' });
            if (metaRes.ok) {
              meta = await metaRes.json();
              metadataCache.set(jsonItem.sha, meta);
            }
          } catch {
            meta = null;
          }
        }
      }

      const fallbackDate = parseTimestampFromId(id) || new Date(0).toISOString();

      return {
        id,
        fileName: imgItem.name,
        imagePath: imgItem.path,
        imageSha: imgItem.sha,
        jsonPath: jsonItem ? jsonItem.path : null,
        jsonSha: jsonItem ? jsonItem.sha : null,
        imageUrl,
        guestName: (meta && meta.guestName) || 'Convidado Especial',
        message: (meta && meta.message) || '',
        category: (meta && meta.category) || 'Momentos',
        createdAt: (meta && meta.createdAt) || fallbackDate,
        width: (meta && meta.width) || null,
        height: (meta && meta.height) || null
      };
    })
  );

  // Ordena do mais recente para o mais antigo por padrão
  photos.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return { photos, emptyRepo: false };
}

/**
 * Envia uma nova foto + metadados JSON diretamente para o repositório GitHub.
 */
export async function uploadPhotoToGitHub(github, token, payload) {
  if (!token) {
    throw new Error('Acesso de envio não autenticado.');
  }

  const uploadsPath = (github.uploadsPath || 'uploads').replace(/^\/|\/$/g, '');
  const id = generatePhotoId();
  const imagePath = `${uploadsPath}/${id}.jpg`;
  const jsonPath = `${uploadsPath}/${id}.json`;
  const createdAt = new Date().toISOString();
  const safeGuest = (payload.guestName || 'Convidado').trim().slice(0, 60);
  const safeMsg = (payload.message || '').trim().slice(0, 220);
  const safeCategory = (payload.category || 'Momentos').trim();

  if (payload.onProgress) payload.onProgress(35, 'Enviando foto para o álbum...');

  // 1) Commit da imagem .jpg
  const imgUrl = `${API_BASE}/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}/contents/${imagePath}`;
  const imgRes = await fetch(imgUrl, {
    method: 'PUT',
    headers: buildHeaders(token, true),
    body: JSON.stringify({
      message: `📸 Nova foto no mural por ${safeGuest}`,
      content: payload.base64,
      branch: github.branch || 'main'
    })
  });

  if (!imgRes.ok) {
    const errData = await imgRes.json().catch(() => ({}));
    if (imgRes.status === 401 || imgRes.status === 403) {
      throw new Error('Token sem permissão de escrita neste repositório (Contents: Read and write).');
    }
    throw new Error(errData.message || `Falha ao salvar a foto (HTTP ${imgRes.status}).`);
  }

  const imgResult = await imgRes.json();

  if (payload.onProgress) payload.onProgress(75, 'Salvando dedicatória...');

  // 2) Commit do sidecar .json com dedicatória e nome
  const metadata = {
    id,
    guestName: safeGuest,
    message: safeMsg,
    category: safeCategory,
    createdAt,
    width: payload.width || null,
    height: payload.height || null,
    imageFile: `${id}.jpg`
  };

  const jsonUrl = `${API_BASE}/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}/contents/${jsonPath}`;
  const jsonRes = await fetch(jsonUrl, {
    method: 'PUT',
    headers: buildHeaders(token, true),
    body: JSON.stringify({
      message: `💌 Dedicatória de ${safeGuest}`,
      content: utf8ToBase64(JSON.stringify(metadata, null, 2)),
      branch: github.branch || 'main'
    })
  });

  let jsonSha = null;
  if (jsonRes.ok) {
    const jsonResult = await jsonRes.json();
    jsonSha = jsonResult.content ? jsonResult.content.sha : null;
    if (jsonSha) {
      metadataCache.set(jsonSha, metadata);
    }
  }

  if (payload.onProgress) payload.onProgress(100, 'Foto publicada com sucesso!');

  return {
    id,
    fileName: `${id}.jpg`,
    imagePath,
    imageSha: imgResult.content ? imgResult.content.sha : null,
    jsonPath,
    jsonSha,
    // Usa preview local inicialmente para exibição instantânea sem esperar propagação CDN
    imageUrl: payload.dataUrl || buildRawUrl(github, imagePath),
    remoteImageUrl: buildRawUrl(github, imagePath),
    guestName: safeGuest,
    message: safeMsg,
    category: safeCategory,
    createdAt,
    width: payload.width || null,
    height: payload.height || null,
    isFreshUpload: true
  };
}

/**
 * Remove uma foto (imagem + json) do repositório (uso do Organizador/Moderador).
 */
export async function deletePhotoFromGitHub(github, token, photo) {
  if (!token) {
    throw new Error('Conecte o token do organizador para remover fotos.');
  }

  const deleteFile = async (path, sha, label) => {
    if (!path) return;
    let fileSha = sha;
    const url = `${API_BASE}/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}/contents/${path}`;

    if (!fileSha) {
      const getRes = await fetch(`${url}?ref=${encodeURIComponent(github.branch || 'main')}`, {
        headers: buildHeaders(token),
        cache: 'no-store'
      });
      if (getRes.ok) {
        const info = await getRes.json();
        fileSha = info.sha;
      }
    }

    if (!fileSha) return;

    const delRes = await fetch(url, {
      method: 'DELETE',
      headers: buildHeaders(token, true),
      body: JSON.stringify({
        message: `🗑️ Moderação: remover ${label}`,
        sha: fileSha,
        branch: github.branch || 'main'
      })
    });

    if (!delRes.ok && delRes.status !== 404) {
      throw new Error(`Falha ao remover ${path} (HTTP ${delRes.status}).`);
    }
  };

  await deleteFile(photo.imagePath, photo.imageSha, photo.fileName);
  if (photo.jsonPath) {
    await deleteFile(photo.jsonPath, photo.jsonSha, `${photo.id}.json`);
  }
}

/**
 * Gera o conteúdo formatado de config.js
 */
export function serializeConfigJs(configObj) {
  const cleanConfig = {
    github: configObj.github,
    event: configObj.event,
    auth: configObj.auth,
    slideshow: configObj.slideshow,
    upload: configObj.upload
  };

  return `/**
 * Configuração do Mural de Fotos Colaborativo
 * Atualizado pelo Painel do Organizador em ${new Date().toLocaleString('pt-BR')}
 */
window.MURAL_CONFIG = ${JSON.stringify(cleanConfig, null, 2)};
`;
}

/**
 * Salva o arquivo config.js atualizado diretamente no repositório GitHub.
 */
export async function saveConfigToGitHub(github, token, configObj) {
  if (!token) {
    throw new Error('Conecte seu token do GitHub na aba 1 antes de salvar no repositório.');
  }

  const url = `${API_BASE}/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}/contents/config.js`;

  // Busca SHA atual se config.js já existir
  let existingSha = undefined;
  const checkRes = await fetch(`${url}?ref=${encodeURIComponent(github.branch || 'main')}`, {
    headers: buildHeaders(token),
    cache: 'no-store'
  });

  if (checkRes.ok) {
    const data = await checkRes.json();
    existingSha = data.sha;
  }

  const contentJs = serializeConfigJs(configObj);
  const putRes = await fetch(url, {
    method: 'PUT',
    headers: buildHeaders(token, true),
    body: JSON.stringify({
      message: '⚙️ Atualizar configuração e personalização do mural',
      content: utf8ToBase64(contentJs),
      sha: existingSha,
      branch: github.branch || 'main'
    })
  });

  if (!putRes.ok) {
    const err = await putRes.json().catch(() => ({}));
    throw new Error(err.message || `Falha ao atualizar config.js (HTTP ${putRes.status}).`);
  }

  return true;
}
