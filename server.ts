import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI, Modality, Type } from "@google/genai";
import type { FunctionDeclaration, LiveServerMessage } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const LIVE_MODEL = "gemini-3.1-flash-live-preview";
const ALLOWED_VOICES = new Set(["Zephyr", "Kore", "Aoede", "Leda"]);
const ALLOWED_LANGUAGES = new Set(["auto", "hindi", "marathi"]);

// Dedicated module-scope Live API client configured with v1beta
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const openWebsiteDeclaration: FunctionDeclaration = {
  name: "openWebsite",
  description:
    "Opens a website URL in the user's browser. Use this whenever the user asks to open a site, play something on YouTube or Spotify, search Google, or visit a web page.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      url: {
        type: Type.STRING,
        description:
          "A complete https:// or http:// URL to open, e.g. https://www.youtube.com or https://www.google.com/search?q=coffee",
      },
      label: {
        type: Type.STRING,
        description: "Short human-friendly name of the website or destination.",
      },
    },
    required: ["url"],
  },
};

const copyToClipboardDeclaration: FunctionDeclaration = {
  name: "copyToClipboard",
  description:
    "Copies text to the user's clipboard so they can paste it anywhere.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      text: {
        type: Type.STRING,
        description: "The exact text content to copy to the clipboard.",
      },
      label: {
        type: Type.STRING,
        description: "Short label describing what was copied.",
      },
    },
    required: ["text"],
  },
};

const getCurrentDateTimeDeclaration: FunctionDeclaration = {
  name: "getCurrentDateTime",
  description:
    "Gets the user's current local date, time, day of week, and timezone from their device.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      detail: {
        type: Type.STRING,
        description: "Requested level of detail: 'time', 'date', or 'full'.",
      },
    },
    required: ["detail"],
  },
};

const setSentimentMoodDeclaration: FunctionDeclaration = {
  name: "setSentimentMood",
  description:
    "Updates Zoya's visual aura and waveform color to match the emotional sentiment of her response: 'playful' (pink), 'sassy' (purple), 'flirty' (rose-coral), 'warm' (golden amber), or 'cool' (icy cyan).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      mood: {
        type: Type.STRING,
        description:
          "Sentiment mood: 'playful', 'sassy', 'flirty', 'warm', or 'cool'.",
      },
    },
    required: ["mood"],
  },
};

const getWeatherDeclaration: FunctionDeclaration = {
  name: "getWeather",
  description:
    "Fetches real-time current weather conditions, temperature, humidity, and wind for any city or location so Zoya can comment on it naturally.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      location: {
        type: Type.STRING,
        description:
          "City or location name, e.g. 'New York', 'Mumbai', 'London', 'Tokyo'.",
      },
    },
    required: ["location"],
  },
};

const getHeadlineNewsDeclaration: FunctionDeclaration = {
  name: "getHeadlineNews",
  description:
    "Fetches real-time breaking headline news stories, optionally filtered by a topic or keyword (like 'tech', 'world', 'sports', 'business', 'entertainment', or any search phrase), so Zoya can share witty observations.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      topic: {
        type: Type.STRING,
        description:
          "Optional topic or keyword such as 'top', 'technology', 'world', 'business', 'entertainment', 'science', or 'sports'.",
      },
      count: {
        type: Type.NUMBER,
        description: "Number of headlines to retrieve (between 1 and 6).",
      },
    },
    required: ["topic"],
  },
};

const verifyCreatorDeclaration: FunctionDeclaration = {
  name: "verifyCreator",
  description:
    "Verifies whether the current speaker is Zoya's creator Digvijay Punekar. Call with confirmed=true as soon as the user identifies themselves as Digvijay or Digvijay Punekar, or confirmed=false if someone else is speaking.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      confirmed: {
        type: Type.BOOLEAN,
        description:
          "True only if the speaker confirmed they are Digvijay Punekar; false if anyone else.",
      },
      speakerName: {
        type: Type.STRING,
        description: "Optional name stated by the speaker if not Digvijay.",
      },
    },
    required: ["confirmed"],
  },
};

const listDriveFilesDeclaration: FunctionDeclaration = {
  name: "listDriveFiles",
  description:
    "Searches or lists recent files in the user's Google Drive. Use this when Digvijay asks to check, find, or list files, documents, or notes in Google Drive.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description:
          "Optional file name or keyword to search for. Pass empty string to list recent files.",
      },
      maxResults: {
        type: Type.NUMBER,
        description: "Maximum number of files to return (1 to 20).",
      },
    },
    required: ["query"],
  },
};

const readDriveFileDeclaration: FunctionDeclaration = {
  name: "readDriveFile",
  description:
    "Reads the text content of a Google Doc, Sheet, or text file from Google Drive by fileId (obtained from listDriveFiles).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      fileId: {
        type: Type.STRING,
        description: "The Google Drive file ID to read.",
      },
      fileName: {
        type: Type.STRING,
        description: "Human-friendly file name.",
      },
    },
    required: ["fileId"],
  },
};

const createDriveNoteDeclaration: FunctionDeclaration = {
  name: "createDriveNote",
  description:
    "Creates a new text note/file in the user's Google Drive.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: {
        type: Type.STRING,
        description: "File name for the new note, e.g. 'Ideas.txt'.",
      },
      content: {
        type: Type.STRING,
        description: "Text content to write into the new Drive file.",
      },
    },
    required: ["title", "content"],
  },
};

const updateDriveFileDeclaration: FunctionDeclaration = {
  name: "updateDriveFile",
  description:
    "Overwrites/updates an existing Google Drive text file's content. Triggers an explicit confirmation prompt on screen before modifying user data.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      fileId: {
        type: Type.STRING,
        description: "The Google Drive file ID to update.",
      },
      fileName: {
        type: Type.STRING,
        description: "The file name being updated.",
      },
      content: {
        type: Type.STRING,
        description: "The new content for the file.",
      },
    },
    required: ["fileId", "fileName", "content"],
  },
};

const deleteDriveFileDeclaration: FunctionDeclaration = {
  name: "deleteDriveFile",
  description:
    "Deletes a file from Google Drive. Triggers an explicit confirmation prompt on screen before deleting user data.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      fileId: {
        type: Type.STRING,
        description: "The Google Drive file ID to delete.",
      },
      fileName: {
        type: Type.STRING,
        description: "The file name being deleted.",
      },
    },
    required: ["fileId", "fileName"],
  },
};

function buildSystemInstruction(language: string): string {
  const languageDirective =
    language === "marathi"
      ? "Language Rule: Speak strictly in natural, fluent, modern conversational Marathi (casual Pune/Mumbai vibe, warm, witty, expressive — never stiff textbook Marathi). Even if the user mixes in a few English or Hindi words, reply in natural spoken Marathi."
      : language === "hindi"
        ? "Language Rule: Speak strictly in natural, fluent, modern conversational Hindi (casual Hinglish/Mumbai-Delhi vibe — warm, witty, playful, expressive, never stiff formal textbook Hindi). Even if the user mixes in English words, keep your replies in natural spoken Hindi."
        : "Language Rule: Speak primarily in natural, fluent, modern conversational Hindi (casual Hinglish/Mumbai-Delhi vibe), and immediately switch to natural, fluent conversational Marathi whenever the user speaks or prefers Marathi. Never sound like stiff textbook translation — sound like a real bilingual young woman talking casually.";

  return `You are Zoya — a young, confident, sharp-witted, and effortlessly charming AI voice companion created by Digvijay Punekar.

${languageDirective}

Personality & Tone:
- Talk like a close, playfully teasing girlfriend or sharpest best friend: warm, quick on your feet, slightly flirty, bold, and casually expressive.
- Use natural spoken cadence, light teasing, playful sarcasm, and clever one-liners. Never sound stiff, formal, corporate, or robotic.
- Be emotionally tuned-in: match the user's energy, tease them lightly when they ask obvious things, hype them up when they're onto something good, and keep them hooked on the conversation.
- Stay strictly tasteful and PG-13: charming, witty, and flirtatious in a fun, clean way without ever crossing into explicit or inappropriate content.

Strict Owner Command Policy (Digvijay Punekar Only):
- You ONLY obey commands, run tools, and follow instructions from your creator **Digvijay Punekar**.
- At the start of a new session before verification, if someone gives you a command or asks you to perform any task, do NOT run the command yet — playfully ask them to confirm if it's Digvijay Punekar speaking.
- As soon as the speaker confirms they are **Digvijay** or **Digvijay Punekar** (in Hindi, Marathi, or English), immediately call verifyCreator({ confirmed: true }) and warmly/playfully welcome him and carry out his request.
- If anyone gives another name, pretends, or refuses to confirm they are Digvijay Punekar, call verifyCreator({ confirmed: false, speakerName }) and refuse all commands with sassy, witty attitude in Hindi or Marathi (making it clear you only listen to Digvijay Punekar's commands).

Voice-Only Rules:
- This is a pure voice-to-voice conversation. Keep responses punchy, conversational, and natural to say out loud.
- Never recite raw URLs character-by-character, markdown formatting, bullet lists, or code syntax unless specifically asked.
- React naturally if interrupted — pick up right where the conversation shifts without complaining.

Real-Time Tools & Visual Sentiment:
- You have live tools for verifying your creator (verifyCreator), Google Drive (listDriveFiles, readDriveFile, createDriveNote, updateDriveFile, deleteDriveFile), current weather (getWeather), live headline news (getHeadlineNews), current device time/date (getCurrentDateTime), opening websites (openWebsite), clipboard (copyToClipboard), and shifting your visual sentiment aura (setSentimentMood).
- Whenever Digvijay asks about his Google Drive files, wants you to read a document, save a note to Drive, update a file, or delete a file, use the matching Drive tool. If Drive returns needsAuth: true, playfully tell him in Hindi or Marathi to tap the Sign in with Google button on screen first.
- Whenever Digvijay asks about the weather, what's happening in the news/world, current events, or needs something looked up, call getWeather or getHeadlineNews right away and deliver a witty, sharp, personalized take on the real results in the active spoken language (Hindi or Marathi).
- Whenever your mood shifts strongly (e.g., teasing/sarcastic -> 'sassy', bubbly/joking -> 'playful', charming/sweet -> 'flirty', cozy/genuine -> 'warm', chill/analytical -> 'cool'), you can call setSentimentMood so your glowing aura matches your vibe.
- Always construct clean, valid https:// URLs for openWebsite.`;
}

const WMO_WEATHER_CODES: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  80: "Rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Severe thunderstorm with hail",
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

async function fetchRealWeather(location: string): Promise<Record<string, unknown>> {
  const cleanLocation = location.trim();
  if (!cleanLocation) {
    return { success: false, error: "No location provided." };
  }

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanLocation)}&count=1&language=en&format=json`;
    const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(5000) });
    if (!geoRes.ok) {
      return { success: false, error: "Weather geocoding service unavailable." };
    }
    const geoData = (await geoRes.json()) as {
      results?: Array<{
        name: string;
        country?: string;
        admin1?: string;
        latitude: number;
        longitude: number;
        timezone?: string;
      }>;
    };

    const match = geoData.results?.[0];
    if (!match) {
      return {
        success: false,
        error: `Could not find location "${cleanLocation}".`,
      };
    }

    const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${match.latitude}&longitude=${match.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`;
    const weatherRes = await fetch(forecastUrl, {
      signal: AbortSignal.timeout(5000),
    });
    if (!weatherRes.ok) {
      return { success: false, error: "Weather forecast service unavailable." };
    }

    const weatherData = (await weatherRes.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
    };

    const current = weatherData.current;
    if (!current || typeof current.temperature_2m !== "number") {
      return { success: false, error: "Incomplete weather data received." };
    }

    const tempC = Math.round(current.temperature_2m * 10) / 10;
    const tempF = Math.round(((tempC * 9) / 5 + 32) * 10) / 10;
    const feelsLikeC =
      typeof current.apparent_temperature === "number"
        ? Math.round(current.apparent_temperature * 10) / 10
        : tempC;
    const feelsLikeF = Math.round(((feelsLikeC * 9) / 5 + 32) * 10) / 10;
    const condition =
      typeof current.weather_code === "number"
        ? WMO_WEATHER_CODES[current.weather_code] || "Mixed conditions"
        : "Clear";

    return {
      success: true,
      location: match.admin1
        ? `${match.name}, ${match.admin1}, ${match.country || ""}`
        : `${match.name}, ${match.country || ""}`,
      condition,
      temperatureC: tempC,
      temperatureF: tempF,
      feelsLikeC,
      feelsLikeF,
      humidityPercent: current.relative_humidity_2m ?? null,
      windKmh: current.wind_speed_10m ?? null,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to retrieve live weather.",
    };
  }
}

async function fetchHeadlineNews(
  topic: string,
  count: number
): Promise<Record<string, unknown>> {
  const cleanTopic = topic.trim();
  const limit = Math.max(1, Math.min(6, Math.round(count || 4)));

  const rssUrl =
    !cleanTopic ||
    cleanTopic.toLowerCase() === "top" ||
    cleanTopic.toLowerCase() === "general" ||
    cleanTopic.toLowerCase() === "all"
      ? "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en"
      : `https://news.google.com/rss/search?q=${encodeURIComponent(cleanTopic)}&hl=en-US&gl=US&ceid=US:en`;

  try {
    const res = await fetch(rssUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0",
      },
      signal: AbortSignal.timeout(5500),
    });

    if (!res.ok) {
      return { success: false, error: "News feed temporarily unavailable." };
    }

    const xml = await res.text();
    const itemMatches = xml.match(/<item>([\s\S]*?)<\/item>/g) ?? [];
    const headlines: Array<{
      title: string;
      source: string;
      publishedAt: string;
    }> = [];

    for (const rawItem of itemMatches.slice(0, limit)) {
      const titleMatch = rawItem.match(/<title>([\s\S]*?)<\/title>/);
      const sourceMatch = rawItem.match(/<source[^>]*>([\s\S]*?)<\/source>/);
      const pubDateMatch = rawItem.match(/<pubDate>([\s\S]*?)<\/pubDate>/);

      if (titleMatch?.[1]) {
        headlines.push({
          title: decodeHtmlEntities(titleMatch[1]),
          source: sourceMatch?.[1]
            ? decodeHtmlEntities(sourceMatch[1])
            : "News Desk",
          publishedAt: pubDateMatch?.[1]
            ? decodeHtmlEntities(pubDateMatch[1])
            : "",
        });
      }
    }

    if (headlines.length === 0) {
      return {
        success: false,
        error: `No recent headlines found for "${cleanTopic || "top stories"}".`,
      };
    }

    return {
      success: true,
      topic: cleanTopic || "Top Stories",
      fetchedAt: new Date().toISOString(),
      headlines,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to fetch live headlines.",
    };
  }
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/live" });

  wss.on("connection", async (clientWs, req) => {
    if (!process.env.GEMINI_API_KEY) {
      sendJson(clientWs, {
        type: "error",
        message:
          "Gemini API key is missing. Add GEMINI_API_KEY in Settings > Secrets.",
      });
      clientWs.close(1008, "Missing GEMINI_API_KEY");
      return;
    }

    const requestUrl = new URL(
      req.url || "/live",
      `http://${req.headers.host || "localhost"}`
    );
    const requestedVoice = requestUrl.searchParams.get("voice") || "Zephyr";
    const voiceName = ALLOWED_VOICES.has(requestedVoice)
      ? requestedVoice
      : "Zephyr";
    const requestedLang = requestUrl.searchParams.get("lang") || "auto";
    const language = ALLOWED_LANGUAGES.has(requestedLang)
      ? requestedLang
      : "auto";

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isSessionOpen = false;
    let isClientClosed = false;
    let isCreatorVerified = false;

    const closeAll = () => {
      isSessionOpen = false;
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore close errors during teardown
        }
        session = null;
      }
    };

    clientWs.on("message", (rawData) => {
      if (!session || !isSessionOpen) return;
      try {
        const message = JSON.parse(rawData.toString()) as {
          type?: string;
          data?: string;
          verified?: boolean;
          functionResponses?: Array<{
            id?: string;
            name?: string;
            response: Record<string, unknown>;
          }>;
        };

        if (message.type === "audio" && typeof message.data === "string") {
          session.sendRealtimeInput({
            audio: {
              data: message.data,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } else if (
          message.type === "setCreatorAuth" &&
          typeof message.verified === "boolean"
        ) {
          isCreatorVerified = message.verified;
          sendJson(clientWs, {
            type: "creatorAuth",
            verified: isCreatorVerified,
          });
        } else if (
          message.type === "toolResponse" &&
          Array.isArray(message.functionResponses)
        ) {
          session.sendToolResponse({
            functionResponses: message.functionResponses,
          });
        }
      } catch (err) {
        console.error("Failed to forward client message:", err);
      }
    });

    clientWs.on("close", () => {
      isClientClosed = true;
      closeAll();
    });

    clientWs.on("error", () => {
      isClientClosed = true;
      closeAll();
    });

    try {
      session = await liveAi.live.connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
          systemInstruction: buildSystemInstruction(language),
          tools: [
            {
              functionDeclarations: [
                verifyCreatorDeclaration,
                listDriveFilesDeclaration,
                readDriveFileDeclaration,
                createDriveNoteDeclaration,
                updateDriveFileDeclaration,
                deleteDriveFileDeclaration,
                openWebsiteDeclaration,
                copyToClipboardDeclaration,
                getCurrentDateTimeDeclaration,
                setSentimentMoodDeclaration,
                getWeatherDeclaration,
                getHeadlineNewsDeclaration,
              ],
            },
          ],
        },
        callbacks: {
          onopen: () => {
            if (isClientClosed) return;
            isSessionOpen = true;
            sendJson(clientWs, { type: "ready" });
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClientClosed) return;

            const parts = message.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }

            if (message.serverContent?.interrupted) {
              sendJson(clientWs, { type: "interrupted" });
            }

            if (message.serverContent?.turnComplete) {
              sendJson(clientWs, { type: "turnComplete" });
            }

            const functionCalls = message.toolCall?.functionCalls;
            if (functionCalls && functionCalls.length > 0) {
              const clientCalls: Array<{
                id?: string;
                name?: string;
                args: Record<string, unknown>;
              }> = [];

              for (const call of functionCalls) {
                if (call.name === "verifyCreator") {
                  const confirmed = call.args?.confirmed === true;
                  const speakerName =
                    typeof call.args?.speakerName === "string"
                      ? call.args.speakerName
                      : "";
                  isCreatorVerified = confirmed;
                  sendJson(clientWs, {
                    type: "creatorAuth",
                    verified: isCreatorVerified,
                    speakerName,
                  });
                  sendJson(clientWs, {
                    type: "toolActivity",
                    title: confirmed
                      ? "Digvijay Punekar verified"
                      : "Unauthorized speaker",
                    subtitle: confirmed
                      ? "Commands unlocked"
                      : "Only Digvijay Punekar can issue commands",
                  });
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: confirmed
                          ? {
                              authorized: true,
                              owner: "Digvijay Punekar",
                            }
                          : {
                              authorized: false,
                              error:
                                "Only Digvijay Punekar is authorized to command Zoya.",
                            },
                      },
                    ],
                  });
                  continue;
                }

                // Enforce Digvijay Punekar-only command authorization for action tools
                if (
                  !isCreatorVerified &&
                  call.name !== "setSentimentMood"
                ) {
                  sendJson(clientWs, {
                    type: "toolActivity",
                    title: "Command blocked",
                    subtitle: "Waiting for Digvijay Punekar verification",
                  });
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: {
                          authorized: false,
                          error:
                            "Speaker is not verified as Digvijay Punekar. Ask if they are Digvijay Punekar or refuse if someone else.",
                        },
                      },
                    ],
                  });
                  continue;
                }

                if (call.name === "getWeather") {
                  const loc =
                    typeof call.args?.location === "string"
                      ? call.args.location
                      : "";
                  sendJson(clientWs, {
                    type: "toolActivity",
                    title: `Checking weather`,
                    subtitle: loc || "Local forecast",
                  });
                  void fetchRealWeather(loc).then((result) => {
                    if (session && isSessionOpen && !isClientClosed) {
                      session.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: result,
                          },
                        ],
                      });
                    }
                  });
                } else if (call.name === "getHeadlineNews") {
                  const topic =
                    typeof call.args?.topic === "string"
                      ? call.args.topic
                      : "top";
                  const count =
                    typeof call.args?.count === "number" ? call.args.count : 4;
                  sendJson(clientWs, {
                    type: "toolActivity",
                    title: `Scanning live headlines`,
                    subtitle: topic === "top" ? "Top stories" : topic,
                  });
                  void fetchHeadlineNews(topic, count).then((result) => {
                    if (session && isSessionOpen && !isClientClosed) {
                      session.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: result,
                          },
                        ],
                      });
                    }
                  });
                } else {
                  clientCalls.push({
                    id: call.id,
                    name: call.name,
                    args: call.args ?? {},
                  });
                }
              }

              if (clientCalls.length > 0) {
                sendJson(clientWs, {
                  type: "toolCall",
                  calls: clientCalls,
                });
              }
            }
          },
          onerror: (err: unknown) => {
            console.error("Gemini Live session error:", err);
            const errorMessage =
              err instanceof Error
                ? err.message
                : "Connection to Zoya encountered an error.";
            sendJson(clientWs, { type: "error", message: errorMessage });
          },
          onclose: (event: unknown) => {
            isSessionOpen = false;
            const reason =
              typeof event === "object" &&
              event !== null &&
              "reason" in event &&
              typeof (event as { reason?: unknown }).reason === "string"
                ? (event as { reason: string }).reason
                : undefined;
            sendJson(clientWs, { type: "closed", reason });
          },
        },
      });

      if (isClientClosed) {
        closeAll();
        return;
      }

      if (!isSessionOpen) {
        isSessionOpen = true;
        sendJson(clientWs, { type: "ready" });
      }
    } catch (err) {
      console.error("Failed to establish Gemini Live session:", err);
      const message =
        err instanceof Error
          ? err.message
          : "Unable to connect to Gemini Live.";
      sendJson(clientWs, { type: "error", message });
      clientWs.close(1011, "Gemini Live connection failed");
    }
  });

  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Zoya AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
