const state = {
  cpuCount: 1,
  generated: 0,
  difficulty: 1n,
  fiftyPercent: 0n,
  startedAt: 0,
  statusTimer: null,
  workerUrl: null,
  workers: [],
  running: false,
  status: "waiting",
  result: null,
  patternValid: false,
};

const numberFormat = new Intl.NumberFormat("en-US");
const exampleAddress = "0x3912c31564B7aDd6A1d276AB19a3eCeAAE7d23f2";

const elements = {
  form: document.querySelector("#vanity-form"),
  pattern: document.querySelector("#pattern"),
  workers: document.querySelector("#workers"),
  decrementWorkers: document.querySelector("#decrement-workers"),
  incrementWorkers: document.querySelector("#increment-workers"),
  cpuNote: document.querySelector("#cpu-note"),
  patternError: document.querySelector("#pattern-error"),
  error: document.querySelector("#error-message"),
  startButton: document.querySelector("#start-button"),
  stopButton: document.querySelector("#stop-button"),
  difficulty: document.querySelector("#difficulty"),
  generated: document.querySelector("#generated"),
  fiftyPercent: document.querySelector("#fifty-percent"),
  speed: document.querySelector("#speed"),
  status: document.querySelector("#status"),
  progressFill: document.querySelector("#progress-fill"),
  progressText: document.querySelector("#progress-text"),
  resultCard: document.querySelector("#result-card"),
  exampleAddress: document.querySelector("#example-address"),
  resultAddress: document.querySelector("#result-address"),
  resultPrivateKeySafe: document.querySelector("#result-private-key-safe"),
  resultPrivateKeyLastSix: document.querySelector("#result-private-key-last-six"),
};

function clampWorkers(value) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    return 1;
  }
  return Math.min(Math.max(parsed, 1), state.cpuCount);
}

function setWorkers(value) {
  elements.workers.value = String(clampWorkers(value));
}

function selectedValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
}

function setError(message) {
  elements.error.textContent = message || "";
}

function setPatternError(message) {
  elements.patternError.textContent = message || "";
}

function formatBigInt(value) {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatWhole(value) {
  if (typeof value === "bigint") {
    return formatBigInt(value);
  }
  return numberFormat.format(Math.round(Number(value) || 0));
}

function formatSpeed(value) {
  const speed = Number(value) || 0;
  if (speed >= 1000) {
    return numberFormat.format(Math.round(speed));
  }
  if (speed >= 100) {
    return speed.toFixed(0);
  }
  if (speed >= 10) {
    return speed.toFixed(1);
  }
  return speed.toFixed(2);
}

function statusLabel(status) {
  const labels = {
    waiting: "Waiting",
    running: "Running",
    found: "Found",
    stopped: "Stopped",
  };
  return labels[status] || status;
}

function invalidEvmAddressChars(pattern) {
  const normalized = pattern.trim();
  const invalidChars = new Set();
  for (const char of normalized) {
    if (!/[0-9a-fA-F]/.test(char)) {
      invalidChars.add(char);
    }
  }
  return Array.from(invalidChars);
}

function validatePattern(pattern, requireValue = true) {
  const normalized = pattern.trim();
  if (!normalized && requireValue) {
    throw new Error("请输入靓号字符串");
  }
  if (!normalized) {
    return "";
  }

  if (normalized.length > 40) {
    throw new Error("靓号字符串不能超过 40 个十六进制字符");
  }
  const invalidChars = invalidEvmAddressChars(normalized);
  if (invalidChars.length > 0) {
    throw new Error(`EVM 地址只允许十六进制字符 0-9 和 a-f，不能包含：${invalidChars.join(" ")}`);
  }
  return normalized;
}

function estimateDifficulty(pattern, caseSensitive) {
  let difficulty = 16n ** BigInt(pattern.length);
  if (caseSensitive) {
    const letterCount = Array.from(pattern).filter((char) => "abcdefABCDEF".includes(char)).length;
    difficulty *= 2n ** BigInt(letterCount);
  }
  return difficulty;
}

function highlightRangeForPattern(pattern, position) {
  const length = Math.min(Array.from(pattern.trim()).length, 40);
  if (length === 0) {
    return { start: -1, end: -1 };
  }
  if (position === "prefix") {
    return { start: 2, end: 2 + length };
  }
  return { start: exampleAddress.length - length, end: exampleAddress.length };
}

function renderExampleHighlight(pattern, position) {
  const replacementChars = Array.from(pattern.trim()).slice(0, 40);
  const range = highlightRangeForPattern(pattern, position);
  elements.exampleAddress.replaceChildren(
    ...Array.from(exampleAddress).map((char, index) => {
      const span = document.createElement("span");
      const replacementIndex = index - range.start;
      const highlighted = index >= range.start && index < range.end;
      span.className = `address-char${highlighted ? " highlight" : ""}`;
      span.textContent = highlighted ? replacementChars[replacementIndex] : char;
      return span;
    }),
  );
}

function updatePatternFeedback() {
  const position = selectedValue("position");
  const rawPattern = elements.pattern.value;
  renderExampleHighlight(rawPattern, position);
  try {
    state.patternValid = validatePattern(rawPattern, false).length > 0;
    setPatternError("");
    updateButtons(state.running);
    return true;
  } catch (error) {
    state.patternValid = false;
    setPatternError(error.message);
    updateButtons(state.running);
    return false;
  }
}

function fiftyPercentTrials(difficulty) {
  if (difficulty <= 1n) {
    return 1n;
  }
  if (difficulty <= 1_000_000_000_000n) {
    return BigInt(Math.ceil(Math.log(0.5) / Math.log1p(-1 / Number(difficulty))));
  }
  const scale = 10_000_000_000_000_000n;
  const ln2Scaled = 6_931_471_805_599_453n;
  return (difficulty * ln2Scaled + scale - 1n) / scale;
}

function probabilityPercent(generated, difficulty) {
  if (generated <= 0) {
    return 0;
  }
  const difficultyNumber = Number(difficulty);
  if (!Number.isFinite(difficultyNumber) || difficultyNumber <= 0) {
    return 0;
  }
  return Math.min(100, (1 - Math.exp(-generated / difficultyNumber)) * 100);
}

function updateButtons(running) {
  elements.startButton.disabled = running || !state.patternValid;
  elements.stopButton.disabled = !running;
}

function updateResult(result) {
  if (!result) {
    elements.resultCard.hidden = true;
    elements.resultAddress.value = "";
    elements.resultPrivateKeySafe.value = "";
    elements.resultPrivateKeyLastSix.value = "";
    return;
  }

  elements.resultCard.hidden = false;
  elements.resultAddress.value = result.address || "";
  elements.resultPrivateKeySafe.value = result.private_key_safe_part || "";
  elements.resultPrivateKeyLastSix.value = result.private_key_last_six || "";
}

function currentElapsedSeconds() {
  if (!state.startedAt) {
    return 0;
  }
  return Math.max(0, (performance.now() - state.startedAt) / 1000);
}

function renderStatus() {
  const elapsed = currentElapsedSeconds();
  const speed = state.running && elapsed > 0 ? state.generated / elapsed : state.generated > 0 && elapsed > 0 ? state.generated / elapsed : 0;
  const probability = probabilityPercent(state.generated, state.difficulty);

  elements.difficulty.textContent = formatWhole(state.difficulty);
  elements.generated.textContent = formatWhole(state.generated);
  elements.fiftyPercent.textContent = formatWhole(state.fiftyPercent);
  elements.speed.textContent = formatSpeed(speed);
  elements.status.textContent = statusLabel(state.status);

  elements.progressFill.style.width = `${probability}%`;
  elements.progressText.textContent = `${probability.toFixed(probability < 10 ? 2 : 1)}%`;

  updateButtons(state.running);
  updateResult(state.result);
}

function clearStatusTimer() {
  if (state.statusTimer) {
    window.clearInterval(state.statusTimer);
    state.statusTimer = null;
  }
}

function stopWorkers() {
  for (const worker of state.workers) {
    worker.postMessage({ type: "stop" });
    worker.terminate();
  }
  state.workers = [];
  if (state.workerUrl) {
    URL.revokeObjectURL(state.workerUrl);
    state.workerUrl = null;
  }
  clearStatusTimer();
}

function clearSensitiveData() {
  stopWorkers();
  state.generated = 0;
  state.difficulty = 1n;
  state.fiftyPercent = 0n;
  state.startedAt = 0;
  state.running = false;
  state.status = "waiting";
  state.result = null;
  state.patternValid = false;
  elements.pattern.value = "";
  setPatternError("");
  renderExampleHighlight("", selectedValue("position"));
  renderStatus();
}

function createWorkerUrl() {
  if (!globalThis.VANITY_WORKER_SOURCE) {
    throw new Error("缺少本地 Worker 代码");
  }
  return URL.createObjectURL(new Blob([globalThis.VANITY_WORKER_SOURCE], { type: "text/javascript" }));
}

function handleWorkerMessage(event) {
  const message = event.data || {};
  if (!state.running) {
    return;
  }

  if (message.type === "progress") {
    state.generated += Number(message.count) || 0;
    return;
  }

  if (message.type === "found") {
    state.generated += Number(message.count) || 0;
    state.result = message.result || null;
    state.running = false;
    state.status = "found";
    stopWorkers();
    renderStatus();
  }
}

function handleWorkerError(error) {
  setError(error.message || "Worker 运行失败");
  state.running = false;
  state.status = "stopped";
  stopWorkers();
  renderStatus();
}

function startStatusTimer() {
  clearStatusTimer();
  state.statusTimer = window.setInterval(renderStatus, 300);
}

function startGeneration(payload) {
  stopWorkers();
  state.generated = 0;
  state.difficulty = estimateDifficulty(payload.pattern, payload.caseSensitive);
  state.fiftyPercent = fiftyPercentTrials(state.difficulty);
  state.startedAt = performance.now();
  state.running = true;
  state.status = "running";
  state.result = null;
  updateResult(null);

  state.workerUrl = createWorkerUrl();
  for (let index = 0; index < payload.workers; index += 1) {
    const worker = new Worker(state.workerUrl);
    worker.onmessage = handleWorkerMessage;
    worker.onerror = handleWorkerError;
    worker.postMessage({
      type: "start",
      pattern: payload.pattern,
      position: payload.position,
      caseSensitive: payload.caseSensitive,
      workerId: index + 1,
    });
    state.workers.push(worker);
  }

  renderStatus();
  startStatusTimer();
}

function stopGeneration() {
  if (!state.running) {
    return;
  }
  stopWorkers();
  state.running = false;
  state.status = "stopped";
  renderStatus();
}

function loadCpuInfo() {
  state.cpuCount = Math.max(1, navigator.hardwareConcurrency || 1);
  elements.workers.max = String(state.cpuCount);
  setWorkers(state.cpuCount);
  elements.cpuNote.textContent = `已识别 ${state.cpuCount} 个逻辑核心`;
}

async function copyText(text) {
  if (!text) {
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch (_error) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
}

elements.decrementWorkers.addEventListener("click", () => {
  setWorkers(Number(elements.workers.value) - 1);
});

elements.incrementWorkers.addEventListener("click", () => {
  setWorkers(Number(elements.workers.value) + 1);
});

elements.workers.addEventListener("change", () => {
  setWorkers(elements.workers.value);
});

elements.pattern.addEventListener("input", () => {
  updatePatternFeedback();
});

document.querySelectorAll('input[name="position"], input[name="case-sensitive"]').forEach((input) => {
  input.addEventListener("change", () => {
    updatePatternFeedback();
  });
});

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  setError("");

  try {
    const position = selectedValue("position");
    const pattern = validatePattern(elements.pattern.value, true);
    state.patternValid = true;
    setPatternError("");
    renderExampleHighlight(pattern, position);
    startGeneration({
      pattern,
      position,
      caseSensitive: selectedValue("case-sensitive") === "yes",
      workers: clampWorkers(elements.workers.value),
    });
  } catch (error) {
    state.patternValid = false;
    setPatternError(error.message);
    updateButtons(state.running);
  }
});

elements.stopButton.addEventListener("click", () => {
  setError("");
  stopGeneration();
});

document.querySelectorAll("[data-copy]").forEach((button) => {
  button.addEventListener("click", () => {
    const target = document.querySelector(`#${button.dataset.copy}`);
    copyText(target.value);
  });
});

window.addEventListener("pagehide", clearSensitiveData);
window.addEventListener("beforeunload", clearSensitiveData);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    clearSensitiveData();
  }
});

if ("scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}

clearSensitiveData();
loadCpuInfo();
updatePatternFeedback();
