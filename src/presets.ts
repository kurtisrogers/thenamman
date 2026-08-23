import type { ToneParams } from "./nam/compiler";

export interface Preset {
  label: string;
  emoji: string;
  params: ToneParams;
}

/**
 * A handful of capybara-flavoured starting points. Capybaras love water,
 * watermelon, and chilling out — so do these tones.
 */
export const PRESETS: Preset[] = [
  {
    label: "Nap Time Clean",
    emoji: "😴",
    params: { name: "Nap Time Clean", character: "clean", drive: 0.15, asymmetry: 0.05, level: 0.85, mix: 1 },
  },
  {
    label: "Watermelon Boost",
    emoji: "🍉",
    params: { name: "Watermelon Boost", character: "clean", drive: 0.55, asymmetry: 0.1, level: 0.8, mix: 1 },
  },
  {
    label: "River Crunch",
    emoji: "🌊",
    params: { name: "River Crunch", character: "overdrive", drive: 0.5, asymmetry: 0.2, level: 0.72, mix: 1 },
  },
  {
    label: "Marsh Munch",
    emoji: "🌿",
    params: { name: "Marsh Munch", character: "overdrive", drive: 0.75, asymmetry: 0.3, level: 0.68, mix: 1 },
  },
  {
    label: "Muddy Banks",
    emoji: "🟤",
    params: { name: "Muddy Banks", character: "distortion", drive: 0.7, asymmetry: -0.25, level: 0.62, mix: 0.95 },
  },
  {
    label: "Hydro Heavy",
    emoji: "🎸",
    params: { name: "Hydro Heavy", character: "distortion", drive: 0.92, asymmetry: 0.15, level: 0.58, mix: 1 },
  },
  {
    label: "Swamp Fuzz",
    emoji: "🐸",
    params: { name: "Swamp Fuzz", character: "fuzz", drive: 0.85, asymmetry: 0.45, level: 0.58, mix: 1 },
  },
  {
    label: "Capybara Chaos",
    emoji: "🌶️",
    params: { name: "Capybara Chaos", character: "fuzz", drive: 1, asymmetry: -0.5, level: 0.55, mix: 1 },
  },
];
