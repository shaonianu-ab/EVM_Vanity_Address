globalThis.VANITY_WORKER_SOURCE = String.raw`
var MASK_64 = (1n << 64n) - 1n;
var SECP256K1_P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
var SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
var SECP256K1_GX = 55066263022277343669578718895168534326250603453777594175500187360389116729240n;
var SECP256K1_GY = 32670510020758816978083085130507043184471273380659243275938904335757337482424n;
var INF = [0n, 1n, 0n];
var HEX = "0123456789abcdef";

var KECCAK_ROUNDS = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n
];

var KECCAK_ROTATIONS = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14]
];

var encoder = new TextEncoder();
var precomputedTable = null;
var active = false;
var settings = null;
var progressCount = 0;

function mod(value) {
  var result = value % SECP256K1_P;
  return result >= 0n ? result : result + SECP256K1_P;
}

function modPow(base, exponent, modulus) {
  var result = 1n;
  var value = base % modulus;
  var power = exponent;
  while (power > 0n) {
    if (power & 1n) {
      result = (result * value) % modulus;
    }
    value = (value * value) % modulus;
    power >>= 1n;
  }
  return result;
}

function rotl64(value, shift) {
  var amount = BigInt(shift % 64);
  if (amount === 0n) {
    return value & MASK_64;
  }
  return ((value << amount) | (value >> (64n - amount))) & MASK_64;
}

function keccakF1600(state) {
  for (var round = 0; round < KECCAK_ROUNDS.length; round += 1) {
    var columns = new Array(5);
    var deltas = new Array(5);
    for (var x = 0; x < 5; x += 1) {
      columns[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
    }
    for (x = 0; x < 5; x += 1) {
      deltas[x] = columns[(x + 4) % 5] ^ rotl64(columns[(x + 1) % 5], 1);
    }
    for (x = 0; x < 5; x += 1) {
      for (var y = 0; y < 5; y += 1) {
        state[x + 5 * y] = (state[x + 5 * y] ^ deltas[x]) & MASK_64;
      }
    }

    var shifted = new Array(25).fill(0n);
    for (x = 0; x < 5; x += 1) {
      for (y = 0; y < 5; y += 1) {
        shifted[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(state[x + 5 * y], KECCAK_ROTATIONS[x][y]);
      }
    }

    for (y = 0; y < 5; y += 1) {
      var row = [
        shifted[5 * y],
        shifted[1 + 5 * y],
        shifted[2 + 5 * y],
        shifted[3 + 5 * y],
        shifted[4 + 5 * y]
      ];
      for (x = 0; x < 5; x += 1) {
        state[x + 5 * y] = (row[x] ^ ((~row[(x + 1) % 5]) & row[(x + 2) % 5])) & MASK_64;
      }
    }

    state[0] = (state[0] ^ KECCAK_ROUNDS[round]) & MASK_64;
  }
}

function laneFromBytes(bytes, offset) {
  var value = 0n;
  for (var i = 0; i < 8; i += 1) {
    value |= BigInt(bytes[offset + i]) << BigInt(8 * i);
  }
  return value;
}

function writeLane(bytes, offset, value) {
  var lane = value;
  for (var i = 0; i < 8; i += 1) {
    bytes[offset + i] = Number(lane & 0xffn);
    lane >>= 8n;
  }
}

function keccak256(data) {
  var rate = 136;
  var state = new Array(25).fill(0n);
  var offset = 0;

  while (offset + rate <= data.length) {
    for (var lane = 0; lane < rate / 8; lane += 1) {
      state[lane] = (state[lane] ^ laneFromBytes(data, offset + lane * 8)) & MASK_64;
    }
    keccakF1600(state);
    offset += rate;
  }

  var finalBlock = new Uint8Array(rate);
  finalBlock.set(data.slice(offset));
  finalBlock[data.length - offset] = 0x01;
  finalBlock[rate - 1] ^= 0x80;
  for (lane = 0; lane < rate / 8; lane += 1) {
    state[lane] = (state[lane] ^ laneFromBytes(finalBlock, lane * 8)) & MASK_64;
  }
  keccakF1600(state);

  var output = new Uint8Array(32);
  var written = 0;
  while (written < 32) {
    for (lane = 0; lane < rate / 8 && written < 32; lane += 1) {
      var laneBytes = new Uint8Array(8);
      writeLane(laneBytes, 0, state[lane]);
      var take = Math.min(8, 32 - written);
      output.set(laneBytes.slice(0, take), written);
      written += take;
    }
    if (written < 32) {
      keccakF1600(state);
    }
  }
  return output;
}

function bytesToHex(bytes) {
  var output = "";
  for (var i = 0; i < bytes.length; i += 1) {
    output += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
  }
  return output;
}

function bytesToBigInt(bytes) {
  var value = 0n;
  for (var i = 0; i < bytes.length; i += 1) {
    value = (value << 8n) | BigInt(bytes[i]);
  }
  return value;
}

function bigIntToBytes32(value) {
  var output = new Uint8Array(32);
  var current = value;
  for (var i = 31; i >= 0; i -= 1) {
    output[i] = Number(current & 0xffn);
    current >>= 8n;
  }
  return output;
}

function privateKeyPartsFromBytes(bytes) {
  var safe = "0x";
  var last = "";
  var index = 0;
  for (var i = 0; i < bytes.length; i += 1) {
    var chars = [HEX[bytes[i] >> 4], HEX[bytes[i] & 15]];
    for (var j = 0; j < chars.length; j += 1) {
      if (index < 58) {
        safe += chars[j];
      } else {
        last += chars[j];
      }
      index += 1;
    }
  }
  return {
    private_key_safe_part: safe,
    private_key_last_six: last
  };
}

function jacobianDouble(point) {
  var x = point[0];
  var y = point[1];
  var z = point[2];
  if (z === 0n || y === 0n) {
    return INF;
  }
  var y2 = mod(y * y);
  var s = mod(4n * x * y2);
  var m = mod(3n * x * x);
  var x3 = mod(m * m - 2n * s);
  var y4 = mod(y2 * y2);
  var y3 = mod(m * (s - x3) - 8n * y4);
  var z3 = mod(2n * y * z);
  return [x3, y3, z3];
}

function jacobianAddAffine(point, affine) {
  if (affine === null) {
    return point;
  }
  var x1 = point[0];
  var y1 = point[1];
  var z1 = point[2];
  var x2 = affine[0];
  var y2 = affine[1];
  if (z1 === 0n) {
    return [x2, y2, 1n];
  }

  var z1z1 = mod(z1 * z1);
  var u2 = mod(x2 * z1z1);
  var s2 = mod(y2 * z1 * z1z1);
  var h = mod(u2 - x1);
  var r = mod(s2 - y1);

  if (h === 0n) {
    if (r === 0n) {
      return jacobianDouble(point);
    }
    return INF;
  }

  var hh = mod(h * h);
  var hhh = mod(h * hh);
  var v = mod(x1 * hh);
  var x3 = mod(r * r - hhh - 2n * v);
  var y3 = mod(r * (v - x3) - y1 * hhh);
  var z3 = mod(z1 * h);
  return [x3, y3, z3];
}

function jacobianToAffine(point) {
  var x = point[0];
  var y = point[1];
  var z = point[2];
  if (z === 0n) {
    return null;
  }
  var zInv = modPow(z, SECP256K1_P - 2n, SECP256K1_P);
  var zInv2 = mod(zInv * zInv);
  var zInv3 = mod(zInv2 * zInv);
  return [mod(x * zInv2), mod(y * zInv3)];
}

function buildPrecomputeTable() {
  var table = [];
  var base = [SECP256K1_GX, SECP256K1_GY];
  for (var rowIndex = 0; rowIndex < 64; rowIndex += 1) {
    var row = [null];
    var acc = INF;
    for (var digit = 1; digit < 16; digit += 1) {
      acc = jacobianAddAffine(acc, base);
      row.push(jacobianToAffine(acc));
    }
    table.push(row);

    var baseJacobian = [base[0], base[1], 1n];
    for (var shift = 0; shift < 4; shift += 1) {
      baseJacobian = jacobianDouble(baseJacobian);
    }
    base = jacobianToAffine(baseJacobian);
  }
  return table;
}

function publicKeyFromPrivateScalar(privateKey, table) {
  if (privateKey <= 0n || privateKey >= SECP256K1_N) {
    throw new Error("Private key is outside secp256k1 range");
  }

  var point = INF;
  var value = privateKey;
  var index = 0;
  while (value > 0n) {
    var digit = Number(value & 0xfn);
    if (digit !== 0) {
      point = jacobianAddAffine(point, table[index][digit]);
    }
    value >>= 4n;
    index += 1;
  }

  var affine = jacobianToAffine(point);
  if (affine === null) {
    throw new Error("Invalid secp256k1 point");
  }

  var output = new Uint8Array(64);
  output.set(bigIntToBytes32(affine[0]), 0);
  output.set(bigIntToBytes32(affine[1]), 32);
  return output;
}

function checksumAddress(addressHex) {
  var normalized = addressHex.toLowerCase().replace(/^0x/, "");
  var digest = bytesToHex(keccak256(encoder.encode(normalized)));
  var output = "";
  for (var i = 0; i < normalized.length; i += 1) {
    var char = normalized[i];
    if ("abcdef".indexOf(char) !== -1 && parseInt(digest[i], 16) >= 8) {
      output += char.toUpperCase();
    } else {
      output += char;
    }
  }
  return "0x" + output;
}

function privateKeyScalarToAddress(privateKey, table) {
  var publicKey = publicKeyFromPrivateScalar(privateKey, table);
  var digest = keccak256(publicKey);
  var addressHex = bytesToHex(digest.slice(12));
  return checksumAddress(addressHex);
}

function randomPrivateKey() {
  var bytes = new Uint8Array(32);
  while (true) {
    crypto.getRandomValues(bytes);
    var scalar = bytesToBigInt(bytes);
    if (scalar > 0n && scalar < SECP256K1_N) {
      return { bytes: new Uint8Array(bytes), scalar: scalar };
    }
  }
}

function matchesAddress(address, pattern, position, caseSensitive) {
  var targetAddressBody = address.slice(2);
  var target = caseSensitive ? targetAddressBody : targetAddressBody.toLowerCase();
  var needle = caseSensitive ? pattern : pattern.toLowerCase();
  return position === "prefix" ? target.startsWith(needle) : target.endsWith(needle);
}

function processBatch() {
  if (!active || settings === null) {
    return;
  }
  if (precomputedTable === null) {
    precomputedTable = buildPrecomputeTable();
  }

  var batchSize = 32;
  for (var i = 0; i < batchSize && active; i += 1) {
    var key = randomPrivateKey();
    var address = privateKeyScalarToAddress(key.scalar, precomputedTable);
    progressCount += 1;
    if (matchesAddress(address, settings.pattern, settings.position, settings.caseSensitive)) {
      var parts = privateKeyPartsFromBytes(key.bytes);
      active = false;
      self.postMessage({
        type: "found",
        count: progressCount,
        result: {
          address: address,
          private_key_safe_part: parts.private_key_safe_part,
          private_key_last_six: parts.private_key_last_six,
          worker: settings.workerId
        }
      });
      progressCount = 0;
      return;
    }
  }

  if (progressCount >= 64) {
    self.postMessage({ type: "progress", count: progressCount });
    progressCount = 0;
  }
  setTimeout(processBatch, 0);
}

self.onmessage = function(event) {
  var message = event.data || {};
  if (message.type === "start") {
    settings = {
      pattern: message.pattern,
      position: message.position,
      caseSensitive: Boolean(message.caseSensitive),
      workerId: message.workerId
    };
    progressCount = 0;
    active = true;
    setTimeout(processBatch, 0);
  }
  if (message.type === "stop") {
    active = false;
    settings = null;
    progressCount = 0;
  }
};

self.__vanityTest = {
  keccak256Hex: function(text) {
    return bytesToHex(keccak256(encoder.encode(text)));
  },
  checksumAddress: checksumAddress,
  privateKeyHexToAddress: function(hex) {
    var normalized = hex.toLowerCase().replace(/^0x/, "");
    if (normalized.length === 0) {
      throw new Error("Private key is required");
    }
    if (precomputedTable === null) {
      precomputedTable = buildPrecomputeTable();
    }
    return privateKeyScalarToAddress(BigInt("0x" + normalized), precomputedTable);
  },
  splitPrivateKeyHexForSafeOutput: function(hex) {
    var normalized = hex.toLowerCase().replace(/^0x/, "").padStart(64, "0");
    var bytes = new Uint8Array(32);
    for (var i = 0; i < 32; i += 1) {
      bytes[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
    }
    return privateKeyPartsFromBytes(bytes);
  },
  matchesAddress: matchesAddress
};
`;
