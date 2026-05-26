import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const sourceFile = readFileSync(new URL("../static/worker-source.js", import.meta.url), "utf8");
const match = sourceFile.match(/String\.raw`([\s\S]*)`;\s*$/);

assert.ok(match, "worker source should be embedded as a String.raw template");

const sandbox = {
  BigInt,
  TextEncoder,
  Uint8Array,
  Array,
  Boolean,
  Error,
  Math,
  Number,
  RegExp,
  String,
  crypto: {
    getRandomValues() {
      throw new Error("random generation is not used in vector tests");
    },
  },
  parseInt,
  setTimeout() {},
  self: {},
};

vm.createContext(sandbox);
vm.runInContext(match[1], sandbox);

const api = sandbox.self.__vanityTest;

assert.equal(
  api.keccak256Hex(""),
  "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470",
);

assert.equal(
  api.checksumAddress("52908400098527886e0f7030069857d2e4169ee7"),
  "0x52908400098527886E0F7030069857D2E4169EE7",
);

assert.equal(
  api.privateKeyHexToAddress("1"),
  "0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf",
);

assert.equal(
  api.privateKeyHexToAddress("ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"),
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
);

const parts = api.splitPrivateKeyHexForSafeOutput("1");
assert.equal(parts.private_key_safe_part, "0x" + "0".repeat(58));
assert.equal(parts.private_key_last_six, "000001");
assert.equal(parts.private_key_safe_part + parts.private_key_last_six, "0x" + "0".repeat(63) + "1");

assert.equal(
  api.matchesAddress("0xdead000000000000000000000000000000000000", "dead", "prefix", true),
  true,
);
assert.equal(
  api.matchesAddress("0xDEAD000000000000000000000000000000000000", "dead", "prefix", true),
  false,
);
assert.equal(
  api.matchesAddress("0xDEAD000000000000000000000000000000000000", "dead", "prefix", false),
  true,
);
assert.equal(
  api.matchesAddress("0x000000000000000000000000000000000000dead", "dead", "suffix", false),
  true,
);

console.log("crypto vectors ok");
