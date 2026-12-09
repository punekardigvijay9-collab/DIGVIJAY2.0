import { AlertTriangle } from "lucide-react";
import { DriveMutationConfirmation } from "../types/assistant";

interface DriveConfirmDialogProps {
  request: DriveMutationConfirmation;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DriveConfirmDialog({
  request,
  onConfirm,
  onCancel,
}: DriveConfirmDialogProps) {
  const isDelete = request.action === "delete";

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="drive-confirm-title"
      aria-describedby="drive-confirm-desc"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-3xl border border-white/12 bg-[#12121c] p-6 shadow-2xl">
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
              isDelete
                ? "bg-rose-500/15 text-rose-400"
                : "bg-amber-500/15 text-amber-400"
            }`}
          >
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="drive-confirm-title"
              className="font-display text-lg font-semibold text-zinc-100"
            >
              {isDelete
                ? `Delete "${request.fileName}"?`
                : `Update "${request.fileName}"?`}
            </h2>
            <p
              id="drive-confirm-desc"
              className="mt-1.5 text-sm leading-relaxed text-zinc-300"
            >
              {request.description}
            </p>
          </div>
        </div>

        {request.previewContent && (
          <div className="mt-4 max-h-32 overflow-y-auto rounded-xl border border-white/8 bg-[#0b0b12] p-3 text-xs text-zinc-300">
            {request.previewContent}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-white/10 bg-white/5 px-5 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[44px] rounded-xl px-5 text-sm font-semibold text-white transition-colors ${
              isDelete
                ? "bg-rose-600 hover:bg-rose-500"
                : "bg-pink-600 hover:bg-pink-500"
            }`}
          >
            {isDelete ? "Delete" : "Confirm Update"}
          </button>
        </div>
      </div>
    </div>
  );
}
