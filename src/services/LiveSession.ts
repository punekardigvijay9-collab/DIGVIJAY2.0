import {
  AssistantStatus,
  AudioMetrics,
  BrowserActionEvent,
  DriveMutationConfirmation,
  IncomingToolCall,
  SentimentMood,
  VoiceOption,
} from "../types/assistant";
import { AudioStreamer } from "./AudioStreamer";
import { clearCachedToken, getAccessToken } from "./googleAuth";
import {
  createDriveTextFile,
  deleteDriveFile,
  listDriveFiles,
  readDriveFileContent,
  updateDriveTextFile,
} from "./googleDrive";

const VALID_MOODS = new Set<SentimentMood>([
  "playful",
  "sassy",
  "flirty",
  "warm",
  "cool",
]);

function normalizeSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface LiveSessionHandlers {
  onStatusChange: (status: AssistantStatus) => void;
  onError: (message: string | null) => void;
  onBrowserAction: (action: BrowserActionEvent) => void;
  onMoodChange: (mood: SentimentMood) => void;
  onCreatorAuthChange: (verified: boolean) => void;
  onDriveAuthRequired: () => void;
  onConfirmDriveMutation: (
    request: DriveMutationConfirmation
  ) => Promise<boolean>;
}

export class LiveSession {
  private ws: WebSocket | null = null;
  private audioStreamer: AudioStreamer;
  private handlers: LiveSessionHandlers;
  private status: AssistantStatus = "disconnected";
  private isDisconnecting = false;
  private explicitMoodLockedUntil = 0;
  private lastAutoMood: SentimentMood = "playful";

  constructor(handlers: LiveSessionHandlers) {
    this.handlers = handlers;
    this.audioStreamer = new AudioStreamer({
      onInputAudio: (base64Pcm16) => {
        if (
          this.ws &&
          this.ws.readyState === WebSocket.OPEN &&
          (this.status === "listening" || this.status === "speaking")
        ) {
          this.ws.send(
            JSON.stringify({
              type: "audio",
              data: base64Pcm16,
            })
          );
        }
      },
      onPlaybackChange: (isPlaying) => {
        if (this.status === "disconnected" || this.status === "connecting") {
          return;
        }
        this.setStatus(isPlaying ? "speaking" : "listening");
      },
    });
  }

  private setStatus(next: AssistantStatus): void {
    if (this.status !== next) {
      this.status = next;
      this.handlers.onStatusChange(next);
    }
  }

  public getStatus(): AssistantStatus {
    return this.status;
  }

  public setMuted(muted: boolean): void {
    this.audioStreamer.setMuted(muted);
  }

  public setCreatorAuthorized(verified: boolean): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: "setCreatorAuth",
          verified,
        })
      );
    }
  }

  public getAudioMetrics(binCount = 24): AudioMetrics {
    const metrics = this.audioStreamer.getAudioMetrics(binCount);

    // Derive real-time acoustic sentiment modulation from Zoya's audio prosody
    // unless an explicit mood tool call was recently triggered
    if (
      this.status === "speaking" &&
      metrics.outputLevel > 0.14 &&
      Date.now() > this.explicitMoodLockedUntil
    ) {
      let inferred: SentimentMood = this.lastAutoMood;
      if (metrics.outputLevel > 0.52 && metrics.spectralCentroid > 0.34) {
        inferred = "playful";
      } else if (metrics.spectralCentroid < 0.25 && metrics.outputLevel > 0.24) {
        inferred = "sassy";
      } else if (metrics.spectralCentroid >= 0.25 && metrics.outputLevel > 0.32) {
        inferred = "flirty";
      } else {
        inferred = "warm";
      }

      if (inferred !== this.lastAutoMood) {
        this.lastAutoMood = inferred;
        this.handlers.onMoodChange(inferred);
      }
    }

    return metrics;
  }

  public async connect(
    voice: VoiceOption = "Zephyr",
    language: "auto" | "hindi" | "marathi" = "auto"
  ): Promise<void> {
    if (this.status !== "disconnected") return;

    this.isDisconnecting = false;
    this.handlers.onError(null);
    this.setStatus("connecting");

    try {
      await this.audioStreamer.startMicrophone();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Microphone access was denied. Enable mic permissions to talk with Zoya.";
      this.handlers.onError(message);
      await this.disconnect();
      return;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/live?voice=${encodeURIComponent(voice)}&lang=${encodeURIComponent(language)}`;

    this.ws = new WebSocket(wsUrl);

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type?: string;
          data?: string;
          message?: string;
          reason?: string;
          title?: string;
          subtitle?: string;
          calls?: IncomingToolCall[];
        };

        switch (msg.type) {
          case "ready": {
            this.setStatus("listening");
            break;
          }
          case "audio": {
            if (typeof msg.data === "string") {
              this.audioStreamer.enqueueAudioChunk(msg.data);
            }
            break;
          }
          case "interrupted": {
            this.audioStreamer.interruptPlayback();
            if (this.status !== "disconnected") {
              this.setStatus("listening");
            }
            break;
          }
          case "turnComplete": {
            break;
          }
          case "toolActivity": {
            if (msg.title) {
              this.handlers.onBrowserAction({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                type: "info",
                title: msg.title,
                subtitle: msg.subtitle || "Live lookup",
                timestamp: Date.now(),
              });
            }
            break;
          }
          case "creatorAuth": {
            const verified = Boolean(
              (msg as { verified?: boolean }).verified
            );
            this.handlers.onCreatorAuthChange(verified);
            break;
          }
          case "toolCall": {
            if (Array.isArray(msg.calls)) {
              void this.handleToolCalls(msg.calls);
            }
            break;
          }
          case "error": {
            this.handlers.onError(
              msg.message || "Zoya ran into a connection issue."
            );
            void this.disconnect();
            break;
          }
          case "closed": {
            if (!this.isDisconnecting) {
              if (msg.reason) {
                this.handlers.onError(msg.reason);
              }
              void this.disconnect();
            }
            break;
          }
        }
      } catch (err) {
        console.error("Invalid message from live bridge:", err);
      }
    };

    this.ws.onerror = () => {
      if (!this.isDisconnecting) {
        this.handlers.onError("Unable to reach Zoya live voice server.");
        void this.disconnect();
      }
    };

    this.ws.onclose = () => {
      if (!this.isDisconnecting && this.status !== "disconnected") {
        void this.disconnect();
      }
    };
  }

  private async handleToolCalls(calls: IncomingToolCall[]): Promise<void> {
    const functionResponses: Array<{
      id: string;
      name: string;
      response: Record<string, unknown>;
    }> = [];

    for (const call of calls) {
      const response = await this.executeTool(call.name, call.args || {});
      functionResponses.push({
        id: call.id,
        name: call.name,
        response,
      });
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: "toolResponse",
          functionResponses,
        })
      );
    }
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    switch (name) {
      case "openWebsite": {
        const rawUrl = typeof args.url === "string" ? args.url : "";
        const safeUrl = normalizeSafeHttpUrl(rawUrl);
        if (!safeUrl) {
          return {
            success: false,
            error: "Invalid or unsupported URL protocol.",
          };
        }

        const label =
          typeof args.label === "string" && args.label.trim()
            ? args.label.trim()
            : new URL(safeUrl).hostname.replace(/^www\./, "");

        let opened: Window | null = null;
        try {
          opened = window.open(safeUrl, "_blank", "noopener,noreferrer");
        } catch {
          opened = null;
        }

        const popupBlocked = !opened;
        this.handlers.onBrowserAction({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: "website",
          title: label,
          subtitle: popupBlocked
            ? "Tap to open in a new tab"
            : "Opened in browser",
          url: safeUrl,
          popupBlocked,
          timestamp: Date.now(),
        });

        return {
          success: true,
          url: safeUrl,
          label,
          popupBlocked,
          note: popupBlocked
            ? "Browser blocked auto-popup; interactive link button is displayed on screen."
            : "Website opened in a new tab.",
        };
      }

      case "copyToClipboard": {
        const text = typeof args.text === "string" ? args.text : "";
        if (!text) {
          return { success: false, error: "Nothing provided to copy." };
        }
        const label =
          typeof args.label === "string" && args.label.trim()
            ? args.label.trim()
            : "Copied to clipboard";

        try {
          await navigator.clipboard.writeText(text);
          this.handlers.onBrowserAction({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: "clipboard",
            title: label,
            subtitle:
              text.length > 48 ? `${text.slice(0, 48).trim()}...` : text,
            timestamp: Date.now(),
          });
          return { success: true, copiedLength: text.length };
        } catch {
          return {
            success: false,
            error: "Clipboard permission denied by browser.",
          };
        }
      }

      case "getCurrentDateTime": {
        const now = new Date();
        const timezone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        return {
          localTime: now.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          localDate: now.toLocaleDateString([], {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
          }),
          timezone,
          isoTimestamp: now.toISOString(),
        };
      }

      case "setSentimentMood": {
        const requested =
          typeof args.mood === "string"
            ? (args.mood.toLowerCase().trim() as SentimentMood)
            : "playful";
        const mood: SentimentMood = VALID_MOODS.has(requested)
          ? requested
          : "playful";
        this.explicitMoodLockedUntil = Date.now() + 9000;
        this.lastAutoMood = mood;
        this.handlers.onMoodChange(mood);
        return { success: true, mood };
      }

      case "listDriveFiles": {
        const token = getAccessToken();
        if (!token) {
          this.handlers.onDriveAuthRequired();
          return {
            success: false,
            needsAuth: true,
            error:
              "Google Drive is not signed in. Ask Digvijay to tap Sign in with Google on screen.",
          };
        }
        const query = typeof args.query === "string" ? args.query : "";
        const maxResults =
          typeof args.maxResults === "number" ? args.maxResults : 8;
        try {
          const { files } = await listDriveFiles(token, query, maxResults);
          this.handlers.onBrowserAction({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: "info",
            title: "Google Drive",
            subtitle:
              files.length > 0
                ? `Found ${files.length} file${files.length === 1 ? "" : "s"}`
                : "No matching files found",
            url: files[0]?.webViewLink,
            timestamp: Date.now(),
          });
          return { success: true, files };
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Drive request failed";
          if (msg.includes("(401)")) {
            clearCachedToken();
            this.handlers.onDriveAuthRequired();
          }
          return { success: false, error: msg };
        }
      }

      case "readDriveFile": {
        const token = getAccessToken();
        if (!token) {
          this.handlers.onDriveAuthRequired();
          return {
            success: false,
            needsAuth: true,
            error:
              "Google Drive is not signed in. Ask Digvijay to tap Sign in with Google on screen.",
          };
        }
        const fileId = typeof args.fileId === "string" ? args.fileId.trim() : "";
        if (!fileId) {
          return { success: false, error: "Missing fileId." };
        }
        try {
          const result = await readDriveFileContent(token, fileId);
          this.handlers.onBrowserAction({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: "info",
            title: result.name,
            subtitle: "Read from Google Drive",
            url: result.webViewLink,
            timestamp: Date.now(),
          });
          return { success: true, ...result };
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Unable to read file";
          if (msg.includes("(401)")) {
            clearCachedToken();
            this.handlers.onDriveAuthRequired();
          }
          return { success: false, error: msg };
        }
      }

      case "createDriveNote": {
        const token = getAccessToken();
        if (!token) {
          this.handlers.onDriveAuthRequired();
          return {
            success: false,
            needsAuth: true,
            error:
              "Google Drive is not signed in. Ask Digvijay to tap Sign in with Google on screen.",
          };
        }
        const title =
          typeof args.title === "string" ? args.title : "Zoya Note.txt";
        const content = typeof args.content === "string" ? args.content : "";
        try {
          const created = await createDriveTextFile(token, title, content);
          this.handlers.onBrowserAction({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: "website",
            title: created.name,
            subtitle: "Saved to Google Drive",
            url: created.webViewLink,
            timestamp: Date.now(),
          });
          return { success: true, file: created };
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to save note";
          if (msg.includes("(401)")) {
            clearCachedToken();
            this.handlers.onDriveAuthRequired();
          }
          return { success: false, error: msg };
        }
      }

      case "updateDriveFile": {
        const token = getAccessToken();
        if (!token) {
          this.handlers.onDriveAuthRequired();
          return {
            success: false,
            needsAuth: true,
            error:
              "Google Drive is not signed in. Ask Digvijay to tap Sign in with Google on screen.",
          };
        }
        const fileId = typeof args.fileId === "string" ? args.fileId.trim() : "";
        const fileName =
          typeof args.fileName === "string" && args.fileName.trim()
            ? args.fileName.trim()
            : "Selected Drive file";
        const content = typeof args.content === "string" ? args.content : "";
        if (!fileId) {
          return { success: false, error: "Missing fileId." };
        }

        const confirmed = await this.handlers.onConfirmDriveMutation({
          id: `${Date.now()}`,
          action: "update",
          fileName,
          description: `Overwrite the contents of "${fileName}" in your Google Drive?`,
          previewContent:
            content.length > 200 ? `${content.slice(0, 200)}...` : content,
        });

        if (!confirmed) {
          return {
            success: false,
            cancelled: true,
            message: "Update cancelled by user.",
          };
        }

        try {
          const updated = await updateDriveTextFile(token, fileId, content);
          this.handlers.onBrowserAction({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: "website",
            title: updated.name,
            subtitle: "Updated in Google Drive",
            url: updated.webViewLink,
            timestamp: Date.now(),
          });
          return { success: true, file: updated };
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to update file";
          if (msg.includes("(401)")) {
            clearCachedToken();
            this.handlers.onDriveAuthRequired();
          }
          return { success: false, error: msg };
        }
      }

      case "deleteDriveFile": {
        const token = getAccessToken();
        if (!token) {
          this.handlers.onDriveAuthRequired();
          return {
            success: false,
            needsAuth: true,
            error:
              "Google Drive is not signed in. Ask Digvijay to tap Sign in with Google on screen.",
          };
        }
        const fileId = typeof args.fileId === "string" ? args.fileId.trim() : "";
        const fileName =
          typeof args.fileName === "string" && args.fileName.trim()
            ? args.fileName.trim()
            : "Selected Drive file";
        if (!fileId) {
          return { success: false, error: "Missing fileId." };
        }

        const confirmed = await this.handlers.onConfirmDriveMutation({
          id: `${Date.now()}`,
          action: "delete",
          fileName,
          description: `Permanently delete "${fileName}" from your Google Drive? This action cannot be undone.`,
        });

        if (!confirmed) {
          return {
            success: false,
            cancelled: true,
            message: "Deletion cancelled by user.",
          };
        }

        try {
          await deleteDriveFile(token, fileId);
          this.handlers.onBrowserAction({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: "info",
            title: fileName,
            subtitle: "Deleted from Google Drive",
            timestamp: Date.now(),
          });
          return { success: true, deletedFileId: fileId, fileName };
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to delete file";
          if (msg.includes("(401)")) {
            clearCachedToken();
            this.handlers.onDriveAuthRequired();
          }
          return { success: false, error: msg };
        }
      }

      default:
        return { success: false, error: `Unknown tool: ${name}` };
    }
  }

  public async disconnect(): Promise<void> {
    if (this.isDisconnecting && this.status === "disconnected") return;
    this.isDisconnecting = true;

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (
          this.ws.readyState === WebSocket.OPEN ||
          this.ws.readyState === WebSocket.CONNECTING
        ) {
          this.ws.close();
        }
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }

    await this.audioStreamer.stopAll();
    this.setStatus("disconnected");
    this.isDisconnecting = false;
  }
}
