import { Check, ExternalLink, Globe, Sparkles, X } from "lucide-react";
import { BrowserActionEvent } from "../types/assistant";

interface ActionCardProps {
  action: BrowserActionEvent;
  onDismiss: () => void;
}

export function ActionCard({ action, onDismiss }: ActionCardProps) {
  const Icon =
    action.type === "website"
      ? ExternalLink
      : action.type === "clipboard"
        ? Check
        : action.type === "info"
          ? Globe
          : Sparkles;

  return (
    <div
      role="status"
      className="mx-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#12121c]/90 px-4 py-3 backdrop-blur-md shadow-2xl"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5 text-pink-400">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-zinc-100">
            {action.title}
          </p>
          <p className="truncate text-xs text-zinc-400">{action.subtitle}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {action.url && (
          <a
            href={action.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-pink-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-pink-400 whitespace-nowrap shrink-0"
          >
            Open
          </a>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-white/5 hover:text-zinc-200"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
