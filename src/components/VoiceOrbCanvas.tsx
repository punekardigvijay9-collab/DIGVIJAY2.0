import { useEffect, useRef } from "react";
import {
  AssistantStatus,
  AudioMetrics,
  SentimentMood,
} from "../types/assistant";

interface VoiceOrbCanvasProps {
  status: AssistantStatus;
  mood: SentimentMood;
  isMuted: boolean;
  getMetrics: () => AudioMetrics;
}

const MOOD_RGB: Record<
  SentimentMood,
  { primary: [number, number, number]; secondary: [number, number, number] }
> = {
  playful: { primary: [236, 72, 153], secondary: [244, 114, 182] }, // Pink
  sassy: { primary: [168, 85, 247], secondary: [192, 132, 252] }, // Purple
  flirty: { primary: [244, 63, 94], secondary: [251, 113, 133] }, // Rose-coral
  warm: { primary: [245, 158, 11], secondary: [251, 146, 60] }, // Warm amber
  cool: { primary: [34, 211, 238], secondary: [99, 102, 241] }, // Icy cyan
};

export function VoiceOrbCanvas({
  status,
  mood,
  isMuted,
  getMetrics,
}: VoiceOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef(status);
  const moodRef = useRef(mood);
  const mutedRef = useRef(isMuted);
  const getMetricsRef = useRef(getMetrics);

  statusRef.current = status;
  moodRef.current = mood;
  mutedRef.current = isMuted;
  getMetricsRef.current = getMetrics;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let rafId = 0;
    let smoothedLevel = 0;
    const smoothedBins = new Array<number>(40).fill(0);
    let phase = 0;

    // Smooth RGB interpolation state for fluid sentiment color transitions
    const currentPrimary: [number, number, number] = [...MOOD_RGB.playful.primary];
    const currentSecondary: [number, number, number] = [
      ...MOOD_RGB.playful.secondary,
    ];

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = Math.min(parent.clientWidth, parent.clientHeight);
      canvas.width = Math.max(1, Math.floor(size * dpr));
      canvas.height = Math.max(1, Math.floor(size * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) {
      observer.observe(canvas.parentElement);
    }

    const render = () => {
      const parent = canvas.parentElement;
      if (!parent) {
        rafId = requestAnimationFrame(render);
        return;
      }

      const size = Math.min(parent.clientWidth, parent.clientHeight);
      const cx = size / 2;
      const cy = size / 2;
      const baseRadius = size * 0.255;

      const currentStatus = statusRef.current;
      const targetPalette = MOOD_RGB[moodRef.current];
      const metrics = getMetricsRef.current();

      // Smoothly interpolate primary & secondary sentiment RGBs
      for (let c = 0; c < 3; c++) {
        currentPrimary[c] +=
          (targetPalette.primary[c] - currentPrimary[c]) * 0.08;
        currentSecondary[c] +=
          (targetPalette.secondary[c] - currentSecondary[c]) * 0.08;
      }

      const r1 = Math.round(currentPrimary[0]);
      const g1 = Math.round(currentPrimary[1]);
      const b1 = Math.round(currentPrimary[2]);
      const r2 = Math.round(currentSecondary[0]);
      const g2 = Math.round(currentSecondary[1]);
      const b2 = Math.round(currentSecondary[2]);

      const targetLevel =
        currentStatus === "speaking"
          ? metrics.outputLevel
          : currentStatus === "listening" && !mutedRef.current
            ? metrics.inputLevel
            : 0;

      smoothedLevel += (targetLevel - smoothedLevel) * 0.22;
      for (let i = 0; i < smoothedBins.length; i++) {
        const srcIdx = Math.floor(
          (i / smoothedBins.length) * metrics.bins.length
        );
        const targetBin =
          currentStatus === "listening" || currentStatus === "speaking"
            ? metrics.bins[srcIdx] || 0
            : 0;
        smoothedBins[i] += (targetBin - smoothedBins[i]) * 0.26;
      }

      if (!prefersReducedMotion) {
        phase +=
          currentStatus === "speaking"
            ? 0.048
            : currentStatus === "connecting"
              ? 0.06
              : currentStatus === "listening"
                ? 0.026
                : 0.012;
      }

      ctx.clearRect(0, 0, size, size);

      // Multi-layered sentiment-reactive ambient aura
      const auraRadius = baseRadius * (1.72 + smoothedLevel * 0.62);
      const auraAlpha =
        currentStatus === "disconnected"
          ? 0.14
          : currentStatus === "connecting"
            ? 0.26
            : currentStatus === "speaking"
              ? 0.38 + smoothedLevel * 0.32
              : 0.22 + smoothedLevel * 0.24;

      const aura = ctx.createRadialGradient(
        cx,
        cy,
        baseRadius * 0.32,
        cx,
        cy,
        auraRadius
      );
      if (currentStatus === "listening" && !mutedRef.current) {
        aura.addColorStop(0, `rgba(244, 244, 250, ${auraAlpha * 0.48})`);
        aura.addColorStop(0.45, `rgba(${r1}, ${g1}, ${b1}, ${auraAlpha * 0.65})`);
        aura.addColorStop(1, "rgba(7, 7, 11, 0)");
      } else {
        aura.addColorStop(0, `rgba(${r1}, ${g1}, ${b1}, ${auraAlpha})`);
        aura.addColorStop(0.55, `rgba(${r2}, ${g2}, ${b2}, ${auraAlpha * 0.45})`);
        aura.addColorStop(1, "rgba(7, 7, 11, 0)");
      }
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, auraRadius, 0, Math.PI * 2);
      ctx.fill();

      // Subtle outer orbital guide ring
      ctx.strokeStyle =
        currentStatus === "disconnected"
          ? "rgba(255, 255, 255, 0.07)"
          : `rgba(${r1}, ${g1}, ${b1}, 0.22)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.46, 0, Math.PI * 2);
      ctx.stroke();

      if (currentStatus === "connecting") {
        ctx.save();
        ctx.strokeStyle = `rgba(${r1}, ${g1}, ${b1}, 0.88)`;
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius * 1.18, phase, phase + Math.PI * 0.85);
        ctx.stroke();

        ctx.strokeStyle = `rgba(${r2}, ${g2}, ${b2}, 0.5)`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          baseRadius * 1.32,
          -phase * 1.3,
          -phase * 1.3 + Math.PI * 0.55
        );
        ctx.stroke();
        ctx.restore();
      } else if (
        currentStatus === "listening" ||
        currentStatus === "speaking"
      ) {
        const pointCount = 80;
        const ringRadius = baseRadius * (1.14 + smoothedLevel * 0.09);
        const barCount = smoothedBins.length;

        // Radial audio-reactive frequency bars
        for (let i = 0; i < barCount; i++) {
          const angle =
            (i / barCount) * Math.PI * 2 - Math.PI / 2 + phase * 0.22;
          const energy = smoothedBins[i];
          const innerR = ringRadius + 4;
          const outerR = innerR + 4 + energy * (baseRadius * 0.38);

          const alpha =
            currentStatus === "speaking"
              ? 0.36 + energy * 0.62
              : 0.22 + energy * 0.56;

          ctx.strokeStyle =
            currentStatus === "speaking"
              ? i % 2 === 0
                ? `rgba(${r1}, ${g1}, ${b1}, ${alpha})`
                : `rgba(${r2}, ${g2}, ${b2}, ${alpha})`
              : `rgba(244, 244, 250, ${alpha})`;

          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(
            cx + Math.cos(angle) * innerR,
            cy + Math.sin(angle) * innerR
          );
          ctx.lineTo(
            cx + Math.cos(angle) * outerR,
            cy + Math.sin(angle) * outerR
          );
          ctx.stroke();
        }

        // Closed sentiment-colored harmonic waveform
        ctx.beginPath();
        for (let i = 0; i <= pointCount; i++) {
          const angle = (i / pointCount) * Math.PI * 2;
          const binIndex = Math.floor((i / pointCount) * barCount) % barCount;
          const binVal = smoothedBins[binIndex];
          const harmonic =
            Math.sin(angle * 3 + phase * 2.2) * (3 + smoothedLevel * 11) +
            Math.cos(angle * 5 - phase * 1.6) * (2 + binVal * 15);
          const r = ringRadius + harmonic;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle =
          currentStatus === "speaking"
            ? `rgba(${r1}, ${g1}, ${b1}, 0.9)`
            : "rgba(244, 244, 250, 0.58)";
        ctx.lineWidth = currentStatus === "speaking" ? 2.4 : 1.5;
        ctx.stroke();

        // Secondary delicate inner harmonic wave during speaking
        if (currentStatus === "speaking") {
          ctx.beginPath();
          for (let i = 0; i <= pointCount; i++) {
            const angle = (i / pointCount) * Math.PI * 2;
            const binIndex =
              Math.floor((i / pointCount) * barCount) % barCount;
            const binVal = smoothedBins[binIndex];
            const harmonic =
              Math.cos(angle * 4 - phase * 2.6) * (2 + binVal * 9);
            const r = baseRadius * 0.94 + harmonic;
            const x = cx + Math.cos(angle) * r;
            const y = cy + Math.sin(angle) * r;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle = `rgba(${r2}, ${g2}, ${b2}, 0.45)`;
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }
      } else {
        // Idle poised breathing ring
        const breatheOffset = prefersReducedMotion
          ? 0
          : Math.sin(phase * 1.5) * 3;
        ctx.strokeStyle = `rgba(${r1}, ${g1}, ${b1}, 0.3)`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius * 1.15 + breatheOffset, 0, Math.PI * 2);
        ctx.stroke();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 m-auto h-full w-full"
    />
  );
}
