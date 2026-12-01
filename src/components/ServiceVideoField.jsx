import React, { useEffect, useMemo, useRef, useState } from "react";
import { Film, Trash2, UploadCloud } from "lucide-react";
import axiosClient from "../api/axiosClient.js";
import { AdVideoPreview } from "./AdMediaPreview.jsx";

const ServiceVideoField = ({
  id,
  files = [],
  onFilesChange,
  existingVideos = [],
  onRemoveExisting,
  disabled = false,
  label = "Videos",
}) => {
  const selectedFiles = Array.from(files || []);
  const supportedVideos = useMemo(() => (existingVideos || []).filter(Boolean), [existingVideos]);
  const [jobUpdates, setJobUpdates] = useState({});
  const jobUpdatesRef = useRef({});

  useEffect(() => {
    let active = true;
    let timer;
    const refreshJobs = async () => {
      const pending = supportedVideos
        .map((video) => jobUpdatesRef.current[String(video?.processingJobId)] || video)
        .filter((video) => video?.processingJobId && ["queued", "processing"].includes(video.processingStatus));
      if (!pending.length) {
        window.clearInterval(timer);
        return;
      }
      const results = await Promise.all(pending.map(async (video) => {
        const id = String(video.processingJobId);
        try {
          const response = await axiosClient.get(`/media/r2/jobs/${id}`, { skipErrorToast: true });
          const job = response.data?.job;
          if (!job) return null;
          const asset = job.status === "ready" ? job.data : job.pendingAsset;
          return [id, {
            ...video,
            ...(asset || {}),
            processingJobId: id,
            processingStatus: job.status,
            processingError: job.message || asset?.processingError || null,
          }];
        } catch {
          return null;
        }
      }));
      if (active) {
        setJobUpdates((current) => {
          const next = {
          ...current,
          ...Object.fromEntries(results.filter(Boolean)),
          };
          jobUpdatesRef.current = next;
          return next;
        });
      }
    };
    timer = window.setInterval(refreshJobs, 10000);
    refreshJobs();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [supportedVideos]);

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex items-center gap-2">
        <Film size={16} className="text-indigo-600" />
        <div>
          <h4 className="text-sm font-bold text-slate-800">{label}</h4>
          <p className="text-[11px] text-slate-500">Videos upload directly to R2; processing continues in the background.</p>
        </div>
      </div>

      {supportedVideos.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {supportedVideos.map((originalVideo, index) => {
            const id = String(originalVideo.processingJobId || "");
            const video = (id && jobUpdates[id]) || originalVideo;
            const url = video.url || video.src || video;
            const status = video.processingStatus || "ready";
            return (
              <div key={video.public_id || video.key || url || index} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <AdVideoPreview media={video} className="aspect-video w-full bg-black object-contain" />
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className={`truncate text-[11px] font-bold ${status === "ready" ? "text-emerald-700" : status === "failed" ? "text-red-700" : "text-amber-700"}`}>
                    {status === "ready" ? "Ready" : status === "failed" ? "Processing failed" : `Video ${status}`}
                    {video.processingError ? ` · ${video.processingError}` : ""}
                  </span>
                  {onRemoveExisting && (
                    <button type="button" disabled={disabled} onClick={() => onRemoveExisting(index)} className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50" aria-label="Remove video">
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <input
        id={id}
        type="file"
        multiple
        accept=".mp4,.mov,.avi,.mkv,.webm,video/mp4,video/quicktime,video/x-msvideo,video/x-matroska,video/webm"
        disabled={disabled}
        onChange={(event) => {
          onFilesChange?.(Array.from(event.target.files || []));
          event.target.value = "";
        }}
        className="sr-only"
      />
      <label htmlFor={id} className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/60 px-3 py-3 text-xs font-bold text-indigo-700 hover:bg-indigo-50 ${disabled ? "pointer-events-none opacity-50" : ""}`}>
        <UploadCloud size={16} />
        {selectedFiles.length ? `${selectedFiles.length} video${selectedFiles.length === 1 ? "" : "s"} selected` : "Select video files"}
      </label>
      {selectedFiles.length > 0 && (
        <ul className="space-y-1 text-[11px] text-slate-600">
          {selectedFiles.map((file, index) => (
            <li key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center justify-between gap-2">
              <span className="truncate">{file.name}</span>
              <button type="button" disabled={disabled} onClick={() => onFilesChange?.(selectedFiles.filter((_, i) => i !== index))} className="shrink-0 rounded p-1 text-slate-400 hover:text-red-600 disabled:opacity-50" aria-label={`Remove ${file.name}`}>
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default ServiceVideoField;
