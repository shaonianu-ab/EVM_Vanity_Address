import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function makeElement() {
  return {
    addEventListener(type, handler) {
      this.listeners[type] = handler;
    },
    disabled: false,
    hidden: false,
    listeners: {},
    max: "",
    remove() {},
    replaceChildren(...children) {
      this.children = children;
      this.textContent = children.map((child) => child.textContent || "").join("");
    },
    select() {},
    setAttribute() {},
    style: {},
    textContent: "",
    value: "",
  };
}

const elements = new Map();
for (const selector of [
  "#vanity-form",
  "#pattern",
  "#workers",
  "#decrement-workers",
  "#increment-workers",
  "#cpu-note",
  "#pattern-error",
  "#error-message",
  "#start-button",
  "#stop-button",
  "#difficulty",
  "#generated",
  "#fifty-percent",
  "#speed",
  "#status",
  "#progress-fill",
  "#progress-text",
  "#result-card",
  "#example-address",
  "#result-address",
  "#result-private-key-safe",
  "#result-private-key-last-six",
]) {
  elements.set(selector, makeElement());
}

let workerCreations = 0;
let selectedPosition = "suffix";

const sandbox = {
  Blob,
  Error,
  Intl,
  Number,
  RegExp,
  Set,
  URL: {
    createObjectURL() {
      return "blob:test";
    },
    revokeObjectURL() {},
  },
  Worker: class {
    constructor() {
      workerCreations += 1;
    }
  },
  document: {
    createElement() {
      return makeElement();
    },
    execCommand() {
      return true;
    },
    querySelector(selector) {
      if (selector.startsWith('input[name="')) {
        return { value: selector.includes("position") ? selectedPosition : "yes" };
      }
      return elements.get(selector) || makeElement();
    },
    querySelectorAll() {
      return [];
    },
    body: {
      appendChild() {},
    },
  },
  globalThis: {},
  history: {},
  navigator: {
    hardwareConcurrency: 8,
  },
  performance: {
    now() {
      return 0;
    },
  },
  window: {
    addEventListener() {},
    clearInterval() {},
    setInterval() {
      return 1;
    },
  },
};

sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(new URL("../static/app.js", import.meta.url), "utf8"), sandbox);

const form = elements.get("#vanity-form");
const pattern = elements.get("#pattern");
const patternError = elements.get("#pattern-error");
const example = elements.get("#example-address");
const error = elements.get("#error-message");

assert.equal(JSON.stringify(sandbox.invalidEvmAddressChars("eth-0000")), JSON.stringify(["t", "h", "-"]));
assert.equal(sandbox.validatePattern("Cafe", true), "Cafe");
assert.equal(sandbox.validatePattern("", false), "");
assert.equal(sandbox.estimateDifficulty("Cafe", true).toString(), String((16 ** 4) * (2 ** 4)));
assert.throws(
  () => sandbox.validatePattern("0xCafe", true),
  /不能包含：x/,
);
assert.throws(
  () => sandbox.validatePattern("hello", true),
  /EVM 地址只允许十六进制字符 0-9 和 a-f，不能包含：h l o/,
);

pattern.value = "beaf";
selectedPosition = "prefix";
sandbox.updatePatternFeedback();
assert.equal(patternError.textContent, "");
assert.equal(example.children.filter((child) => child.className.includes("highlight")).length, 4);
assert.equal(example.children.slice(2, 6).every((child) => child.className.includes("highlight")), true);
assert.equal(example.children.slice(2, 6).map((child) => child.textContent).join(""), "beaf");

selectedPosition = "suffix";
sandbox.updatePatternFeedback();
assert.equal(example.children.slice(-4).every((child) => child.className.includes("highlight")), true);
assert.equal(example.children.slice(-4).map((child) => child.textContent).join(""), "beaf");

pattern.value = "eth";
form.listeners.submit({ preventDefault() {} });

assert.equal(workerCreations, 0);
assert.match(patternError.textContent, /不能包含：t h/);
assert.equal(error.textContent, "");

console.log("app validation ok");
