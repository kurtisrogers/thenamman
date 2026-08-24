import type { ToneParams } from "./nam/compiler";
import { DEFAULT_EQ } from "./nam/params";

export interface Preset {
  label: string;
  emoji: string;
  params: ToneParams;
}

const eq = (): ToneParams["eq"] => ({ ...DEFAULT_EQ });

export const PRESETS: Preset[] = [
  {
    label: "KSE Adam D.S. Clean",
    emoji: "✨",
    params: {
      name: "KSE Adam D.S. Clean",
      character: "clean",
      drive: 0.22,
      asymmetry: 0.08,
      level: 0.84,
      mix: 1,
      eq: { ...eq(), low: -0.05, mid: 0.12, high: 0.18, cabSim: true, cabDepth: 0.38, cabPresence: 0.58 },
    },
  },
  {
    label: "KSE Adam D.S. Rhythm",
    emoji: "⚔️",
    params: {
      name: "KSE Adam D.S. Rhythm",
      character: "distortion",
      drive: 0.9,
      asymmetry: 0.14,
      level: 0.58,
      mix: 1,
      eq: { ...eq(), low: 0.12, mid: -0.38, high: 0.22, cabSim: true, cabDepth: 0.68, cabPresence: 0.72 },
    },
  },
  {
    label: "KSE Adam D.S. Lead",
    emoji: "⚡",
    params: {
      name: "KSE Adam D.S. Lead",
      character: "distortion",
      drive: 0.84,
      asymmetry: 0.2,
      level: 0.64,
      mix: 1,
      eq: { ...eq(), low: 0.06, mid: 0.28, high: 0.38, cabSim: true, cabDepth: 0.52, cabPresence: 0.78 },
    },
  },
  {
    label: "Nap Time Clean",
    emoji: "😴",
    params: { name: "Nap Time Clean", character: "clean", drive: 0.15, asymmetry: 0.05, level: 0.85, mix: 1, eq: eq() },
  },
  {
    label: "Watermelon Boost",
    emoji: "🍉",
    params: { name: "Watermelon Boost", character: "clean", drive: 0.55, asymmetry: 0.1, level: 0.8, mix: 1, eq: eq() },
  },
  {
    label: "River Crunch",
    emoji: "🌊",
    params: {
      name: "River Crunch",
      character: "overdrive",
      drive: 0.5,
      asymmetry: 0.2,
      level: 0.72,
      mix: 1,
      eq: { ...eq(), mid: 0.15, cabSim: true, cabDepth: 0.3, cabPresence: 0.5 },
    },
  },
  {
    label: "Marsh Munch",
    emoji: "🌿",
    params: { name: "Marsh Munch", character: "overdrive", drive: 0.75, asymmetry: 0.3, level: 0.68, mix: 1, eq: eq() },
  },
  {
    label: "Muddy Banks",
    emoji: "🟤",
    params: {
      name: "Muddy Banks",
      character: "distortion",
      drive: 0.7,
      asymmetry: -0.25,
      level: 0.62,
      mix: 0.95,
      eq: { ...eq(), low: 0.2, cabSim: true, cabDepth: 0.55, cabPresence: 0.4 },
    },
  },
  {
    label: "Hydro Heavy",
    emoji: "🎸",
    params: {
      name: "Hydro Heavy",
      character: "distortion",
      drive: 0.92,
      asymmetry: 0.15,
      level: 0.58,
      mix: 1,
      eq: { ...eq(), high: 0.25, cabSim: true, cabPresence: 0.65 },
    },
  },
  {
    label: "Swamp Fuzz",
    emoji: "🐸",
    params: { name: "Swamp Fuzz", character: "fuzz", drive: 0.85, asymmetry: 0.45, level: 0.58, mix: 1, eq: eq() },
  },
  {
    label: "Capybara Chaos",
    emoji: "🌶️",
    params: {
      name: "Capybara Chaos",
      character: "fuzz",
      drive: 1,
      asymmetry: -0.5,
      level: 0.55,
      mix: 1,
      eq: { ...eq(), mid: -0.2, high: 0.35, cabSim: true, cabDepth: 0.7, cabPresence: 0.8 },
    },
  },
];
