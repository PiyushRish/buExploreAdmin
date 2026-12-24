import React, { useState } from "react";
import { ArrowLeft, Save, Trash2, Eye, MousePointer, ExternalLink, Image as ImageIcon, Video, UploadCloud, X, Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useDeleteAdMutation, useUpdateAdMutation } from "../mutations/adsMutation";
import axiosClient from "../api/axiosClient";
import toast from "react-hot-toast";
import FormField from "../components/FormField";
import { validators, runValidators, validateMediaType } from "../utils/validators";
import { RequiredNotice, Req } from "../components/RequiredTag";
import UploadProgressBar from "../components/UploadProgressBar";
import { uploadFileDirectToR2 } from "../utils/r2DirectUpload.js";
import { AdImagePreview, AdVideoPreview, LocalImagePreview, VideoProcessingStatus, displayText, firstMedia, formatLabel, getMediaUrl } from "../components/AdMediaPreview.jsx";

const STATUS_OPTIONS = ["active", "paused", "draft", "scheduled", "ended"];

const getCreativeMedia = (content, type) => {
  const candidates = type === "video"
    ? [content?.videos, content?.video, content?.media, content?.creative]
    : [content?.photos, content?.images, content?.image, content?.photo, content?.banner, content?.media, content?.creative];
  return candidates.flatMap((candidate) => Array.isArray(candidate) ? candidate : [candidate]).find((media) => getMediaUrl(media, type)) || null;
};
const getVideoProcessingMedia = (content) => {
  const candidates = [content?.videos, content?.video, content?.media, content?.creative];
  return candidates
    .map(firstMedia)
    .find((media) => ["queued", "processing", "failed"].includes(media?.processingStatus)) || null;
};

const SINGLE_ACTIVE_PLACEMENTS = new Set(["app_open", "top_banner", "bottom_banner", "notification_inbox"]);

const AdDetails = ({ ad, onBack, allAds = [] }) => {
  const updateAdMutation = useUpdateAdMutation();
  const deleteAdMutation = useDeleteAdMutation();
  const [isUploadingR2, setIsUploadingR2] = useState(false);
  const otherActiveAds = SINGLE_ACTIVE_PLACEMENTS.has(ad.placement)
    ? allAds.filter((candidate) => candidate._id !== ad._id && candidate.placement === ad.placement && candidate.status === "active")
    : [];

  const statsQuery = useQuery({
    queryKey: ["adStats", ad._id],
    queryFn: async () => {
      const res = await axiosClient.get(`/advertisment/stats/${ad._id}`, {
        // Analytics are a secondary read. A transient stats failure must not
        // look like the ad save itself failed or produce a global network toast.
        skipErrorToast: true,
      });
      return res.data;
    },
    staleTime: 60_000,
    retry: false,
  });

  const statsData = statsQuery.data;
  const stats = statsData?.performance?.allTime || { impressions: ad.impressions || 0, clicks: ad.clicks || 0, ctr: "0.00%" };

  const [adForm, setAdForm] = useState({
    status: ad.status || "draft",
    headline: displayText(ad.content?.headline, ""),
    bodyText: displayText(ad.content?.bodyText, ""),
    ctaText: displayText(ad.content?.ctaText, "Learn More"),
    linkUrl: ad.content?.linkUrl || "",
    priority: ad.priority?.toString() || "1",
    pricePaid: ad.pricePaid?.toString() || "",
    maxImpressions: ad.maxImpressions?.toString() || "",
    frequencyCap: ad.frequencyCap?.toString() || "",
    dailyClickCap: ad.dailyClickCap?.toString() || "",
    repeatCooldownMinutes: ad.repeatCooldownMinutes?.toString() || "30",
    minReelGap: ad.minReelGap?.toString() || "20",
    startDate: ad.startDate ? new Date(ad.startDate).toISOString().split("T")[0] : "",
    endDate: ad.endDate ? new Date(ad.endDate).toISOString().split("T")[0] : "",
  });

  const [imageFile, setImageFile] = useState(null);
  const [videoFile, setVideoFile] = useState(null);

  const [touched, setTouched] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});

  const AD_RULES = {
    headline: [validators.required, validators.maxLength(100)],
    linkUrl: [validators.url],
    pricePaid: [validators.number({ min: 0 })],
    maxImpressions: [validators.positiveInt],
    frequencyCap: [validators.positiveInt],
    dailyClickCap: [validators.positiveInt],
    repeatCooldownMinutes: [validators.positiveInt],
    minReelGap: [validators.positiveInt],
    priority: [validators.number({ min: 1 })],
    startDate: [validators.required, validators.date],
    endDate: [validators.endAfterStart(adForm.startDate)],
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setAdForm((prev) => ({ ...prev, [name]: value }));
    if (touched[name]) {
      const rules = AD_RULES[name];
      if (rules) {
        setFieldErrors((prev) => ({ ...prev, [name]: runValidators(value, rules, name) }));
      }
    }
  };

  const handleBlur = (e) => {
    const { name, value } = e.target;
    setTouched((prev) => ({ ...prev, [name]: true }));
    const rules = AD_RULES[name];
    if (rules) {
      setFieldErrors((prev) => ({ ...prev, [name]: runValidators(value, rules, name) }));
    }
  };

  const handleSave = async () => {
    const requiredFields = ["headline", "startDate"];
    const optionalFields = ["linkUrl", "pricePaid", "maxImpressions", "frequencyCap", "dailyClickCap", "repeatCooldownMinutes", "minReelGap", "priority", "endDate"];
    const allFields = [...requiredFields, ...optionalFields];

    let hasError = false;
    const newTouched = {};
    const newErrors = {};

    allFields.forEach((field) => {
      newTouched[field] = true;
      const result = runValidators(adForm[field] || "", AD_RULES[field] || [], field);
      newErrors[field] = result;
      if (result) hasError = true;
    });

    setTouched(newTouched);
    setFieldErrors(newErrors);

    if (hasError) {
      toast.error("Please fix errors before saving.");
      return;
    }

    if (adForm.status === "active" && otherActiveAds.length > 0) {
      const activeNames = otherActiveAds.map((candidate) => `• ${displayText(candidate.name || candidate.content?.headline, "Untitled ad")}`).join("\n");
      const confirmed = window.confirm(
        `Other ${formatLabel(ad.placement)} ads are currently active:\n\n${activeNames}\n\nActivating this ad will pause ${otherActiveAds.length === 1 ? "that ad" : "those ads"}. Continue?`
      );
      if (!confirmed) return;
    }

    try {
      setIsUploadingR2(true);
      let updatedPhotos = ad.content?.photos ? [...ad.content.photos] : [];
      let updatedVideos = ad.content?.videos ? [...ad.content.videos] : [];

      if (imageFile) {
        const photoAsset = await uploadFileDirectToR2(imageFile, "ads/banners", "image");
        if (photoAsset) {
          updatedPhotos = [photoAsset];
        }
      }

      if (videoFile) {
        const videoAsset = await uploadFileDirectToR2(videoFile, "ads/videos", "video");
        if (videoAsset) {
          updatedVideos = [videoAsset];
        }
      }

      const payload = {
        status: adForm.status,
        startDate: adForm.startDate,
        ...(adForm.endDate && { endDate: adForm.endDate }),
        priority: Number(adForm.priority) || 1,
        ...(adForm.pricePaid && { pricePaid: Number(adForm.pricePaid) }),
        ...(adForm.maxImpressions && { maxImpressions: Number(adForm.maxImpressions) }),
        ...(adForm.frequencyCap && { frequencyCap: Number(adForm.frequencyCap) }),
        dailyClickCap: adForm.dailyClickCap ? Number(adForm.dailyClickCap) : null,
        ...(ad.placement === "reel_native" && {
          repeatCooldownMinutes: Number(adForm.repeatCooldownMinutes) || 30,
          minReelGap: Number(adForm.minReelGap) || 20,
        }),
        content: {
          ...ad.content,
          headline: adForm.headline,
          ...(adForm.bodyText && { bodyText: adForm.bodyText }),
          ...(adForm.ctaText && { ctaText: adForm.ctaText }),
          ...(adForm.linkUrl && { linkUrl: adForm.linkUrl }),
          photos: updatedPhotos,
          videos: updatedVideos,
        },
      };

      updateAdMutation.mutate(
        { adId: ad._id, data: payload },
        {
          onSuccess: (result) => {
            const processing = (result?.ad?.content?.videos || []).some((video) => ["queued", "processing"].includes(video.processingStatus));
            toast.success(processing
              ? "Saved as a draft. Video processing is in progress; publish after it is ready."
              : "Ad updated successfully!");
            onBack();
          },
          onError: (err) => {
            toast.error(err?.userMessage || err?.response?.data?.message || err?.message || "Failed to update ad");
          },
        }
      );
    } catch (err) {
      toast.error(err?.userMessage || err?.response?.data?.message || err?.message || "Failed to upload ad media");
    } finally {
      setIsUploadingR2(false);
    }
  };

  const handleDelete = () => {
    if (window.confirm(`Permanently purge ad "${displayText(ad.name || ad.content?.headline, "Untitled ad")}" and all analytics?`)) {
      deleteAdMutation.mutate(ad._id, {
        onSuccess: () => {
          toast.error("Ad purged");
          onBack();
        },
      });
    }
  };

  const isVideoFormat = ["video"].includes(ad.content?.creativeFormat);

  return (
    <div className="flex flex-col h-screen bg-gray-50 font-sans">
      <div className="border-b px-8 py-3 bg-white sticky top-0 z-20">
        <div className="flex items-center justify-between">
          <button onClick={onBack} className="flex items-center text-gray-600 font-semibold hover:text-gray-900">
            <ArrowLeft size={18} className="mr-2" /> Back to Campaign
          </button>

          <div className="flex items-center gap-3">
            <button onClick={handleDelete} disabled={updateAdMutation.isPending || deleteAdMutation.isPending} className="flex items-center px-4 py-2 rounded-xl bg-red-50 text-red-600 font-bold text-xs border border-red-200 disabled:opacity-50">
              <Trash2 size={14} className="mr-1.5" /> Permanent Delete Ad
            </button>

            <button onClick={handleSave} disabled={updateAdMutation.isPending || isUploadingR2} className="flex items-center px-6 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md transition disabled:bg-purple-300">
              {updateAdMutation.isPending || isUploadingR2 ? (
                <>
                  <Loader2 size={14} className="animate-spin mr-1.5" /> Saving Changes...
                </>
              ) : (
                <>
                  <Save size={14} className="mr-1.5" /> Save Changes
                </>
              )}
            </button>
          </div>
        </div>
        <UploadProgressBar isUploading={updateAdMutation.isPending || isUploadingR2} className="mt-3" />
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 xl:p-8 space-y-8 max-w-7xl mx-auto w-full">
        {/* ANALYTICS STATS CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
          <div className="bg-white p-5 rounded-2xl border shadow-sm">
            <span className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest block">Total Impressions</span>
            <div className="text-3xl font-black text-gray-900 mt-1 flex items-center gap-2">
              <Eye size={22} className="text-purple-600" /> {stats.impressions || 0}
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border shadow-sm">
            <span className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest block">Total Clicks</span>
            <div className="text-3xl font-black text-gray-900 mt-1 flex items-center gap-2">
              <MousePointer size={22} className="text-blue-600" /> {stats.clicks || 0}
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border shadow-sm">
            <span className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest block">Click-Through Rate (CTR)</span>
            <div className="text-3xl font-black text-purple-600 mt-1">{stats.ctr || "0.00%"}</div>
          </div>
        </div>
        {statsQuery.isError && (
          <p role="status" className="-mt-5 text-xs text-gray-500">
            Live statistics are temporarily unavailable. Showing the last saved totals.
          </p>
        )}

        {/* EDIT FORM */}
        <div className="bg-white p-5 sm:p-8 rounded-2xl border shadow-sm space-y-6">
          <div className="flex justify-between items-center border-b pb-4">
            <div>
              <h1 className="text-2xl font-black text-gray-900">Edit Ad Details</h1>
              <p className="text-xs text-purple-600 font-bold uppercase mt-1">Placement: {formatLabel(ad.placement)} • Format: {formatLabel(ad.content?.creativeFormat)}</p>
            </div>
          </div>

          <RequiredNotice />

          <div className="grid min-w-0 grid-cols-1 xl:grid-cols-2 gap-6 xl:gap-8">
            {/* LEFT COLUMN: Media Preview & Upload */}
            <div className="space-y-6">
              <div className="bg-gray-100 rounded-2xl p-4 border flex flex-col items-center justify-center relative overflow-hidden min-h-[300px]">
                {/* Current Media Preview */}
                {isVideoFormat ? (
                  <div className="w-full h-full flex flex-col items-center">
                    <span className="text-xs font-bold text-gray-500 mb-2 uppercase block w-full text-left">Current Video</span>
                    {videoFile ? (
                      <p className="font-bold text-green-600">New video selected for upload.</p>
                    ) : getVideoProcessingMedia(ad.content) ? (
                      <div className="flex h-48 w-full items-center justify-center rounded-xl bg-slate-950 p-4"><VideoProcessingStatus media={getVideoProcessingMedia(ad.content)} /></div>
                    ) : getCreativeMedia(ad.content, "video") ? (
                      <AdVideoPreview media={getCreativeMedia(ad.content, "video")} className="w-full h-48 object-cover rounded-xl bg-black" />
                    ) : (
                      <div className="flex items-center justify-center h-48 bg-gray-200 w-full rounded-xl"><Video size={40} className="text-gray-400" /></div>
                    )}
                  </div>
                ) : (
                  <div className="w-full h-full flex flex-col items-center">
                    <span className="text-xs font-bold text-gray-500 mb-2 uppercase block w-full text-left">Current Image</span>
                    {imageFile ? (
                      <LocalImagePreview file={imageFile} alt="Selected ad image" fit="contain" className="h-auto max-h-[65vh] w-auto max-w-full rounded-xl" />
                    ) : getCreativeMedia(ad.content, "image") ? (
                      <AdImagePreview media={getCreativeMedia(ad.content, "image")} alt="Current ad" fit="contain" adaptive className="w-full max-h-[65vh] rounded-xl bg-gray-900" />
                    ) : (
                      <div className="flex items-center justify-center h-48 bg-gray-200 w-full rounded-xl"><ImageIcon size={40} className="text-gray-400" /></div>
                    )}
                  </div>
                )}
              </div>

              {/* Upload New Media */}
              <div>
                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">
                  Upload New {isVideoFormat ? "Video" : "Image"} (Optional)
                </label>
                <div className="flex items-center justify-center w-full">
                  <label className="flex flex-col items-center justify-center w-full h-24 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors">
                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
                      <UploadCloud size={24} className="text-gray-400 mb-2" />
                      <p className="text-xs font-bold text-gray-600">Click to upload new media</p>
                    </div>
                    <input type="file" className="hidden" 
                      accept={isVideoFormat ? "video/*" : "image/*"} 
                      onChange={(e) => {
                        const selectedFile = e.target.files?.[0];
                        e.target.value = "";
                        if (!selectedFile) return;
                        if (isVideoFormat) {
                          const validation = validateMediaType(selectedFile, "video");
                          if (validation !== true) return toast.error(validation);
                          setVideoFile(selectedFile);
                        } else {
                          const validation = validateMediaType(selectedFile, "image");
                          if (validation !== true) return toast.error(validation);
                          setImageFile(selectedFile);
                        }
                      }} 
                    />
                  </label>
                </div>
                {(imageFile || videoFile) && (
                  <button onClick={() => { setImageFile(null); setVideoFile(null); }} className="mt-2 text-xs font-bold text-red-500 flex items-center">
                    <X size={12} className="mr-1" /> Clear selected file
                  </button>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: Form Fields */}
            <div className="space-y-4">
              <FormField label="Status" required>
                <select name="status" value={adForm.status} onChange={handleChange} className="w-full p-2.5 rounded-xl text-sm capitalize font-bold">
                  {STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                </select>
              </FormField>
              {adForm.status === "active" && otherActiveAds.length > 0 && (
                <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <p className="font-bold">Other ads are currently active in this placement</p>
                  <ul className="mt-1 list-inside list-disc">{otherActiveAds.map((candidate) => <li key={candidate._id}>{displayText(candidate.name || candidate.content?.headline, "Untitled ad")}</li>)}</ul>
                  <p className="mt-1">Saving this ad as active will pause these ads. You’ll be asked to confirm before it is saved.</p>
                </div>
              )}

              <FormField label="Headline" required error={fieldErrors.headline?.error} touched={touched.headline} valid={touched.headline && !fieldErrors.headline}>
                <input name="headline" value={adForm.headline} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" placeholder="Ad Headline" />
              </FormField>

              <FormField label="Body Copy" optional>
                <textarea name="bodyText" value={adForm.bodyText} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm h-20" placeholder="Ad description text..." />
              </FormField>

              <div className="grid min-w-0 grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="CTA Text" optional>
                  <input name="ctaText" value={adForm.ctaText} onChange={handleChange} className="w-full p-2.5 rounded-xl text-sm" placeholder="e.g. Learn More" />
                </FormField>
                
                <FormField label="Target Link URL" optional error={fieldErrors.linkUrl?.error} touched={touched.linkUrl} valid={touched.linkUrl && !fieldErrors.linkUrl}>
                  <input name="linkUrl" value={adForm.linkUrl} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" placeholder="https://..." />
                </FormField>
              </div>

              <div className="grid min-w-0 grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Start Date" required error={fieldErrors.startDate?.error} touched={touched.startDate} valid={touched.startDate && !fieldErrors.startDate}>
                  <input type="date" name="startDate" value={adForm.startDate} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm font-bold" />
                </FormField>
                
                <FormField label="End Date" optional error={fieldErrors.endDate?.error} touched={touched.endDate} valid={touched.endDate && !fieldErrors.endDate}>
                  <input type="date" name="endDate" value={adForm.endDate} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm font-bold" />
                </FormField>
              </div>

              <div className="grid min-w-0 grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Priority" optional error={fieldErrors.priority?.error} touched={touched.priority}>
                  <input type="number" name="priority" value={adForm.priority} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" min="1" />
                </FormField>
                
                <FormField label="Price Paid" optional error={fieldErrors.pricePaid?.error} touched={touched.pricePaid}>
                  <input type="number" name="pricePaid" value={adForm.pricePaid} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" />
                </FormField>

                <FormField label="Max Impressions" optional error={fieldErrors.maxImpressions?.error} touched={touched.maxImpressions}>
                  <input type="number" name="maxImpressions" value={adForm.maxImpressions} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" />
                </FormField>

                <FormField label="Daily Viewer Cap" optional error={fieldErrors.frequencyCap?.error} hint="Maximum 3 impressions per viewer per day"
                  touched={touched.frequencyCap} valid={touched.frequencyCap && !fieldErrors.frequencyCap}>
                  <input type="number" name="frequencyCap" min="1" max="3" value={adForm.frequencyCap}
                    onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" />
                </FormField>
                <FormField label="Daily Click Cap" optional error={fieldErrors.dailyClickCap?.error} hint="Optional; suppresses this ad after this many viewer clicks today"
                  touched={touched.dailyClickCap} valid={touched.dailyClickCap && !fieldErrors.dailyClickCap}>
                  <input type="number" name="dailyClickCap" min="1" value={adForm.dailyClickCap}
                    onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" />
                </FormField>
                {ad.placement === "reel_native" && (
                  <>
                    <FormField label="Same-Ad Cooldown (minutes)" optional error={fieldErrors.repeatCooldownMinutes?.error} touched={touched.repeatCooldownMinutes}>
                      <input type="number" name="repeatCooldownMinutes" min="1" value={adForm.repeatCooldownMinutes} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" />
                    </FormField>
                    <FormField label="Minimum Reel Gap" optional error={fieldErrors.minReelGap?.error} touched={touched.minReelGap}>
                      <input type="number" name="minReelGap" min="1" value={adForm.minReelGap} onChange={handleChange} onBlur={handleBlur} className="w-full p-2.5 rounded-xl text-sm" />
                    </FormField>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdDetails;
