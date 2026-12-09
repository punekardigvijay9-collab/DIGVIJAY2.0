import { useCallback, useEffect, useRef, useState } from "react";
import { User } from "firebase/auth";
import {
  AudioLines,
  HardDrive,
  Loader2,
  Lock,
  LogOut,
  Mic,
  MicOff,
  Power,
  ShieldCheck,
  Volume2,
  Waves,
} from "lucide-react";
import { ActionCard } from "./components/ActionCard";
import { DriveConfirmDialog } from "./components/DriveConfirmDialog";
import { GoogleSignInButton } from "./components/GoogleSignInButton";
import { VoiceOrbCanvas } from "./components/VoiceOrbCanvas";
import {
  googleSignIn,
  initAuth,
  logoutGoogle,
} from "./services/googleAuth";
import { LiveSession } from "./services/LiveSession";
import {
  AssistantStatus,
  AudioMetrics,
  BrowserActionEvent,
  DriveMutationConfirmation,
  LanguageOption,
  SentimentMood,
  VoiceOption,
} from "./types/assistant";

const VOICE_OPTIONS: VoiceOption[] = ["Zephyr", "Kore", "Aoede", "Leda"];
const LANGUAGE_OPTIONS: Array<{ value: LanguageOption; label: string }> = [
  { value: "auto", label: "HI / MR" },
  { value: "hindi", label: "Hindi" },
  { value: "marathi", label: "Marathi" },
];

const MOOD_THEME: Record<
  SentimentMood,
  {
    label: string;
    ambientBg: string;
    coreRing: string;
    coreGlow: string;
    accentText: string;
  }
> = {
  playful: {
    label: "Playful",
    ambientBg: "bg-pink-500/18",
    coreRing: "border-pink-400/50",
    coreGlow: "shadow-[0_0_52px_-8px_rgba(236,72,153,0.65)]",
    accentText: "text-pink-300",
  },
  sassy: {
    label: "Sassy",
    ambientBg: "bg-purple-500/20",
    coreRing: "border-purple-400/50",
    coreGlow: "shadow-[0_0_52px_-8px_rgba(168,85,247,0.68)]",
    accentText: "text-purple-300",
  },
  flirty: {
    label: "Flirty",
    ambientBg: "bg-rose-500/18",
    coreRing: "border-rose-400/50",
    coreGlow: "shadow-[0_0_52px_-8px_rgba(244,63,94,0.65)]",
    accentText: "text-rose-300",
  },
  warm: {
    label: "Warm",
    ambientBg: "bg-amber-500/16",
    coreRing: "border-amber-400/45",
    coreGlow: "shadow-[0_0_52px_-8px_rgba(245,158,11,0.58)]",
    accentText: "text-amber-300",
  },
  cool: {
    label: "Cool",
    ambientBg: "bg-cyan-500/16",
    coreRing: "border-cyan-400/45",
    coreGlow: "shadow-[0_0_52px_-8px_rgba(34,211,238,0.58)]",
    accentText: "text-cyan-300",
  },
};

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function App() {
  const [status, setStatus] = useState<AssistantStatus>("disconnected");
  const [mood, setMood] = useState<SentimentMood>("playful");
  const [voice, setVoice] = useState<VoiceOption>("Zephyr");
  const [language, setLanguage] = useState<LanguageOption>("auto");
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<BrowserActionEvent | null>(
    null
  );
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showVoiceMenu, setShowVoiceMenu] = useState(false);
  const [isCreatorVerified, setIsCreatorVerified] = useState(false);

  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [showDrivePrompt, setShowDrivePrompt] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<DriveMutationConfirmation | null>(null);

  const sessionRef = useRef<LiveSession | null>(null);
  const actionTimerRef = useRef<number | null>(null);
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(
    null
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setGoogleUser(user);
        setNeedsAuth(false);
        setShowDrivePrompt(false);
      },
      () => {
        setGoogleUser(null);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const session = new LiveSession({
      onStatusChange: (nextStatus) => {
        setStatus(nextStatus);
        if (nextStatus === "disconnected") {
          setIsMuted(false);
          setIsCreatorVerified(false);
        }
      },
      onError: (msg) => {
        setErrorMessage(msg);
      },
      onBrowserAction: (action) => {
        setActiveAction(action);
        if (actionTimerRef.current) {
          window.clearTimeout(actionTimerRef.current);
        }
        actionTimerRef.current = window.setTimeout(() => {
          setActiveAction(null);
        }, 7000);
      },
      onMoodChange: (nextMood) => {
        setMood(nextMood);
      },
      onCreatorAuthChange: (verified) => {
        setIsCreatorVerified(verified);
      },
      onDriveAuthRequired: () => {
        setNeedsAuth(true);
        setShowDrivePrompt(true);
      },
      onConfirmDriveMutation: (request) => {
        return new Promise<boolean>((resolve) => {
          if (confirmResolverRef.current) {
            confirmResolverRef.current(false);
          }
          confirmResolverRef.current = resolve;
          setPendingConfirmation(request);
        });
      },
    });

    sessionRef.current = session;

    return () => {
      if (confirmResolverRef.current) {
        confirmResolverRef.current(false);
        confirmResolverRef.current = null;
      }
      if (actionTimerRef.current) {
        window.clearTimeout(actionTimerRef.current);
      }
      void session.disconnect();
    };
  }, []);

  useEffect(() => {
    if (status === "disconnected" || status === "connecting") {
      setElapsedSeconds(0);
      return;
    }

    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [status]);

  const getMetrics = useCallback((): AudioMetrics => {
    if (!sessionRef.current) {
      return {
        inputLevel: 0,
        outputLevel: 0,
        spectralCentroid: 0.5,
        bins: [],
      };
    }
    return sessionRef.current.getAudioMetrics(24);
  }, []);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMessage(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setGoogleUser(result.user);
        setNeedsAuth(false);
        setShowDrivePrompt(false);
        setActiveAction({
          id: `${Date.now()}`,
          type: "info",
          title: "Google Drive connected",
          subtitle: result.user.email || "Ready for voice Drive commands",
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Google sign-in failed. Please try again."
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logoutGoogle();
    setGoogleUser(null);
    setNeedsAuth(true);
  };

  const handleConfirmResponse = (confirmed: boolean) => {
    if (confirmResolverRef.current) {
      confirmResolverRef.current(confirmed);
      confirmResolverRef.current = null;
    }
    setPendingConfirmation(null);
  };

  const handlePowerToggle = async () => {
    const session = sessionRef.current;
    if (!session) return;

    setShowVoiceMenu(false);

    if (status === "disconnected") {
      await session.connect(voice, language);
    } else {
      await session.disconnect();
    }
  };

  const handleMuteToggle = () => {
    const session = sessionRef.current;
    if (!session || status === "disconnected" || status === "connecting") {
      return;
    }
    const nextMuted = !isMuted;
    session.setMuted(nextMuted);
    setIsMuted(nextMuted);
  };

  const handleVoiceSelect = async (selected: VoiceOption) => {
    setVoice(selected);
    setShowVoiceMenu(false);
    const session = sessionRef.current;
    if (session && status !== "disconnected") {
      await session.disconnect();
      await session.connect(selected, language);
    }
  };

  const handleLanguageSelect = async (selected: LanguageOption) => {
    if (selected === language) return;
    setLanguage(selected);
    const session = sessionRef.current;
    if (session && status !== "disconnected") {
      await session.disconnect();
      await session.connect(voice, selected);
    }
  };

  const moodTheme = MOOD_THEME[mood];
  const isConnected = status === "listening" || status === "speaking";

  const statusLabel =
    status === "disconnected"
      ? "Idle"
      : status === "connecting"
        ? "Connecting"
        : status === "speaking"
          ? "Speaking"
          : isMuted
            ? "Muted"
            : "Listening";

  const statusHint =
    status === "disconnected"
      ? "Tap the orb to start talking with Zoya"
      : status === "connecting"
        ? "Tuning into Zoya's voice channel"
        : status === "speaking"
          ? `${moodTheme.label} tone`
          : isMuted
            ? "Microphone paused"
            : "Go ahead, she's listening";

  return (
    <div className="relative flex h-[100dvh] w-full flex-col justify-between overflow-hidden bg-[#07070b] text-zinc-100 select-none">
      {/* Dynamic Sentiment Ambient Field */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className={`absolute left-1/2 top-1/2 h-[34rem] w-[34rem] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[128px] transition-colors duration-700 sm:h-[46rem] sm:w-[46rem] ${
            status === "disconnected" ? "bg-pink-500/8" : moodTheme.ambientBg
          }`}
        />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0%,#07070b_74%)]" />
      </div>

      {/* Compact Top Bar */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-2 px-4 pt-2 sm:px-8">
        <span className="font-display text-lg font-semibold tracking-tight text-zinc-100 whitespace-nowrap shrink-0">
          Zoya
        </span>

        <div className="relative flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isConnected && (
            <span className="hidden font-mono-tabular text-xs font-medium text-zinc-400 md:inline whitespace-nowrap shrink-0">
              {formatDuration(elapsedSeconds)}
            </span>
          )}

          {needsAuth ? (
            <div className="hidden sm:block">
              <GoogleSignInButton
                onClick={() => void handleGoogleLogin()}
                disabled={isLoggingIn}
                compact
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleGoogleLogout()}
              title={`Google Drive connected (${googleUser?.email || "Signed in"}). Click to sign out.`}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#12121c]/80 px-2.5 text-xs font-medium text-zinc-200 backdrop-blur-md transition-colors hover:border-white/20 hover:bg-[#191926] whitespace-nowrap shrink-0"
            >
              <HardDrive
                className="h-3.5 w-3.5 text-emerald-400"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Drive</span>
              <LogOut
                className="h-3 w-3 text-zinc-400"
                aria-hidden="true"
              />
            </button>
          )}

          <div
            role="group"
            aria-label="Conversation language"
            className="flex items-center rounded-xl border border-white/10 bg-[#12121c]/80 p-0.5 backdrop-blur-md shrink-0"
          >
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = language === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => void handleLanguageSelect(opt.value)}
                  aria-pressed={active}
                  className={`min-h-[40px] rounded-[10px] px-2 text-xs font-medium transition-colors sm:px-2.5 whitespace-nowrap shrink-0 ${
                    active
                      ? "bg-white/12 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {isConnected && (
            <button
              type="button"
              onClick={() =>
                sessionRef.current?.setCreatorAuthorized(!isCreatorVerified)
              }
              title={
                isCreatorVerified
                  ? "Commands unlocked for Digvijay Punekar"
                  : "Commands locked until Digvijay Punekar verifies"
              }
              className={`flex min-h-[44px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium backdrop-blur-md transition-colors sm:px-3 whitespace-nowrap shrink-0 ${
                isCreatorVerified
                  ? "border-emerald-400/30 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20"
                  : "border-white/10 bg-[#12121c]/80 text-zinc-300 hover:border-white/20 hover:bg-[#191926]"
              }`}
            >
              {isCreatorVerified ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">Digvijay</span>
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5 text-pink-400" aria-hidden="true" />
                  <span className="hidden md:inline">Owner Lock</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowVoiceMenu((prev) => !prev)}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#12121c]/80 px-2.5 text-xs font-medium text-zinc-200 backdrop-blur-md transition-colors hover:border-white/20 hover:bg-[#191926] sm:px-3 whitespace-nowrap shrink-0"
          >
            <Volume2 className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            <span>{voice}</span>
          </button>

          {showVoiceMenu && (
            <div
              role="menu"
              aria-label="Select Zoya voice preset"
              className="absolute right-0 top-12 z-30 w-40 rounded-2xl border border-white/10 bg-[#12121c]/95 p-1.5 shadow-2xl backdrop-blur-xl"
            >
              {VOICE_OPTIONS.map((option) => {
                const active = option === voice;
                return (
                  <button
                    key={option}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => void handleVoiceSelect(option)}
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-left text-xs font-medium transition-colors ${
                      active
                        ? "bg-white/10 text-white"
                        : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
                    }`}
                  >
                    <span>{option}</span>
                    {active && (
                      <span className="text-[11px] text-pink-400">Active</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* Center Stage: Voice Orb & Central Mic/Power Core */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-5">
        <div className="relative flex h-[280px] w-[280px] items-center justify-center sm:h-[380px] sm:w-[380px] lg:h-[420px] lg:w-[420px]">
          <VoiceOrbCanvas
            status={status}
            mood={mood}
            isMuted={isMuted}
            getMetrics={getMetrics}
          />

          {/* Central Mic / Power Button */}
          <button
            type="button"
            onClick={() => void handlePowerToggle()}
            aria-label={
              status === "disconnected"
                ? "Connect and start talking with Zoya"
                : "Disconnect Zoya voice session"
            }
            className={`group relative z-10 flex h-24 w-24 items-center justify-center rounded-full border backdrop-blur-xl transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07070b] active:scale-95 sm:h-28 sm:w-28 ${
              status === "disconnected"
                ? "border-white/15 bg-[#12121c]/90 text-zinc-100 hover:border-pink-400/50 hover:shadow-[0_0_40px_-8px_rgba(236,72,153,0.45)]"
                : status === "connecting"
                  ? "border-white/20 bg-[#151522]/90 text-zinc-100"
                  : status === "speaking"
                    ? `${moodTheme.coreRing} ${moodTheme.coreGlow} bg-[#16121f]/95 text-white`
                    : "border-white/30 bg-[#151522]/95 text-white shadow-[0_0_44px_-10px_rgba(255,255,255,0.28)]"
            }`}
          >
            {status === "disconnected" ? (
              <Mic
                className="h-9 w-9 text-zinc-100 transition-transform duration-200 group-hover:scale-105 sm:h-10 sm:w-10"
                aria-hidden="true"
              />
            ) : status === "connecting" ? (
              <Loader2
                className="h-9 w-9 animate-spin text-pink-400 sm:h-10 sm:w-10"
                aria-hidden="true"
              />
            ) : status === "speaking" ? (
              <AudioLines
                className={`h-9 w-9 transition-colors duration-300 sm:h-10 sm:w-10 ${moodTheme.accentText}`}
                aria-hidden="true"
              />
            ) : isMuted ? (
              <MicOff
                className="h-9 w-9 text-zinc-400 sm:h-10 sm:w-10"
                aria-hidden="true"
              />
            ) : (
              <Waves
                className="h-9 w-9 text-zinc-100 sm:h-10 sm:w-10"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        {/* Explicit Voice State Readout */}
        <div className="mt-4 flex flex-col items-center text-center">
          <div className="flex items-center gap-2">
            <span className="font-display text-xl font-semibold tracking-tight text-zinc-100 sm:text-2xl">
              {statusLabel}
            </span>
            {status === "speaking" && (
              <>
                <span aria-hidden="true" className="text-zinc-600">
                  ·
                </span>
                <span
                  className={`text-sm font-medium transition-colors duration-500 ${moodTheme.accentText}`}
                >
                  {moodTheme.label}
                </span>
              </>
            )}
          </div>
          <p className="mt-1.5 text-sm text-zinc-400">{statusHint}</p>
        </div>
      </main>

      {/* Bottom Thumb Zone: Auth Prompt, Tool Action Feedback & Controls */}
      <footer className="relative z-20 flex shrink-0 flex-col gap-3 px-5 pb-6 sm:px-8 sm:pb-8">
        {errorMessage && (
          <div
            role="alert"
            className="mx-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-950/50 px-4 py-3 text-xs text-rose-200 backdrop-blur-md"
          >
            <span className="leading-relaxed">{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="min-h-[36px] shrink-0 rounded-lg px-2.5 font-medium text-rose-200 hover:bg-white/10"
            >
              Dismiss
            </button>
          </div>
        )}

        {needsAuth && (showDrivePrompt || status === "disconnected") && (
          <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#12121c]/85 px-4 py-2.5 backdrop-blur-md sm:hidden">
            <span className="text-xs text-zinc-300">
              Connect Google Drive
            </span>
            <GoogleSignInButton
              onClick={() => void handleGoogleLogin()}
              disabled={isLoggingIn}
              compact
            />
          </div>
        )}

        {needsAuth && showDrivePrompt && (
          <div className="mx-auto hidden w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#12121c]/90 px-4 py-3 backdrop-blur-md sm:flex">
            <span className="text-xs text-zinc-300">
              Sign in to let Zoya access your Google Drive
            </span>
            <GoogleSignInButton
              onClick={() => void handleGoogleLogin()}
              disabled={isLoggingIn}
              compact
            />
          </div>
        )}

        {activeAction && (
          <ActionCard
            action={activeAction}
            onDismiss={() => setActiveAction(null)}
          />
        )}

        <div className="mx-auto flex w-full max-w-sm items-center justify-center gap-3">
          {isConnected ? (
            <>
              <button
                type="button"
                onClick={handleMuteToggle}
                aria-pressed={isMuted}
                className={`flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl border px-5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isMuted
                    ? "border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20"
                    : "border-white/10 bg-[#12121c]/85 text-zinc-200 hover:border-white/20 hover:bg-[#191926]"
                }`}
              >
                {isMuted ? (
                  <>
                    <MicOff className="h-4 w-4" aria-hidden="true" />
                    <span>Unmute</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span>Mute Mic</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handlePowerToggle()}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/15 px-5 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/25 whitespace-nowrap"
              >
                <Power className="h-4 w-4" aria-hidden="true" />
                <span>End Session</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={status === "connecting"}
              onClick={() => void handlePowerToggle()}
              className="flex min-h-[50px] w-full max-w-[260px] items-center justify-center gap-2.5 rounded-2xl bg-zinc-100 px-6 text-sm font-semibold text-zinc-950 transition-all hover:bg-white active:scale-[0.98] disabled:opacity-60 whitespace-nowrap"
            >
              {status === "connecting" ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Connecting</span>
                </>
              ) : (
                <>
                  <Power className="h-4 w-4" aria-hidden="true" />
                  <span>Wake Zoya</span>
                </>
              )}
            </button>
          )}
        </div>
      </footer>

      {pendingConfirmation && (
        <DriveConfirmDialog
          request={pendingConfirmation}
          onConfirm={() => handleConfirmResponse(true)}
          onCancel={() => handleConfirmResponse(false)}
        />
      )}
    </div>
  );
}
