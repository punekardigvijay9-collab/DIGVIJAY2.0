export type AssistantStatus =
  | "disconnected"
  | "connecting"
  | "listening"
  | "speaking";

export type SentimentMood = "playful" | "sassy" | "flirty" | "warm" | "cool";

export type VoiceOption = "Zephyr" | "Kore" | "Aoede" | "Leda";

export type LanguageOption = "auto" | "hindi" | "marathi";

export interface BrowserActionEvent {
  id: string;
  type: "website" | "clipboard" | "mood" | "info";
  title: string;
  subtitle: string;
  url?: string;
  popupBlocked?: boolean;
  timestamp: number;
}

export interface IncomingToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface AudioMetrics {
  inputLevel: number;
  outputLevel: number;
  spectralCentroid: number;
  bins: number[];
}

export interface DriveMutationConfirmation {
  id: string;
  action: "delete" | "update";
  fileName: string;
  description: string;
  previewContent?: string;
}
