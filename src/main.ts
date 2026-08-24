import "./styles/main.css";
import { DEFAULT_TONE, type ToneCharacter, type ToneParams } from "./nam/compiler";
import { eqMagnitudeCurve } from "./nam/eq";
import { buildNamFile, buildPreview, downloadNamFile, toneFileName } from "./nam/export";
import { PRESETS } from "./presets";
import { drawCurve } from "./ui/curve";
import { drawFreqCurve } from "./ui/freq";
import { TonePreview, type SourceType } from "./audio/preview";

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

const els = {
  eqSection: $<HTMLElement>("eq-heading").closest(".card") as HTMLElement,
  presetList: $<HTMLDivElement>("preset-list"),
  name: $<HTMLInputElement>("tone-name"),
  character: $<HTMLSelectElement>("character"),
  drive: $<HTMLInputElement>("drive"),
  driveOut: $<HTMLOutputElement>("drive-out"),
  asymmetry: $<HTMLInputElement>("asymmetry"),
  asymmetryOut: $<HTMLOutputElement>("asymmetry-out"),
  mix: $<HTMLInputElement>("mix"),
  mixOut: $<HTMLOutputElement>("mix-out"),
  level: $<HTMLInputElement>("level"),
  levelOut: $<HTMLOutputElement>("level-out"),
  cabSim: $<HTMLInputElement>("cab-sim"),
  eqLow: $<HTMLInputElement>("eq-low"),
  eqLowOut: $<HTMLOutputElement>("eq-low-out"),
  eqMid: $<HTMLInputElement>("eq-mid"),
  eqMidOut: $<HTMLOutputElement>("eq-mid-out"),
  eqHigh: $<HTMLInputElement>("eq-high"),
  eqHighOut: $<HTMLOutputElement>("eq-high-out"),
  cabDepth: $<HTMLInputElement>("cab-depth"),
  cabDepthOut: $<HTMLOutputElement>("cab-depth-out"),
  cabPresence: $<HTMLInputElement>("cab-presence"),
  cabPresenceOut: $<HTMLOutputElement>("cab-presence-out"),
  freqCanvas: $<HTMLCanvasElement>("freq-canvas"),
  canvas: $<HTMLCanvasElement>("curve-canvas"),
  curveMeta: $<HTMLParagraphElement>("curve-meta"),
  playBtn: $<HTMLButtonElement>("play-btn"),
  bypass: $<HTMLInputElement>("bypass"),
  fileInput: $<HTMLInputElement>("file-input"),
  previewHint: $<HTMLParagraphElement>("preview-hint"),
  downloadBtn: $<HTMLButtonElement>("download-btn"),
};

const params: ToneParams = structuredClone(DEFAULT_TONE);
const preview = new TonePreview();
let selectedSource: SourceType = "pluck";

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const dbLabel = (v: number): string => {
  const db = Math.round(v * 10);
  return db === 0 ? "0 dB" : `${db > 0 ? "+" : ""}${db} dB`;
};

function syncControlsFromParams(): void {
  els.name.value = params.name;
  els.character.value = params.character;
  els.drive.value = String(Math.round(params.drive * 100));
  els.asymmetry.value = String(Math.round(params.asymmetry * 100));
  els.mix.value = String(Math.round(params.mix * 100));
  els.level.value = String(Math.round(params.level * 100));
  els.cabSim.checked = params.eq.cabSim;
  els.eqLow.value = String(Math.round(params.eq.low * 100));
  els.eqMid.value = String(Math.round(params.eq.mid * 100));
  els.eqHigh.value = String(Math.round(params.eq.high * 100));
  els.cabDepth.value = String(Math.round(params.eq.cabDepth * 100));
  els.cabPresence.value = String(Math.round(params.eq.cabPresence * 100));
  els.eqSection.classList.toggle("eq-cab-off", !params.eq.cabSim);
}

function render(): void {
  els.driveOut.textContent = pct(params.drive);
  els.asymmetryOut.textContent =
    params.asymmetry === 0 ? "center" : `${params.asymmetry > 0 ? "+" : ""}${Math.round(params.asymmetry * 100)}`;
  els.mixOut.textContent = pct(params.mix);
  els.levelOut.textContent = pct(params.level);
  els.eqLowOut.textContent = dbLabel(params.eq.low);
  els.eqMidOut.textContent = dbLabel(params.eq.mid);
  els.eqHighOut.textContent = dbLabel(params.eq.high);
  els.cabDepthOut.textContent = pct(params.eq.cabDepth);
  els.cabPresenceOut.textContent = pct(params.eq.cabPresence);

  drawFreqCurve(els.freqCanvas, eqMagnitudeCurve(params.eq));
  preview.setEq(params.eq);

  scheduleCompile();
}

let compileTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleCompile(): void {
  if (compileTimer) clearTimeout(compileTimer);
  compileTimer = setTimeout(() => {
    compileTimer = null;
    const { curve, fitError } = buildPreview(params);
    drawCurve(els.canvas, curve);
    preview.setCurve(curve);

    const accuracy = Math.max(0, 100 * (1 - fitError / 0.08));
    const stages = params.eq.cabSim ? "FIR EQ + cab → waveshaper" : "FIR EQ → waveshaper";
    els.curveMeta.textContent = `Model fit ≈ ${accuracy.toFixed(1)}% · ${stages} · 48 kHz`;
  }, 120);
}

function buildPresetChips(): void {
  for (const preset of PRESETS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "preset-list__chip";
    chip.innerHTML = `<span class="preset-list__emoji" aria-hidden="true">${preset.emoji}</span>${preset.label}`;
    chip.addEventListener("click", () => {
      Object.assign(params, structuredClone(preset.params));
      syncControlsFromParams();
      render();
      markActiveChip(chip);
    });
    els.presetList.appendChild(chip);
  }
}

function markActiveChip(active: HTMLElement | null): void {
  els.presetList.querySelectorAll(".preset-list__chip").forEach((c) => c.classList.remove("is-active"));
  active?.classList.add("is-active");
}

function clearActiveChip(): void {
  markActiveChip(null);
}

function wireControls(): void {
  els.name.addEventListener("input", () => {
    params.name = els.name.value;
  });
  els.character.addEventListener("change", () => {
    params.character = els.character.value as ToneCharacter;
    clearActiveChip();
    render();
  });
  els.drive.addEventListener("input", () => {
    params.drive = Number(els.drive.value) / 100;
    clearActiveChip();
    render();
  });
  els.asymmetry.addEventListener("input", () => {
    params.asymmetry = Number(els.asymmetry.value) / 100;
    clearActiveChip();
    render();
  });
  els.mix.addEventListener("input", () => {
    params.mix = Number(els.mix.value) / 100;
    clearActiveChip();
    render();
  });
  els.level.addEventListener("input", () => {
    params.level = Number(els.level.value) / 100;
    clearActiveChip();
    render();
  });
  els.cabSim.addEventListener("change", () => {
    params.eq.cabSim = els.cabSim.checked;
    els.eqSection.classList.toggle("eq-cab-off", !params.eq.cabSim);
    clearActiveChip();
    render();
  });
  els.eqLow.addEventListener("input", () => {
    params.eq.low = Number(els.eqLow.value) / 100;
    clearActiveChip();
    render();
  });
  els.eqMid.addEventListener("input", () => {
    params.eq.mid = Number(els.eqMid.value) / 100;
    clearActiveChip();
    render();
  });
  els.eqHigh.addEventListener("input", () => {
    params.eq.high = Number(els.eqHigh.value) / 100;
    clearActiveChip();
    render();
  });
  els.cabDepth.addEventListener("input", () => {
    params.eq.cabDepth = Number(els.cabDepth.value) / 100;
    clearActiveChip();
    render();
  });
  els.cabPresence.addEventListener("input", () => {
    params.eq.cabPresence = Number(els.cabPresence.value) / 100;
    clearActiveChip();
    render();
  });
}

function setSource(source: SourceType, buttonEl: HTMLElement | null): void {
  selectedSource = source;
  document.querySelectorAll<HTMLElement>(".preview__source").forEach((b) => b.classList.remove("is-active"));
  buttonEl?.classList.add("is-active");
}

function wirePreview(): void {
  document.querySelectorAll<HTMLElement>(".preview__source[data-source]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const source = btn.dataset.source as SourceType;
      setSource(source, btn);
      if (preview.playing) void startPlayback();
    });
  });

  els.fileInput.addEventListener("change", async () => {
    const file = els.fileInput.files?.[0];
    if (!file) return;
    try {
      await preview.loadFile(file);
      setSource("file", document.querySelector(".preview__source--file"));
      els.previewHint.textContent = `Loaded “${file.name}”. Press play to hear your tone on it.`;
      if (preview.playing) void startPlayback();
    } catch {
      els.previewHint.textContent = "Sorry — couldn't decode that audio file.";
    }
  });

  els.playBtn.addEventListener("click", async () => {
    if (preview.playing) {
      preview.stop();
      updatePlayButton();
      return;
    }
    await startPlayback();
  });

  els.bypass.addEventListener("change", () => {
    preview.setBypass(els.bypass.checked);
  });
}

async function startPlayback(): Promise<void> {
  try {
    if (selectedSource === "file" && !preview.hasUserFile()) {
      els.previewHint.textContent = "Pick an audio file first (📁 File).";
      return;
    }
    await preview.play(selectedSource);
    els.previewHint.textContent =
      selectedSource === "mic"
        ? "Live from your input — mind the feedback!"
        : "Playing with EQ + drive. Toggle bypass to A/B.";
  } catch (err) {
    els.previewHint.textContent =
      selectedSource === "mic"
        ? "Microphone permission was denied or unavailable."
        : "Couldn't start audio playback.";
    console.error(err);
  }
  updatePlayButton();
}

function updatePlayButton(): void {
  els.playBtn.textContent = preview.playing ? "■ Stop" : "▶︎ Play";
  els.playBtn.classList.toggle("is-playing", preview.playing);
}

function wireDownload(): void {
  els.downloadBtn.addEventListener("click", () => {
    const { file } = buildNamFile(params);
    downloadNamFile(file, toneFileName(params.name));
  });
}

function init(): void {
  buildPresetChips();
  wireControls();
  wirePreview();
  wireDownload();
  syncControlsFromParams();
  render();
  // First paint: compile immediately (debounced render skips curve until timer fires).
  const { curve, fitError } = buildPreview(params);
  drawCurve(els.canvas, curve);
  preview.setCurve(curve);
  const accuracy = Math.max(0, 100 * (1 - fitError / 0.08));
  const stages = params.eq.cabSim ? "FIR EQ + cab → waveshaper" : "FIR EQ → waveshaper";
  els.curveMeta.textContent = `Model fit ≈ ${accuracy.toFixed(1)}% · ${stages} · 48 kHz`;

  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      const { curve } = buildPreview(params);
      drawCurve(els.canvas, curve);
      drawFreqCurve(els.freqCanvas, eqMagnitudeCurve(params.eq));
    });
  });
}

init();
