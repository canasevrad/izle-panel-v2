type QrVersionSpec = {
  totalDataCodewords: number;
  ecCodewordsPerBlock: number;
  blocksGroup1: number;
  dataCodewordsGroup1: number;
  blocksGroup2: number;
  dataCodewordsGroup2: number;
  alignmentPositions: number[];
};

const QR_VERSION_SPECS_L: Record<number, QrVersionSpec> = {
  1: {
    totalDataCodewords: 19,
    ecCodewordsPerBlock: 7,
    blocksGroup1: 1,
    dataCodewordsGroup1: 19,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [],
  },
  2: {
    totalDataCodewords: 34,
    ecCodewordsPerBlock: 10,
    blocksGroup1: 1,
    dataCodewordsGroup1: 34,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [6, 18],
  },
  3: {
    totalDataCodewords: 55,
    ecCodewordsPerBlock: 15,
    blocksGroup1: 1,
    dataCodewordsGroup1: 55,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [6, 22],
  },
  4: {
    totalDataCodewords: 80,
    ecCodewordsPerBlock: 20,
    blocksGroup1: 1,
    dataCodewordsGroup1: 80,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [6, 26],
  },
  5: {
    totalDataCodewords: 108,
    ecCodewordsPerBlock: 26,
    blocksGroup1: 1,
    dataCodewordsGroup1: 108,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [6, 30],
  },
  6: {
    totalDataCodewords: 136,
    ecCodewordsPerBlock: 18,
    blocksGroup1: 2,
    dataCodewordsGroup1: 68,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [6, 34],
  },
  7: {
    totalDataCodewords: 156,
    ecCodewordsPerBlock: 20,
    blocksGroup1: 2,
    dataCodewordsGroup1: 78,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [6, 22, 38],
  },
  8: {
    totalDataCodewords: 194,
    ecCodewordsPerBlock: 24,
    blocksGroup1: 2,
    dataCodewordsGroup1: 97,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [6, 24, 42],
  },
  9: {
    totalDataCodewords: 232,
    ecCodewordsPerBlock: 30,
    blocksGroup1: 2,
    dataCodewordsGroup1: 116,
    blocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentPositions: [6, 26, 46],
  },
  10: {
    totalDataCodewords: 274,
    ecCodewordsPerBlock: 18,
    blocksGroup1: 2,
    dataCodewordsGroup1: 68,
    blocksGroup2: 2,
    dataCodewordsGroup2: 69,
    alignmentPositions: [6, 28, 50],
  },
};

function buildGaloisTables(): { exp: number[]; log: number[] } {
  const exp = new Array<number>(512).fill(0);
  const log = new Array<number>(256).fill(0);
  let val = 1;
  for (let i = 0; i < 255; i += 1) {
    exp[i] = val;
    log[val] = i;
    val <<= 1;
    if ((val & 0x100) !== 0) {
      val ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    exp[i] = exp[i - 255];
  }
  return { exp, log };
}

const GF_TABLES = buildGaloisTables();

function gfMul(x: number, y: number): number {
  if (x === 0 || y === 0) return 0;
  return GF_TABLES.exp[(GF_TABLES.log[x] + GF_TABLES.log[y]) % 255];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const nextPoly = new Array<number>(poly.length + 1).fill(0);
    const factor = GF_TABLES.exp[i];
    for (let j = 0; j < poly.length; j += 1) {
      nextPoly[j] ^= poly[j];
      nextPoly[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = nextPoly;
  }
  return poly;
}

function rsRemainder(data: number[], degree: number): number[] {
  const gen = rsGeneratorPoly(degree);
  const rem = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < degree; i += 1) {
      rem[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return rem;
}

function bchFormatBits(ecLevelBits: number, mask: number): number {
  const data = ((ecLevelBits << 3) | mask) << 10;
  let rem = data;
  for (let i = 14; i >= 10; i -= 1) {
    if (((rem >> i) & 1) !== 0) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((((ecLevelBits << 3) | mask) << 10) | rem) ^ 0x5412;
}

function bchVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if (((rem >> i) & 1) !== 0) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function evaluateMaskBit(mask: number, r: number, c: number): boolean {
  if (mask === 0) return (r + c) % 2 === 0;
  if (mask === 1) return r % 2 === 0;
  if (mask === 2) return c % 3 === 0;
  if (mask === 3) return (r + c) % 3 === 0;
  if (mask === 4) return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
  if (mask === 5) return ((r * c) % 2) + ((r * c) % 3) === 0;
  if (mask === 6) return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
  return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
}

function computePenalty(grid: boolean[][]): number {
  const size = grid.length;
  let score = 0;

  for (let r = 0; r < size; r += 1) {
    let runColor = grid[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (grid[r][c] === runColor) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = grid[r][c];
        runLen = 1;
      }
    }
  }

  for (let c = 0; c < size; c += 1) {
    let runColor = grid[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (grid[r][c] === runColor) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = grid[r][c];
        runLen = 1;
      }
    }
  }

  return score;
}

export function encodeQrMatrix(text: string): boolean[][] | null {
  const payload = Array.from(new TextEncoder().encode(text));

  let chosenVersion = 0;
  for (let ver = 1; ver <= 10; ver += 1) {
    const spec = QR_VERSION_SPECS_L[ver];
    const lenBits = ver <= 9 ? 8 : 16;
    const neededBits = 4 + lenBits + payload.length * 8;
    if (neededBits <= spec.totalDataCodewords * 8) {
      chosenVersion = ver;
      break;
    }
  }

  if (chosenVersion === 0) {
    return null;
  }

  const spec = QR_VERSION_SPECS_L[chosenVersion];
  const lenBits = chosenVersion <= 9 ? 8 : 16;
  const bits: number[] = [];

  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(payload.length, lenBits);
  for (const byte of payload) {
    pushBits(byte, 8);
  }

  const capacityBits = spec.totalDataCodewords * 8;
  pushBits(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) {
      val = (val << 1) | bits[i + j];
    }
    dataBytes.push(val);
  }

  let padIndex = 0;
  while (dataBytes.length < spec.totalDataCodewords) {
    dataBytes.push(padIndex % 2 === 0 ? 0xec : 0x11);
    padIndex += 1;
  }

  const blocksData: number[][] = [];
  const blocksEc: number[][] = [];
  let offset = 0;

  for (let b = 0; b < spec.blocksGroup1; b += 1) {
    const blk = dataBytes.slice(offset, offset + spec.dataCodewordsGroup1);
    offset += spec.dataCodewordsGroup1;
    blocksData.push(blk);
    blocksEc.push(rsRemainder(blk, spec.ecCodewordsPerBlock));
  }

  for (let b = 0; b < spec.blocksGroup2; b += 1) {
    const blk = dataBytes.slice(offset, offset + spec.dataCodewordsGroup2);
    offset += spec.dataCodewordsGroup2;
    blocksData.push(blk);
    blocksEc.push(rsRemainder(blk, spec.ecCodewordsPerBlock));
  }

  const interleaved: number[] = [];
  const maxDataLen = Math.max(spec.dataCodewordsGroup1, spec.dataCodewordsGroup2);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of blocksData) {
      if (i < blk.length) {
        interleaved.push(blk[i]);
      }
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (const ec of blocksEc) {
      interleaved.push(ec[i]);
    }
  }

  const finalBits: number[] = [];
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i -= 1) {
      finalBits.push((byte >> i) & 1);
    }
  }
  if (chosenVersion >= 2 && chosenVersion <= 6) {
    for (let i = 0; i < 7; i += 1) {
      finalBits.push(0);
    }
  }

  const size = chosenVersion * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const isFunc: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );

  const setFunctionModule = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = dark;
      isFunc[r][c] = true;
    }
  };

  const placeFinder = (top: number, left: number) => {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r >= 0 && r < size && c >= 0 && c < size) {
          const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
          const onBorder = dy === 0 || dy === 6 || dx === 0 || dx === 6;
          const inCenter = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
          setFunctionModule(r, c, inOuter && (onBorder || inCenter));
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    setFunctionModule(6, i, i % 2 === 0);
    setFunctionModule(i, 6, i % 2 === 0);
  }

  for (const r of spec.alignmentPositions) {
    for (const c of spec.alignmentPositions) {
      if (
        (r === 6 && c === 6) ||
        (r === 6 && c === size - 7) ||
        (r === size - 7 && c === 6)
      ) {
        continue;
      }
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dy), Math.abs(dx));
          setFunctionModule(r + dy, c + dx, dist !== 1);
        }
      }
    }
  }

  setFunctionModule(4 * chosenVersion + 9, 8, true);

  for (let i = 0; i < 9; i += 1) {
    if (!isFunc[8][i]) setFunctionModule(8, i, false);
    if (!isFunc[i][8]) setFunctionModule(i, 8, false);
  }
  for (let i = 0; i < 8; i += 1) {
    setFunctionModule(8, size - 1 - i, false);
    setFunctionModule(size - 1 - i, 8, false);
  }

  if (chosenVersion >= 7) {
    const vbits = bchVersionBits(chosenVersion);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vbits >> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunctionModule(r, c, bit);
      setFunctionModule(c, r, bit);
    }
  }

  let bitIdx = 0;
  let upward = true;
  let right = size - 1;
  while (right >= 1) {
    if (right === 6) {
      right -= 1;
    }
    for (let vert = 0; vert < size; vert += 1) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        if (!isFunc[r][c]) {
          const dark = bitIdx < finalBits.length ? finalBits[bitIdx] === 1 : false;
          modules[r][c] = dark;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
    right -= 2;
  }

  const drawFormatBits = (grid: boolean[][], mask: number) => {
    const fbits = bchFormatBits(0b01, mask);
    for (let i = 0; i < 6; i += 1) {
      grid[i][8] = ((fbits >> i) & 1) === 1;
    }
    grid[7][8] = ((fbits >> 6) & 1) === 1;
    grid[8][8] = ((fbits >> 7) & 1) === 1;
    grid[8][7] = ((fbits >> 8) & 1) === 1;
    for (let i = 9; i < 15; i += 1) {
      grid[8][14 - i] = ((fbits >> i) & 1) === 1;
    }

    for (let i = 0; i < 8; i += 1) {
      grid[8][size - 1 - i] = ((fbits >> i) & 1) === 1;
    }
    for (let i = 8; i < 15; i += 1) {
      grid[size - 15 + i][8] = ((fbits >> i) & 1) === 1;
    }
    grid[size - 8][8] = true;
  };

  let bestGrid: boolean[][] | null = null;
  let bestScore = Number.MAX_SAFE_INTEGER;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row) => [...row]);
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!isFunc[r][c] && evaluateMaskBit(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    drawFormatBits(candidate, mask);
    const score = computePenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = candidate;
    }
  }

  return bestGrid;
}

export function buildQrSvgPath(matrix: boolean[][], quietZone = 3): {
  viewBoxSize: number;
  pathData: string;
} {
  const size = matrix.length;
  const viewBoxSize = size + quietZone * 2;
  const parts: string[] = [];

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return {
    viewBoxSize,
    pathData: parts.join(''),
  };
}
