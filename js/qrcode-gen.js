/**
 * Gerador de QR Code 100% Pure JS (ISO/IEC 18004, Byte Mode, Versões 1–20, EC-L/M)
 * + Gerador de Cartão de Mesa Imprimível em PNG para o Evento.
 * Zero dependências externas — funciona mesmo offline!
 */

// Tabelas GF(256) com polinômio primitivo 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    for (let j = 0; j < ecCount - 1; j++) {
      res[j] = res[j + 1];
    }
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

// Versões 1..20 para nível de correção L (capacidade ideal para URLs + Links Mágicos)
// Formato: [totalDataCodewords, ecCodewordsPerBlock, numBlocksGroup1, dataPerBlockG1, numBlocksGroup2, dataPerBlockG2]
const VERSION_TABLE_L = [
  null,
  [19, 7, 1, 19, 0, 0],
  [34, 10, 1, 34, 0, 0],
  [55, 15, 1, 55, 0, 0],
  [80, 20, 1, 80, 0, 0],
  [108, 26, 1, 108, 0, 0],
  [136, 18, 2, 68, 0, 0],
  [156, 20, 2, 78, 0, 0],
  [194, 24, 2, 97, 0, 0],
  [232, 30, 2, 116, 0, 0],
  [274, 18, 2, 68, 2, 69],
  [324, 20, 4, 81, 0, 0],
  [370, 24, 2, 92, 2, 93],
  [428, 26, 4, 107, 0, 0],
  [461, 30, 3, 115, 1, 116],
  [523, 22, 5, 87, 1, 88],
  [589, 24, 5, 98, 1, 99],
  [647, 28, 1, 107, 5, 108],
  [721, 30, 5, 120, 1, 121],
  [795, 28, 3, 113, 4, 114],
  [861, 28, 3, 107, 5, 108]
];

const ALIGNMENT_CENTERS = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90]
];

// Format info bits para EC Level L (01) e máscaras 0..7 já com BCH + máscara 0x5412
const FORMAT_BITS_L = [
  0x77c4, 0x72f3, 0x7daa, 0x789d,
  0x662f, 0x6318, 0x6c41, 0x6976
];

// Version info bits (18 bits) para versões 7..20
const VERSION_BITS = {
  7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3,
  11: 0x0bbf6, 12: 0x0c762, 13: 0x0d847, 14: 0x0e60d,
  15: 0x0f928, 16: 0x10b78, 17: 0x1145d, 18: 0x12a17,
  19: 0x13532, 20: 0x149a6
};

function chooseVersion(byteLen) {
  for (let v = 1; v <= 20; v++) {
    const capBytes = VERSION_TABLE_L[v][0];
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    const maxDataBytes = Math.floor((capBytes * 8 - headerBits) / 8);
    if (byteLen <= maxDataBytes) return v;
  }
  throw new Error('Texto longo demais para QR Code.');
}

function encodeCodewords(bytes, version) {
  const [totalDataCw, ecPerBlock, b1, d1, b2, d2] = VERSION_TABLE_L[version];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  // Terminator (até 4 zeros)
  const totalBits = totalDataCw * 8;
  const termLen = Math.min(4, totalBits - bits.length);
  pushBits(0, termLen);

  // Alinhamento em múltiplo de 8
  while (bits.length % 8 !== 0) bits.push(0);

  // Converte para bytes
  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataCw.push(b);
  }

  // Pad bytes alternados 0xEC, 0x11
  let padToggle = 0;
  while (dataCw.length < totalDataCw) {
    dataCw.push(padToggle === 0 ? 0xec : 0x11);
    padToggle ^= 1;
  }

  // Divide em blocos e calcula Reed-Solomon
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let i = 0; i < b1; i++) {
    const block = dataCw.slice(offset, offset + d1);
    offset += d1;
    dataBlocks.push(block);
    ecBlocks.push(rsRemainder(block, ecPerBlock));
  }
  for (let i = 0; i < b2; i++) {
    const block = dataCw.slice(offset, offset + d2);
    offset += d2;
    dataBlocks.push(block);
    ecBlocks.push(rsRemainder(block, ecPerBlock));
  }

  // Interleaving dos blocos de dados e de correção
  const finalCw = [];
  const maxDataLen = Math.max(d1, d2);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) finalCw.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      finalCw.push(ec[i]);
    }
  }

  return finalCw;
}

function buildMatrix(version, codewords) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    }
  };

  // Finder patterns + separadores
  const drawFinder = (top, left) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inBorder = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inBorder &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFunc(rr, cc, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    if (!isFunc[6][i]) setFunc(6, i, dark);
    if (!isFunc[i][6]) setFunc(i, 6, dark);
  }

  // Alignment patterns (pula apenas os 3 cantos que coincidem com os Finder Patterns)
  const centers = ALIGNMENT_CENTERS[version];
  const lastIdx = centers.length - 1;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === lastIdx) || (i === lastIdx && j === 0)) {
        continue;
      }
      const cr = centers[i];
      const cc = centers[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserva áreas de Format Info + Dark Module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  setFunc(size - 8, 8, true); // Dark module obrigatório

  // Version info (versões >= 7)
  if (version >= 7) {
    const vBits = VERSION_BITS[version];
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Preenche os bits de dados em ziguezague
  const allBits = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) {
      allBits.push((cw >>> b) & 1);
    }
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Pula coluna de timing
    for (let vert = 0; vert < size; vert++) {
      const row = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        if (!isFunc[row][col]) {
          modules[row][col] = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
        }
      }
    }
    upward = !upward;
  }

  // Testa as 8 máscaras e escolhe a de menor penalidade
  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = null;

  for (let mask = 0; mask < 8; mask++) {
    const grid = modules.map((row) => Uint8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && shouldMask(mask, r, c)) {
          grid[r][c] ^= 1;
        }
      }
    }
    applyFormatBits(grid, size, FORMAT_BITS_L[mask]);
    const score = computePenalty(grid, size);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestGrid = grid;
    }
  }

  return { size, grid: bestGrid, version, mask: bestMask };
}

function shouldMask(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyFormatBits(grid, size, fmt) {
  // Bit 14 (MSB) -> Bit 0 (LSB)
  const bit = (i) => (fmt >>> i) & 1;

  // Ao redor do finder superior esquerdo
  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = coords1[i];
    grid[r][c] = bit(14 - i);
  }

  // Inferior esquerdo + superior direito
  for (let i = 0; i < 7; i++) {
    grid[size - 1 - i][8] = bit(14 - i);
  }
  for (let i = 0; i < 8; i++) {
    grid[8][size - 8 + i] = bit(7 - i);
  }
}

function computePenalty(grid, size) {
  let score = 0;
  // Regra 1: sequências horizontais e verticais >= 5
  for (let r = 0; r < size; r++) {
    let runH = 1;
    let runV = 1;
    for (let c = 1; c < size; c++) {
      if (grid[r][c] === grid[r][c - 1]) {
        runH++;
        if (runH === 5) score += 3;
        else if (runH > 5) score += 1;
      } else {
        runH = 1;
      }
      if (grid[c][r] === grid[c - 1][r]) {
        runV++;
        if (runV === 5) score += 3;
        else if (runV > 5) score += 1;
      } else {
        runV = 1;
      }
    }
  }
  // Regra 2: blocos 2x2
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        score += 3;
      }
    }
  }
  return score;
}

export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  const version = chooseVersion(bytes.length);
  const codewords = encodeCodewords(bytes, version);
  return buildMatrix(version, codewords);
}

/**
 * Desenha o QR Code nítido em um elemento <canvas>.
 */
export function renderQrToCanvas(canvas, text, options = {}) {
  if (!canvas || !text) return;
  const fg = options.fg || '#231E1A';
  const bg = options.bg || '#FFFFFF';
  const quietZone = options.quietZone ?? 4;

  const { size, grid } = generateQrMatrix(text);
  const totalModules = size + quietZone * 2;
  const pixelSize = options.size || canvas.width || 240;

  // Ajusta resolução interna para ficar perfeitamente nítido sem borrado
  const scale = Math.max(2, Math.floor(pixelSize / totalModules));
  const actualSize = totalModules * scale;
  canvas.width = actualSize;
  canvas.height = actualSize;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, actualSize, actualSize);
  ctx.fillStyle = fg;

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c]) {
        ctx.fillRect((c + quietZone) * scale, (r + quietZone) * scale, scale, scale);
      }
    }
  }
}

/**
 * Gera um elegante Cartão de Mesa imprimível (PNG 1200x1600) para colocar nas mesas do evento.
 */
export function createPrintableTableCard({
  subtitle = 'Mural de Memórias',
  title = 'Nosso Grande Dia',
  date = '',
  qrText = '',
  pinCode = ''
}) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 1600;
  const ctx = canvas.getContext('2d');

  // Fundo marfim quente
  ctx.fillStyle = '#FAF7F2';
  ctx.fillRect(0, 0, 1200, 1600);

  // Moldura dupla dourada editorial
  ctx.strokeStyle = '#B68D40';
  ctx.lineWidth = 4;
  ctx.strokeRect(54, 54, 1092, 1492);

  ctx.strokeStyle = 'rgba(182, 141, 64, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(72, 72, 1056, 1456);

  // Ornamento superior
  ctx.fillStyle = '#B68D40';
  ctx.beginPath();
  ctx.moveTo(600, 140);
  ctx.lineTo(614, 158);
  ctx.lineTo(600, 176);
  ctx.lineTo(586, 158);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(182, 141, 64, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(430, 158);
  ctx.lineTo(568, 158);
  ctx.moveTo(632, 158);
  ctx.lineTo(770, 158);
  ctx.stroke();

  // Subtítulo
  ctx.textAlign = 'center';
  ctx.fillStyle = '#B68D40';
  ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(subtitle.toUpperCase().split('').join(' '), 600, 245);

  // Título do evento
  ctx.fillStyle = '#26211D';
  ctx.font = '500 84px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, 600, 350, 960);

  if (date) {
    ctx.fillStyle = '#6E6359';
    ctx.font = '400 30px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(date, 600, 415);
  }

  // Caixa branca para o QR Code
  const qrBoxSize = 620;
  const qrBoxX = (1200 - qrBoxSize) / 2;
  const qrBoxY = 485;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
  ctx.strokeStyle = '#E5DAC8';
  ctx.lineWidth = 2;
  ctx.strokeRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);

  // Renderiza o QR Code
  const qrCanvas = document.createElement('canvas');
  renderQrToCanvas(qrCanvas, qrText, { size: 540, fg: '#231E1A', bg: '#FFFFFF', quietZone: 3 });
  const pad = (qrBoxSize - qrCanvas.width) / 2;
  ctx.drawImage(qrCanvas, qrBoxX + pad, qrBoxY + pad);

  // Instruções para os convidados
  ctx.fillStyle = '#26211D';
  ctx.font = '600 44px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('Compartilhe seus momentos conosco!', 600, 1210);

  ctx.fillStyle = '#6E6359';
  ctx.font = '400 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('1. Aponte a câmera do seu celular para o QR Code', 600, 1278);
  ctx.fillText('2. Tire uma foto ou escolha da sua galeria', 600, 1326);
  ctx.fillText('3. Escreva uma dedicatória e publique no mural', 600, 1374);

  if (pinCode) {
    ctx.fillStyle = '#B68D40';
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`PIN do Evento: ${pinCode}`, 600, 1455);
  } else {
    ctx.fillStyle = '#B68D40';
    ctx.font = 'italic 32px "Cormorant Garamond", Georgia, serif';
    ctx.fillText('✦ Cada clique se torna uma lembrança eterna ✦', 600, 1455);
  }

  return canvas.toDataURL('image/png');
}
