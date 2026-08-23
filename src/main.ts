import "./styles/main.css";
import { DEFAULT_TONE, type ToneCharacter, type ToneParams } from "./nam/compiler";
import { buildNamFile, downloadNamFile, toneFileName } from "./nam/export";
import { PRESETS } from "./presets";
import { drawCurve } from "./ui/curve";
import { TonePreview, type SourceType } from "./audio/preview";

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

const els = {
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
  canvas: $<HTMLCanvasElement>("curve-canvas"),
  curveMeta: $<HTMLParagraphElement>("curve-meta"),
  playBtn: $<HTMLButtonElement>("play-btn"),
  bypass: $<HTMLInputElement>("bypass"),
  fileInput: $<HTMLInputElement>("file-input"),
  previewHint: $<HTMLParagraphElement>("preview-hint"),
  downloadBtn: $<HTMLButtonElement>("download-btn"),
};

const params: ToneParams = { ...DEFAULT_TONE };
const preview = new TonePreview();
let selectedSource: SourceType = "pluck";

const pct = (v: number): string => `${Math.round(v * 100)}%`;

function syncControlsFromParams(): void {
  els.name.value = params.name;
  els.character.value = params.character;
  els.drive.value = String(Math.round(params.drive * 100));
  els.asymmetry.value = String(Math.round(params.asymmetry * 100));
  els.mix.value = String(Math.round(params.mix * 100));
  els.level.value = String(Math.round(params.level * 100));
}

function render(): void {
  els.driveOut.textContent = pct(params.drive);
  els.asymmetryOut.textContent =
    params.asymmetry === 0 ? "center" : `${params.asymmetry > 0 ? "+" : ""}${Math.round(params.asymmetry * 100)}`;
  els.mixOut.textContent = pct(params.mix);
  els.levelOut.textContent = pct(params.level);

  const { curve, fitError } = buildNamFile(params);
  drawCurve(els.canvas, curve);
  preview.setCurve(curve);

  const accuracy = Math.max(0, 100 * (1 - fitError / 0.05));
  els.curveMeta.textContent = `Model accuracy ≈ ${accuracy.toFixed(1)}% · memoryless waveshaper · 48 kHz`;
}

function buildPresetChips(): void {
  for (const preset of PRESETS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "preset-list__chip";
    chip.innerHTML = `<span class="preset-list__emoji" aria-hidden="true">${preset.emoji}</span>${preset.label}`;
    chip.addEventListener("click", () => {
      Object.assign(params, preset.params);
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
        : "Playing. Toggle bypass to A/B against the dry signal.";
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

  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      const { curve } = buildNamFile(params);
      drawCurve(els.canvas, curve);
    });
  });
}

init();
