/**
 * Serialise a compiled tone into a `.nam` file, following the model-file spec
 * from neural-amp-modeler (JSON with version / architecture / config / weights
 * / metadata). Sample rate is 48 kHz, the NAM default.
 */

import { compileTone } from "./full-compiler";
import { compileShaperOnly } from "./shaper";
import type { ToneParams } from "./params";
import type { WaveNetConfig } from "./wavenet";

/** File-format version per the .nam spec change log. */
const NAM_FILE_VERSION = "0.5.4";
const SAMPLE_RATE = 48000;

export interface NamFile {
  version: string;
  architecture: "WaveNet";
  config: WaveNetConfig;
  weights: number[];
  sample_rate: number;
  metadata: NamMetadata;
}

interface NamMetadata {
  name: string;
  modeled_by: string;
  gear_make: string;
  gear_model: string;
  gear_type: "pedal";
  tone_type: "clean" | "overdrive" | "crunch" | "hi_gain" | "fuzz";
  date: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  };
}

const TONE_TYPE_MAP: Record<ToneParams["character"], NamMetadata["tone_type"]> = {
  clean: "clean",
  overdrive: "overdrive",
  distortion: "hi_gain",
  fuzz: "fuzz",
};

function nowDate(): NamMetadata["date"] {
  const d = new Date();
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    minute: d.getMinutes(),
    second: d.getSeconds(),
  };
}

export interface BuildResult {
  file: NamFile;
  curve: Float32Array;
  fitError: number;
}

export interface PreviewResult {
  curve: Float32Array;
  fitError: number;
}

/** Fast path for live UI (transfer curve + EQ plot). Full temporal model runs on download. */
export function buildPreview(params: ToneParams): PreviewResult {
  const shaper = compileShaperOnly(params);
  return { curve: shaper.curve, fitError: shaper.fitError };
}

export function buildNamFile(params: ToneParams): BuildResult {
  const compiled = compileTone(params);
  const file: NamFile = {
    version: NAM_FILE_VERSION,
    architecture: "WaveNet",
    config: compiled.config,
    // Round to keep files compact without audibly affecting the tone.
    weights: compiled.weights.map((w) => Number(w.toFixed(9))),
    sample_rate: SAMPLE_RATE,
    metadata: {
      name: params.name.trim() || "Untitled Capy Tone",
      modeled_by: "The NAM Man",
      gear_make: "Capybara Audio",
      gear_model: params.name.trim() || "Capy Tone",
      gear_type: "pedal",
      tone_type: TONE_TYPE_MAP[params.character],
      date: nowDate(),
    },
  };
  return { file, curve: compiled.curve, fitError: compiled.fitError };
}

/** Sanitise a tone name into a safe, friendly file name. */
export function toneFileName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${base || "capy-tone"}.nam`;
}

/** Trigger a browser download of the given `.nam` file. */
export function downloadNamFile(file: NamFile, fileName: string): void {
  const json = JSON.stringify(file);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick so the click has a chance to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
