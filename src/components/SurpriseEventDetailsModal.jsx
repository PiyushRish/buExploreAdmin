import React, { useState } from "react";
import {
  X,
  Sparkles,
  Calendar,
  MapPin,
  Tag,
  Film,
  UploadCloud,
  Edit,
  Trash2,
  RotateCcw,
  AlertTriangle,
  Clock,
  User,
  CheckCircle,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Play,
  Save,
  Eye,
  Lock,
  Unlock,
  Plus,
} from "lucide-react";
import {
  updateSurpriseEvent,
  softDeleteSurpriseEvent,
  restoreSurpriseEvent,
  hardDeleteSurpriseEvent,
} from "../api/surpriseEvents.api";
import toast from "react-hot-toast";
import SurpriseEventUploadProgress from "./SurpriseEventUploadProgress.jsx";
import NotificationDraftSection from "./NotificationDraftSection.jsx";
import { uploadMultipleFilesDirectToR2 } from "../utils/r2DirectUpload.js";
import { useNotificationDraft } from "../utils/useNotificationDraft.js";
import { AdImagePreview, AdVideoPreview, getMediaUrl } from "./AdMediaPreview.jsx";

const getMediaIdentity = (media) => media?.public_id || media?.key || media?.url || null;
const toInputDate = (value) => {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().split("T")[0];
};
const toEditableVariables = (metadata) => {
  const pairs = metadata
    ? Object.entries(metadata).map(([key, value]) => ({
        key,
        value: value !== null && typeof value === "object" ? JSON.stringify(value) : String(value ?? ""),
      }))
    : [];
  return pairs.length > 0
    ? pairs
    : [
        { key: "entryFee", value: "Free" },
        { key: "organizer", value: "City Culture Club" },
      ];
};

const SurpriseEventDetailsModal = ({
  event,
  isOpen,
  onClose,
  onUpdated,
  onDeleted,
}) => {
  const [mode, setMode] = useState("view"); // "view" | "edit"
  const [selectedVideoIdx, setSelectedVideoIdx] = useState(0);
  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [showActivationModal, setShowActivationModal] = useState(false);
  const { notif: activationNotif, setNotif: setActivationNotif, sendIfEnabled: sendActivationNotification } = useNotificationDraft("surprise_event");

  // Edit form state
  const [editForm, setEditForm] = useState({
    title: event?.title || "",
    description: event?.description || "",
    city: event?.city || "Jhansi",
    location: event?.location || "",
    eventType: event?.eventType || "festival",
    eventDate: toInputDate(event?.eventDate),
    endDate: toInputDate(event?.endDate),
    isActive: event?.isActive !== undefined ? event.isActive : true,
  });

  // Dynamic Key-Value Custom Variables for Event
  const [customVariables, setCustomVariables] = useState(() => toEditableVariables(event?.dynamicMetadata));

  React.useEffect(() => {
    if (!event) return;
    setUploadProgress(null);
    setShowActivationModal(false);
    setActivationNotif({ title: "", message: "", send: false });
    setSelectedVideoIdx(0);
    setSelectedPhotoIdx(0);
    setRemovedPhotoIds([]);
    setRemovedVideoIds([]);
    setNewPhotos(null);
    setNewVideos(null);
    setEditForm({
      title: event.title || "",
      description: event.description || "",
      city: event.city || "Jhansi",
      location: event.location || "",
      eventType: event.eventType || "festival",
      eventDate: toInputDate(event.eventDate),
      endDate: toInputDate(event.endDate),
      isActive: event.isActive !== undefined ? event.isActive : true,
    });

    setCustomVariables(toEditableVariables(event.dynamicMetadata));
    // Same-event refreshes must not overwrite edits or the activation choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?._id, isOpen, setActivationNotif]);

  const handleAddCustomVariable = (key = "", value = "") => {
    setCustomVariables((prev) => [
      ...prev,
      { key: key || `custom_${Date.now()}`, value: value || "" },
    ]);
  };

  const handleUpdateCustomVariable = (index, field, val) => {
    setCustomVariables((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: val } : item))
    );
  };

  const handleRemoveCustomVariable = (index) => {
    setCustomVariables((prev) => prev.filter((_, i) => i !== index));
  };

  const [removedPhotoIds, setRemovedPhotoIds] = useState([]);
  const [removedVideoIds, setRemovedVideoIds] = useState([]);
  const [newPhotos, setNewPhotos] = useState(null);
  const [newVideos, setNewVideos] = useState(null);
  const resetEditDraft = () => {
    setEditForm({
      title: event?.title || "",
      description: event?.description || "",
      city: event?.city || "Jhansi",
      location: event?.location || "",
      eventType: event?.eventType || "festival",
      eventDate: toInputDate(event?.eventDate),
      endDate: toInputDate(event?.endDate),
      isActive: event?.isActive !== undefined ? event.isActive : true,
    });
    setCustomVariables(toEditableVariables(event?.dynamicMetadata));
    setRemovedPhotoIds([]);
    setRemovedVideoIds([]);
    setNewPhotos(null);
    setNewVideos(null);
    setUploadProgress(null);
    setSelectedPhotoIdx(0);
    setSelectedVideoIdx(0);
  };
  const hasUnreadyVideos = (event?.videos || []).some((video) =>
    ["queued", "processing", "failed"].includes(video.processingStatus)
  );
  const currentVideoIdx = Math.min(selectedVideoIdx, Math.max((event?.videos?.length || 1) - 1, 0));
  const currentPhotoIdx = Math.min(selectedPhotoIdx, Math.max((event?.photos?.length || 1) - 1, 0));

  // 1-Click Take Offline (Set to Private) <-> Publish Live Toggle
  const handleToggleActiveStatus = async () => {
    const newActive = !event.isActive;
    if (newActive && hasUnreadyVideos) {
      toast.error("Wait for every video to finish processing before publishing this event.");
      return;
    }
    if (newActive) {
      setShowActivationModal(true);
      return;
    }
    setIsSubmitting(true);
    try {
      await updateSurpriseEvent(event._id, { isActive: newActive });
      toast.success("Event is now paused and hidden from users.");
      onUpdated();
      setEditForm((prev) => ({ ...prev, isActive: newActive }));
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update event status");
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmActivation = async () => {
    if (hasUnreadyVideos) {
      toast.error("Wait for every video to finish processing before publishing this event.");
      return;
    }
    setIsSubmitting(true);
    try {
      await updateSurpriseEvent(event._id, { isActive: true });
      setEditForm((prev) => ({ ...prev, isActive: true }));
      setShowActivationModal(false);
      toast.success("Surprise event is now live.");
      await sendActivationNotification({ serviceId: event._id });
      onUpdated();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to activate event");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Soft delete handler
  const handleSoftDelete = async () => {
    if (
      !window.confirm(
        `Move "${event.title}" to Trash? It will be hidden from mobile users.`
      )
    )
      return;
    setIsSubmitting(true);
    try {
      await softDeleteSurpriseEvent(event._id);
      toast.success("Event moved to trash (soft-deleted).");
      onDeleted();
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Soft delete failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Restore handler
  const handleRestore = async () => {
    setIsSubmitting(true);
    try {
      await restoreSurpriseEvent(event._id);
      toast.success("Event restored as paused. Publish it when it is ready.");
      onUpdated();
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Restore failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Hard delete handler
  const handleHardDelete = async () => {
    const confirmed = window.confirm(
        `⚠️ PERMANENT DELETION WARNING:\n\nAre you absolutely sure you want to permanently delete "${event.title}"?\n\nThis will permanently remove the record and its photos and videos from R2. This action CANNOT be undone!`
    );
    if (!confirmed) return;

    setIsSubmitting(true);
    try {
      await hardDeleteSurpriseEvent(event._id);
      toast.success("Event permanently deleted with its R2 media.");
      onDeleted();
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Hard delete failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Save edit handler
  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (editForm.endDate && editForm.endDate < editForm.eventDate) {
      toast.error("End date cannot be earlier than the event date.");
      return;
    }
    setIsSubmitting(true);
    setUploadProgress({ phase: "preparing", percent: 0, message: "Preparing event update…" });
    try {
      const keptPhotos = (event.photos || []).filter(
        (p) => !removedPhotoIds.includes(getMediaIdentity(p))
      );
      const keptVideos = (event.videos || []).filter(
        (v) => !removedVideoIds.includes(getMediaIdentity(v))
      );

      let uploadedNewPhotos = [];
      let uploadedNewVideos = [];

      if (newPhotos && newPhotos.length > 0) {
        uploadedNewPhotos = await uploadMultipleFilesDirectToR2(
          newPhotos,
          "events/surprise",
          "image",
          { sequential: true, suppressGlobalProgress: true, onProgress: (event) => setUploadProgress({ ...event, message: event.status }) }
        );
      }

      if (newVideos && newVideos.length > 0) {
        uploadedNewVideos = await uploadMultipleFilesDirectToR2(
          newVideos,
          "events/surprise",
          "video",
          { sequential: true, suppressGlobalProgress: true, onProgress: (event) => setUploadProgress({ ...event, message: event.status }) }
        );
      }

      const dynamicMetadata = {};
      customVariables.forEach((cv) => {
        const cleanKey = (cv.key || "").trim();
        if (cleanKey) {
          const rawValue = cv.value;
          if (typeof rawValue === "string" && (rawValue.trim().startsWith("{") || rawValue.trim().startsWith("["))) {
            try {
              const parsed = JSON.parse(rawValue);
              dynamicMetadata[cleanKey] = parsed && typeof parsed === "object" ? parsed : rawValue;
            } catch {
              dynamicMetadata[cleanKey] = rawValue;
            }
          } else {
            dynamicMetadata[cleanKey] = rawValue;
          }
        }
      });

      const payload = {
        title: editForm.title,
        description: editForm.description,
        city: editForm.city,
        location: editForm.location,
        eventType: editForm.eventType,
        eventDate: editForm.eventDate,
        endDate: editForm.endDate || null,
        isActive: editForm.isActive,
        dynamicMetadata,
        photos: [...keptPhotos, ...uploadedNewPhotos],
        videos: [...keptVideos, ...uploadedNewVideos],
      };

      setUploadProgress({ phase: "saving", percent: 100, message: "Saving event details. Uploaded videos will process in the background." });
      await updateSurpriseEvent(event._id, payload);
      toast.success("Surprise event details updated successfully!");
      setMode("view");
      await onUpdated();
    } catch (err) {
      setUploadProgress({ phase: "error", message: err?.response?.data?.message || err.message || "The event could not be updated." });
      toast.error(err?.response?.data?.message || "Failed to update event");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen || !event) return null;

  const activePhotos = (event.photos || []).filter(
    (p) => !removedPhotoIds.includes(getMediaIdentity(p))
  );
  const activeVideos = (event.videos || []).filter(
    (v) => !removedVideoIds.includes(getMediaIdentity(v))
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-6 animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-100">
        {/* Sticky Frosted Header */}
        <div className="sticky top-0 z-20 flex justify-between items-center px-6 py-4 bg-white/95 backdrop-blur border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center shadow-xs shrink-0">
              <Sparkles size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-black text-slate-900 text-lg truncate max-w-md">
                  {event.title}
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-purple-100 text-purple-700">
                  {event.eventType}
                </span>
                {event.isDeleted ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-amber-100 text-amber-700 flex items-center gap-1">
                    <Trash2 size={11} /> In Trash (Soft Deleted)
                  </span>
                ) : event.isActive ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-100 text-emerald-700 flex items-center gap-1 border border-emerald-200">
                    🟢 Live
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-amber-100 text-amber-700 flex items-center gap-1 border border-amber-200">
                    🔒 Paused
                  </span>
                )}

                {!event.isDeleted && (
                  <button
                    type="button"
                    onClick={handleToggleActiveStatus}
                    disabled={isSubmitting || (hasUnreadyVideos && !event.isActive)}
                    className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer flex items-center gap-1 ${
                      event.isActive
                        ? "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200"
                        : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs"
                    }`}
                    title={hasUnreadyVideos && !event.isActive
                      ? "Publishing is available after video processing finishes"
                      : event.isActive ? "Take offline / set to private" : "Publish live to mobile app users"}
                  >
                    {event.isActive ? (
                      <>
                        <Lock size={10} />
                        <span>Take Offline (Private)</span>
                      </>
                    ) : hasUnreadyVideos ? (
                      <>
                        <Clock size={10} />
                        <span>Processing — paused</span>
                      </>
                    ) : (
                      <>
                        <Unlock size={10} />
                        <span>Publish Live</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              {hasUnreadyVideos && !event.isDeleted && (
                <p className="text-[11px] font-semibold text-amber-700 mt-2">
                  {event.videos.some((video) => video.processingStatus === "failed")
                    ? "A video failed processing. Retry the upload before publishing."
                    : "Video processing runs in the background. This event stays paused until processing finishes and you publish it."}
                </p>
              )}
              <p className="text-xs text-slate-400 font-medium truncate">
                {event.location}, {event.city} • ID: {event._id}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mode === "view" ? (
              <button
                onClick={() => { resetEditDraft(); setMode("edit"); }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                <Edit size={14} /> Edit
              </button>
            ) : (
              <button
                onClick={() => { resetEditDraft(); setMode("view"); }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                <Eye size={14} /> Overview
              </button>
            )}

            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6">
          {event.isDeleted && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <AlertTriangle className="text-amber-600 shrink-0" size={20} />
                <div>
                  <p className="text-sm font-bold text-amber-900">
                    This event is soft-deleted (in Trash)
                  </p>
                  <p className="text-xs text-amber-700">
                    It is currently hidden from mobile app users. You can restore
                    it or delete it permanently.
                  </p>
                </div>
              </div>
              <button
                onClick={handleRestore}
                disabled={isSubmitting}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
              >
                <RotateCcw size={14} /> Restore Event
              </button>
            </div>
          )}

          {mode === "view" ? (
            /* ══════════════════════════════════════════════
               VIEW / OVERVIEW MODE
               ══════════════════════════════════════════════ */
            <div className="space-y-6">
              {/* Media Section: Video Player & Photo Gallery */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* 1. Videos Player */}
                <div className="bg-slate-900 rounded-2xl p-4 text-white space-y-3 flex flex-col justify-between shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2">
                      <Film size={18} className="text-pink-400" />
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-200">
                        Event Videos & Reels ({event.videos?.length || 0})
                      </h4>
                    </div>
                    {event.videos && event.videos.length > 1 && (
                      <div className="flex items-center gap-1 text-[11px] font-bold text-slate-400">
                        {event.videos.map((_, i) => (
                          <button
                            key={i}
                            onClick={() => setSelectedVideoIdx(i)}
                            className={`w-6 h-6 rounded-lg text-xs font-bold transition ${
                              currentVideoIdx === i
                                ? "bg-pink-600 text-white"
                                : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                            }`}
                          >
                            {i + 1}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {event.videos && event.videos.length > 0 ? (
                    <div className="space-y-2">
                      {event.videos[currentVideoIdx]?.processingStatus && event.videos[currentVideoIdx]?.processingStatus !== "ready" && (
                        <div className={`rounded-lg px-3 py-2 text-xs font-semibold ${event.videos[currentVideoIdx]?.processingStatus === "failed" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                          {event.videos[currentVideoIdx]?.processingStatus === "failed"
                            ? `Processing failed: ${event.videos[currentVideoIdx]?.processingError || "upload the video again"}`
                            : `Video ${event.videos[currentVideoIdx]?.processingStatus}. The event remains paused.`}
                        </div>
                      )}
                      <div className="relative rounded-xl overflow-hidden bg-black aspect-video flex items-center justify-center">
                        <AdVideoPreview
                          key={event.videos[currentVideoIdx]?.url || getMediaIdentity(event.videos[currentVideoIdx])}
                          media={event.videos[currentVideoIdx]}
                          className="w-full h-full max-h-72 object-contain"
                        />
                      </div>
                      <div className="flex justify-between items-center text-[10px] text-slate-400 pt-1">
                        <span className="truncate max-w-[200px]">
                          Public ID: {event.videos[currentVideoIdx]?.public_id || event.videos[currentVideoIdx]?.key}
                        </span>
                        <a
                          href={getMediaUrl(event.videos[currentVideoIdx], "video") || undefined}
                          target="_blank"
                          rel="noreferrer"
                          className="text-pink-400 hover:text-pink-300 flex items-center gap-1 font-semibold"
                        >
                          <ExternalLink size={11} /> Open Video
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="py-16 text-center text-slate-500 text-xs font-medium bg-slate-800/50 rounded-xl border border-dashed border-slate-800">
                      No videos uploaded for this surprise event.
                    </div>
                  )}
                </div>

                {/* 2. Photo Showcase */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                    <div className="flex items-center gap-2">
                      <Sparkles size={18} className="text-purple-600" />
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Event Photos ({event.photos?.length || 0})
                      </h4>
                    </div>
                    {event.photos && event.photos.length > 1 && (
                      <span className="text-[11px] font-bold text-slate-500">
                        {currentPhotoIdx + 1} of {event.photos.length}
                      </span>
                    )}
                  </div>

                  {event.photos && event.photos.length > 0 ? (
                    <div className="space-y-3">
                      <div className="relative rounded-xl overflow-hidden bg-slate-200 aspect-video flex items-center justify-center">
                        <AdImagePreview media={event.photos[currentPhotoIdx]} alt="Surprise Event Preview" className="w-full h-full object-cover" />
                      </div>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {event.photos.map((p, idx) => (
                          <button
                            key={idx}
                            onClick={() => setSelectedPhotoIdx(idx)}
                            className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 border-2 transition ${
                              currentPhotoIdx === idx
                                ? "border-purple-600 ring-2 ring-purple-200"
                                : "border-transparent opacity-70 hover:opacity-100"
                            }`}
                          >
                            <AdImagePreview media={p} alt="" className="w-full h-full object-cover" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="py-16 text-center text-slate-400 text-xs font-medium bg-white rounded-xl border border-dashed border-slate-200">
                      No photos uploaded for this surprise event.
                    </div>
                  )}
                </div>
              </div>

              {/* Description Box */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2 shadow-xs">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-400">
                  Full Description
                </h4>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {event.description}
                </p>
              </div>

              {/* Comprehensive Data Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-400 uppercase">
                    <Calendar size={13} className="text-purple-600" /> Event Date
                  </div>
                  <p className="text-sm font-black text-slate-900">
                    {new Date(event.eventDate).toLocaleDateString(undefined, {
                      weekday: "short",
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </p>
                </div>

                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-400 uppercase">
                    <MapPin size={13} className="text-purple-600" /> Location
                  </div>
                  <p className="text-sm font-black text-slate-900 truncate">
                    {event.location}
                  </p>
                  <p className="text-xs text-slate-500 font-semibold">{event.city}</p>
                </div>

                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-400 uppercase">
                    <Tag size={13} className="text-emerald-600" /> Entry Fee
                  </div>
                  <p className="text-sm font-black text-emerald-700">
                    {event.dynamicMetadata?.entryFee || "Free"}
                  </p>
                </div>

                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-400 uppercase">
                    <User size={13} className="text-blue-600" /> Organizer
                  </div>
                  <p className="text-sm font-black text-slate-900 truncate">
                    {event.dynamicMetadata?.organizer || "City Culture Club"}
                  </p>
                </div>
              </div>

              {/* Extra Dynamic Metadata (if any) */}
              {event.dynamicMetadata &&
                Object.keys(event.dynamicMetadata).filter(
                  (k) => !["entryFee", "organizer"].includes(k)
                ).length > 0 && (
                  <div className="bg-purple-50/50 border border-purple-100 rounded-2xl p-5 space-y-3">
                    <h4 className="text-xs font-black uppercase tracking-wider text-purple-700">
                      Additional Metadata Attributes
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {Object.entries(event.dynamicMetadata)
                        .filter(([k]) => !["entryFee", "organizer"].includes(k))
                        .map(([key, val]) => (
                          <div
                            key={key}
                            className="bg-white p-3 rounded-xl border border-purple-100 shadow-2xs"
                          >
                            <span className="text-[10px] font-bold text-slate-400 uppercase block">
                              {key}
                            </span>
                            <span className="text-xs font-bold text-slate-800">
                              {typeof val === "object"
                                ? JSON.stringify(val)
                                : String(val)}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
            </div>
          ) : (
            /* ══════════════════════════════════════════════
               EDIT DETAILS MODE
               ══════════════════════════════════════════════ */
            <form onSubmit={handleSaveEdit} className="space-y-6">
              {/* Basic Fields */}
              <div className="bg-slate-50/60 border border-slate-200 rounded-2xl p-5 space-y-4">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-purple-600"></span>
                  1. General Information
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Event Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={editForm.title}
                      onChange={(e) =>
                        setEditForm({ ...editForm, title: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-100 transition outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Event Category
                    </label>
                    <select
                      value={editForm.eventType}
                      onChange={(e) =>
                        setEditForm({ ...editForm, eventType: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-100 transition outline-hidden font-semibold"
                    >
                      <option value="festival">Festival</option>
                      <option value="cultural">Cultural</option>
                      <option value="music">Music</option>
                      <option value="food">Food</option>
                      <option value="sports">Sports</option>
                      <option value="popup">Pop-Up</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      City *
                    </label>
                    <input
                      type="text"
                      required
                      value={editForm.city}
                      onChange={(e) =>
                        setEditForm({ ...editForm, city: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-100 transition outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Venue / Specific Location *
                    </label>
                    <input
                      type="text"
                      required
                      value={editForm.location}
                      onChange={(e) =>
                        setEditForm({ ...editForm, location: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-100 transition outline-hidden"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Event Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={editForm.eventDate}
                      onChange={(e) =>
                        setEditForm({ ...editForm, eventDate: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-100 transition outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={editForm.endDate}
                      onChange={(e) =>
                        setEditForm({ ...editForm, endDate: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-100 transition outline-hidden"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Description *
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={editForm.description}
                    onChange={(e) =>
                      setEditForm({ ...editForm, description: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-200 bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-100 transition outline-hidden resize-none"
                  />
                </div>

                {/* Publication Status Selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Publication Status (Control Mobile App Visibility)
                  </label>
                  {!event.isActive && (
                    <p className="mb-2 text-[11px] font-medium text-amber-700">
                      Publish this paused event from the Publish Live button. That opens the activation and notification choices.
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div
                      onClick={() => event.isActive && setEditForm((prev) => ({ ...prev, isActive: true }))}
                      className={`p-3 rounded-2xl border transition flex flex-col justify-between ${!event.isActive ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${
                        editForm.isActive
                          ? "bg-emerald-50 border-emerald-400 ring-2 ring-emerald-200"
                          : "bg-white border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                          <CheckCircle size={13} className="text-emerald-600" /> 🟢 Live (Public)
                        </span>
                        {editForm.isActive && <span className="w-2 h-2 rounded-full bg-emerald-600"></span>}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                        Broadcast live to all mobile app users
                      </p>
                    </div>

                    <div
                      onClick={() => setEditForm((prev) => ({ ...prev, isActive: false }))}
                      className={`p-3 rounded-2xl border cursor-pointer transition flex flex-col justify-between ${
                        !editForm.isActive
                          ? "bg-amber-50 border-amber-400 ring-2 ring-amber-200"
                          : "bg-white border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
                          <Lock size={13} className="text-amber-600" /> 🔒 Private (Offline)
                        </span>
                        {!editForm.isActive && <span className="w-2 h-2 rounded-full bg-amber-600"></span>}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                        Hidden from users while fixing issues or editing
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Custom Key-Value Variables */}
              <div className="bg-slate-50/60 border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-purple-600"></span>
                      2. Custom Variables & Regional Attributes (Key-Value Pairs)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Occasional regional happenings vary widely. Add or update any key-value attributes on the fly without changing models or code.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddCustomVariable()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 active:scale-95 text-white rounded-xl text-xs font-bold transition shadow-xs self-start sm:self-auto cursor-pointer"
                  >
                    <Plus size={13} /> Add Variable
                  </button>
                </div>

                {/* Suggestion Chips */}
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                    Quick Suggestions (Click to Add):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: "entryFee", label: "Entry Fee" },
                      { key: "organizer", label: "Organizer" },
                      { key: "timings", label: "Timings" },
                      { key: "dressCode", label: "Dress Code" },
                      { key: "chiefGuest", label: "Chief Guest" },
                      { key: "specialAttraction", label: "Special Attraction" },
                      { key: "ageLimit", label: "Age Limit" },
                      { key: "foodStalls", label: "Food Stalls" },
                      { key: "parkingInfo", label: "Parking Info" },
                      { key: "registrationUrl", label: "Registration Link" },
                    ].map((item) => {
                      const exists = customVariables.some(
                        (cv) => cv.key.toLowerCase() === item.key.toLowerCase()
                      );
                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={exists}
                          onClick={() => handleAddCustomVariable(item.key, "")}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                            exists
                              ? "bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200"
                              : "bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200 cursor-pointer"
                          }`}
                        >
                          <span>+ {item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Key-Value Editor List */}
                {customVariables.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400 bg-white rounded-xl border border-dashed border-slate-200">
                    No custom variables added yet. Click a suggestion above or "+ Add Variable" to define attributes.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {customVariables.map((cv, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 p-2.5 bg-white rounded-xl border border-slate-200 shadow-2xs"
                      >
                        <div className="w-1/3 min-w-[120px]">
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-0.5">
                            Attribute / Key
                          </label>
                          <input
                            type="text"
                            value={cv.key}
                            onChange={(e) =>
                              handleUpdateCustomVariable(idx, "key", e.target.value)
                            }
                            placeholder="e.g. dressCode"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-800 border border-slate-200 bg-slate-50 focus:bg-white focus:border-purple-500 outline-hidden transition"
                          />
                        </div>

                        <div className="flex-1">
                          <label className="text-[10px] font-bold text-slate-400 uppercase block mb-0.5">
                            Value
                          </label>
                          <input
                            type="text"
                            value={cv.value}
                            onChange={(e) =>
                              handleUpdateCustomVariable(idx, "value", e.target.value)
                            }
                            placeholder="e.g. Traditional Wear / Free / 6 PM Onwards"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs text-slate-700 border border-slate-200 bg-slate-50 focus:bg-white focus:border-purple-500 outline-hidden transition"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveCustomVariable(idx)}
                          className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition self-end shrink-0 cursor-pointer"
                          title="Remove variable"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Manage Existing Photos */}
              <div className="bg-slate-50/60 border border-slate-200 rounded-2xl p-5 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-pink-500"></span>
                  3. Existing Photos ({activePhotos.length})
                </h4>

                {activePhotos.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                    {activePhotos.map((photo) => (
                      <div
                        key={getMediaIdentity(photo) || `photo-${activePhotos.indexOf(photo)}`}
                        className="relative group rounded-xl overflow-hidden aspect-square border border-slate-200 bg-white"
                      >
                        <AdImagePreview media={photo} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() =>
                            setRemovedPhotoIds((current) => [...current, getMediaIdentity(photo)].filter(Boolean))
                          }
                          className="absolute top-1 right-1 p-1 bg-red-600/90 text-white rounded-lg opacity-80 hover:opacity-100 transition"
                          title="Remove Photo"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">No existing photos</p>
                )}

                {/* Upload More Photos */}
                <div className="pt-2">
                  <label className="block text-xs font-bold text-purple-700 mb-1">
                    + Upload Additional Photos
                  </label>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={(e) => setNewPhotos(e.target.files)}
                    className="text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-purple-100 file:text-purple-700 hover:file:bg-purple-200 cursor-pointer"
                  />
                </div>
              </div>

              {/* Manage Existing Videos */}
              <div className="bg-slate-50/60 border border-slate-200 rounded-2xl p-5 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
                  4. Existing Videos ({activeVideos.length})
                </h4>

                {activeVideos.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {activeVideos.map((video) => (
                      <div
                        key={getMediaIdentity(video) || `video-${activeVideos.indexOf(video)}`}
                        className="relative rounded-xl overflow-hidden bg-slate-900 border border-slate-800 p-2 flex flex-col justify-between"
                      >
                        <AdVideoPreview media={video} className="w-full h-24 object-contain rounded-lg bg-black" />
                        <div className="flex justify-between items-center pt-2">
                          <span className="text-[10px] text-slate-400 font-mono truncate max-w-[140px]">
                            {video.public_id}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRemovedVideoIds((current) => [...current, getMediaIdentity(video)].filter(Boolean))
                            }
                            className="p-1 bg-red-600/90 text-white rounded-lg hover:bg-red-700 transition"
                            title="Remove Video"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">No existing videos</p>
                )}

                {/* Upload More Videos */}
                <div className="pt-2">
                  <label className="block text-xs font-bold text-indigo-700 mb-1">
                    + Upload Additional Teaser Videos / Reels
                  </label>
                  <input
                    type="file"
                    multiple
                    accept=".mp4,.mov,.avi,.mkv,.webm,video/mp4,video/quicktime,video/x-msvideo,video/x-matroska,video/webm"
                    onChange={(e) => setNewVideos(e.target.files)}
                    className="text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-100 file:text-indigo-700 hover:file:bg-indigo-200 cursor-pointer"
                  />
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="flex flex-col gap-3 pt-4 border-t border-slate-200">
                {uploadProgress && (isSubmitting || uploadProgress.phase === "error") && <SurpriseEventUploadProgress progress={uploadProgress} />}
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => { resetEditDraft(); setMode("view"); }}
                    disabled={isSubmitting}
                    className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-100 transition disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-6 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm shadow-md flex items-center gap-2 transition disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <span>Uploading & Saving...</span>
                    ) : (
                      <>
                        <Save size={16} />
                        <span>Save Changes</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Sticky Frosted Footer with Soft & Hard Delete Actions */}
        <div className="sticky bottom-0 z-20 flex flex-wrap justify-between items-center gap-3 px-6 py-4 bg-slate-50/95 backdrop-blur border-t border-slate-200 shrink-0">
          <div className="flex items-center gap-2">
            {!event.isDeleted && (
              event.isActive ? (
                <button
                  type="button"
                  onClick={handleToggleActiveStatus}
                  disabled={isSubmitting}
                  className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                  title="Hide from live mobile app users while fixing issues"
                >
                  <Lock size={13} />
                  <span>Take Offline (Set to Private)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleToggleActiveStatus}
                  disabled={isSubmitting || (hasUnreadyVideos && !event.isActive)}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                  title={hasUnreadyVideos
                    ? "Publishing is available after video processing finishes"
                    : "Publish live to mobile app users"}
                >
                  <Unlock size={13} />
                  <span>Publish Live</span>
                </button>
              )
            )}

            {!event.isDeleted ? (
              <button
                type="button"
                onClick={handleSoftDelete}
                disabled={isSubmitting}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                title="Hide from mobile app users without erasing data"
              >
                <Trash2 size={13} />
                Soft Delete (Move to Trash)
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRestore}
                disabled={isSubmitting}
                className="px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
              >
                <RotateCcw size={13} />
                Restore Event
              </button>
            )}

            <button
              type="button"
              onClick={handleHardDelete}
              disabled={isSubmitting}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition"
              title="Permanently erase the event and its R2 files"
            >
              <Trash2 size={13} />
              Permanent Delete (Hard)
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-bold transition shadow-2xs"
          >
            Close Details
          </button>
        </div>
      </div>
      {showActivationModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-black text-slate-900">Activate surprise event</h3>
                <p className="mt-1 text-sm text-slate-600">“{event.title}” will become visible to app users.</p>
              </div>
              <button type="button" onClick={() => setShowActivationModal(false)} disabled={isSubmitting} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50" aria-label="Close activation dialog">
                <X size={18} />
              </button>
            </div>
            <NotificationDraftSection
              serviceType="surprise_event"
              activationMode
              entityName={event.title}
              value={activationNotif}
              onChange={setActivationNotif}
            />
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => setShowActivationModal(false)} disabled={isSubmitting} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                Cancel
              </button>
              <button type="button" onClick={confirmActivation} disabled={isSubmitting || hasUnreadyVideos} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
                {isSubmitting ? "Activating…" : "Activate Event"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SurpriseEventDetailsModal;
