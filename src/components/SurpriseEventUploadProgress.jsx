import React from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, UploadCloud } from "lucide-react";

const SurpriseEventUploadProgress = ({ progress, className = "" }) => {
  if (!progress) return null;
  const isError = progress.phase === "error";
  const isComplete = progress.phase === "complete";
  const isSaving = progress.phase === "saving";
  const percent = Math.max(0, Math.min(100, progress.percent || 0));

  return (
    <section
      aria-live="polite"
      className={`rounded-xl border p-4 ${isError ? "border-red-200 bg-red-50" : isComplete ? "border-emerald-200 bg-emerald-50" : "border-purple-200 bg-purple-50"} ${className}`}
    >
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 ${isError ? "text-red-600" : isComplete ? "text-emerald-600" : "text-purple-600"}`}>
          {isError ? <AlertCircle size={18} /> : isComplete ? <CheckCircle2 size={18} /> : isSaving ? <LoaderCircle size={18} className="animate-spin" /> : <UploadCloud size={18} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <p className={`text-sm font-bold ${isError ? "text-red-800" : isComplete ? "text-emerald-800" : "text-slate-800"}`}>
              {isSaving ? "Saving event" : isError ? "Upload failed" : isComplete ? "Upload complete" : progress.phase === "queueing" ? "Queueing video processing" : progress.phase === "processing" ? "Video processing started" : progress.phase === "queued" ? "Video queued for processing" : "Uploading event media"}
            </p>
            {!isError && !isSaving && !isComplete && <span className="text-xs font-semibold text-slate-600">{percent}%</span>}
          </div>
          <p className={`mt-1 break-words text-xs ${isError ? "text-red-700" : "text-slate-600"}`}>
            {progress.message || progress.status || (isSaving ? "Saving the event details…" : "Preparing your media…")}
          </p>
          {progress.fileName && !isError && !isSaving && !isComplete && (
            <p className="mt-1 truncate text-[11px] text-slate-500">
              {progress.fileCount > 1 ? `File ${progress.fileIndex} of ${progress.fileCount}: ` : ""}{progress.fileName}
            </p>
          )}
          {!isError && !isSaving && !isComplete && (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/80">
              <div className="h-full rounded-full bg-purple-600 transition-[width] duration-200" style={{ width: `${percent}%` }} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default SurpriseEventUploadProgress;
