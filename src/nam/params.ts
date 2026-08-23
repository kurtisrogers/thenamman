export type ToneCharacter = "clean" | "overdrive" | "distortion" | "fuzz";

export interface EqParams {
  low: number;
  mid: number;
  high: number;
  cabSim: boolean;
  cabDepth: number;
  cabPresence: number;
}

export interface ToneParams {
  name: string;
  character: ToneCharacter;
  drive: number;
  asymmetry: number;
  level: number;
  mix: number;
  eq: EqParams;
}

export const DEFAULT_EQ: EqParams = {
  low: 0,
  mid: 0,
  high: 0,
  cabSim: false,
  cabDepth: 0.35,
  cabPresence: 0.55,
};

export const DEFAULT_TONE: ToneParams = {
  name: "Capy Crunch",
  character: "overdrive",
  drive: 0.5,
  asymmetry: 0.15,
  level: 0.7,
  mix: 1,
  eq: { ...DEFAULT_EQ },
};
