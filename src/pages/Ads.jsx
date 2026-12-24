import React, { useRef, useState } from "react";
import { Megaphone, Plus, X, UploadCloud, Film, ArrowLeft, Folder, Loader2 } from "lucide-react";
import { useAdsQuery, useCampaignsQuery } from "../queries/adsQueries.js";
import { useCreateAdMutation, useCreateCampaignMutation } from "../mutations/adsMutation.js";
import toast from "react-hot-toast";
import AdDetails from "./AdDetails.jsx";
import { RequiredNotice } from "../components/RequiredTag.jsx";
import FormField from "../components/FormField.jsx";
import { validators, runValidators, validateMediaType } from "../utils/validators.js";
import UploadProgressBar from "../components/UploadProgressBar.jsx";
import { uploadFileDirectToR2 } from "../utils/r2DirectUpload.js";
import { AdImagePreview, AdVideoPreview, LocalImagePreview, VideoProcessingStatus, displayText, firstMedia, formatLabel, getMediaUrl } from "../components/AdMediaPreview.jsx";

const PLACEMENTS = [
  "feed_native",
  "reel_native",
  "top_banner",
  "bottom_banner",
  "interstitial",
  "app_open",
  "search_result",
  "explore_grid",
  "notification_inbox",
  "profile_spotlight",
];
const VIDEO_UNAVAILABLE_PLACEMENTS = new Set(["top_banner", "bottom_banner"]);
const CREATE_AD_DEFAULTS = {
  placement: "feed_native",
  creativeFormat: "image_single",
  headline: "",
  bodyText: "",
  ctaText: "Learn More",
  linkUrl: "",
  priority: "1",
  pricePaid: "",
  maxImpressions: "",
  frequencyCap: "",
  dailyClickCap: "",
  repeatCooldownMinutes: "30",
  minReelGap: "20",
  startDate: "",
  endDate: "",
};

const getRequiredAdFields = (placement, creativeFormat) => {
  const required = new Set();
  if (["video", "text_only"].includes(creativeFormat) || placement === "notification_inbox") required.add("headline");
  if (["text_only"].includes(creativeFormat) || placement === "notification_inbox") required.add("bodyText");
  if (["image_single", "image_carousel", "text_only"].includes(creativeFormat) && !["app_open", "notification_inbox"].includes(placement)) required.add("linkUrl");
  if (["interstitial", "profile_spotlight"].includes(placement)) required.add("ctaText");
  if (placement === "interstitial") required.add("linkUrl");
  return required;
};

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

const Ads = () => {
  const [activeCampaign, setActiveCampaign] = useState(null);
  const adsQuery = useAdsQuery({ enabled: Boolean(activeCampaign) });
  const campaignsQuery = useCampaignsQuery();
  const { data: adsData, isLoading: isLoadingAds } = adsQuery;
  const { data: campaignsData, isLoading: isLoadingCampaigns } = campaignsQuery;
  
  const createAdMutation = useCreateAdMutation();
  const createCampaignMutation = useCreateCampaignMutation();

  const [selectedAd, setSelectedAd] = useState(null);

  const [showCampaignModal, setShowCampaignModal] = useState(false);
  const [showAdModal, setShowAdModal] = useState(false);
  const [isUploadingR2, setIsUploadingR2] = useState(false);
  const uploadControllerRef = useRef(null);

  // --- Campaign Form State ---
  const [campaignForm, setCampaignForm] = useState({
    name: "",
    advertiserName: "",
    notes: "",
  });
  const [campaignTouched, setCampaignTouched] = useState({});
  const [campaignFieldErrors, setCampaignFieldErrors] = useState({});

  const CAMPAIGN_RULES = {
    name: [validators.required, validators.minLength(3)],
    advertiserName: [validators.required, validators.minLength(2)],
  };

  const handleCampaignChange = (e) => {
    const { name, value } = e.target;
    setCampaignForm((prev) => ({ ...prev, [name]: value }));
    if (campaignTouched[name]) {
      const result = runValidators(value, CAMPAIGN_RULES[name] || [], name);
      setCampaignFieldErrors((prev) => ({ ...prev, [name]: result }));
    }
  };

  const handleCampaignBlur = (e) => {
    const { name, value } = e.target;
    setCampaignTouched((prev) => ({ ...prev, [name]: true }));
    const result = runValidators(value, CAMPAIGN_RULES[name] || [], name);
    setCampaignFieldErrors((prev) => ({ ...prev, [name]: result }));
  };

  const handleCampaignSubmit = () => {
    const requiredFields = ["name", "advertiserName"];
    const newTouched = {};
    const newErrors = {};
    let hasError = false;

    requiredFields.forEach((field) => {
      newTouched[field] = true;
      const result = runValidators(campaignForm[field] || "", CAMPAIGN_RULES[field] || [], field);
      newErrors[field] = result;
      if (result) hasError = true;
    });

    setCampaignTouched(newTouched);
    setCampaignFieldErrors(newErrors);

    if (hasError) {
      toast.error("Please fix errors before submitting.");
      return;
    }

    createCampaignMutation.mutate(campaignForm, {
      onSuccess: () => {
        toast.success("Campaign created!");
        setShowCampaignModal(false);
        setCampaignForm({ name: "", advertiserName: "", notes: "" });
        setCampaignTouched({});
        setCampaignFieldErrors({});
      },
        onError: (err) => toast.error(err?.userMessage || err?.response?.data?.message || "Failed to create campaign"),
    });
  };

  // --- Ad Form State ---
  const [adForm, setAdForm] = useState(CREATE_AD_DEFAULTS);

  const [imageFiles, setImageFiles] = useState([]);
  const [videoFile, setVideoFile] = useState(null);

  const AD_RULES = {
    headline:       [],
    linkUrl:        [validators.httpUrl],
    pricePaid:      [validators.number({ min: 0 })],
    maxImpressions: [validators.positiveInt],
    frequencyCap: [validators.positiveInt],
    dailyClickCap: [validators.positiveInt],
    repeatCooldownMinutes: [validators.positiveInt],
    minReelGap: [validators.positiveInt],
    priority:       [validators.number({ min: 1 })],
    startDate:      [validators.date],
    endDate:        [validators.endAfterStart(adForm.startDate)],
  };

  const [adTouched, setAdTouched] = useState({});
  const [adFieldErrors, setAdFieldErrors] = useState({});
  const requiredAdFields = getRequiredAdFields(adForm.placement, adForm.creativeFormat);

  const resetAdDraft = () => {
    setAdForm(CREATE_AD_DEFAULTS);
    setImageFiles([]);
    setVideoFile(null);
    setAdTouched({});
    setAdFieldErrors({});
  };

  const openAdModal = () => {
    resetAdDraft();
    setShowAdModal(true);
  };

  const closeAdModal = () => {
    if (createAdMutation.isPending) return;
    uploadControllerRef.current?.abort();
    uploadControllerRef.current = null;
    setIsUploadingR2(false);
    setShowAdModal(false);
    resetAdDraft();
  };

  const handleImageFilesChange = (event) => {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = "";
    if (!selectedFiles.length) return;
    const invalidFile = selectedFiles.map((file) => ({ file, result: validateMediaType(file, "image") })).find(({ result }) => result !== true);
    if (invalidFile) {
      toast.error(invalidFile.result);
      return;
    }
    if (adForm.creativeFormat === "image_carousel") {
      if (imageFiles.length + selectedFiles.length > 10) {
        toast.error("A carousel can contain at most 10 images.");
        return;
      }
      setImageFiles((current) => [...current, ...selectedFiles]);
    } else {
      if (selectedFiles.length > 1) toast("Single-image ads use one image. The first selected file was kept.");
      setImageFiles(selectedFiles.slice(0, 1));
    }
    setAdFieldErrors((errors) => ({ ...errors, media: undefined }));
  };

  const handleVideoFileChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const result = validateMediaType(file, "video");
    if (result !== true) {
      toast.error(result);
      return;
    }
    setVideoFile(file);
    setAdFieldErrors((errors) => ({ ...errors, media: undefined }));
  };

  const handleAdChange = (e) => {
    const { name, value } = e.target;
    if (name === "placement" && VIDEO_UNAVAILABLE_PLACEMENTS.has(value) && adForm.creativeFormat === "video") {
      setAdForm((prev) => ({ ...prev, placement: value, creativeFormat: "image_single" }));
      setVideoFile(null);
      setAdFieldErrors((errors) => ({ ...errors, media: undefined }));
      toast("Banner placements support image or text creatives, not video.");
    } else {
      setAdForm((prev) => ({ ...prev, [name]: value }));
      if (name === "creativeFormat") {
        if (value === "video" || value === "text_only") setImageFiles([]);
        else if (value === "image_single" && imageFiles.length > 1) setImageFiles((files) => files.slice(0, 1));
        if (value !== "video") setVideoFile(null);
        setAdFieldErrors((errors) => ({ ...errors, media: undefined }));
      }
    }
    if (adTouched[name]) {
      const rules = [...(requiredAdFields.has(name) ? [validators.required] : []), ...(AD_RULES[name] || [])];
      setAdFieldErrors((prev) => ({ ...prev, [name]: runValidators(value, rules, name) }));
    }
  };

  const handleAdBlur = (e) => {
    const { name, value } = e.target;
    setAdTouched((prev) => ({ ...prev, [name]: true }));
    const rules = [...(requiredAdFields.has(name) ? [validators.required] : []), ...(AD_RULES[name] || [])];
    setAdFieldErrors((prev) => ({ ...prev, [name]: runValidators(value, rules, name) }));
  };

  const handleAdSubmit = async () => {
    const allFields = ["headline", "bodyText", "ctaText", "linkUrl", "startDate", "endDate", "priority", "pricePaid", "maxImpressions"];
    const requiredFields = new Set(["startDate", ...requiredAdFields]);

    const newTouched = {};
    const newErrors = {};
    let hasError = false;

    allFields.forEach((field) => {
      newTouched[field] = true;
      const rules = [...(requiredFields.has(field) ? [validators.required] : []), ...(AD_RULES[field] || [])];
      const result = runValidators(adForm[field] || "", rules, field);
      newErrors[field] = result;
      if (result) hasError = true;
    });

    if (adForm.creativeFormat === "image_single" && imageFiles.length !== 1) {
      newErrors.media = { error: "Choose exactly one image for a single-image ad." };
      hasError = true;
    } else if (adForm.creativeFormat === "image_carousel" && (imageFiles.length < 2 || imageFiles.length > 10)) {
      newErrors.media = { error: "Choose between 2 and 10 images for a carousel ad." };
      hasError = true;
    } else if (adForm.creativeFormat === "video" && !videoFile) {
      newErrors.media = { error: "Choose one video for this ad." };
      hasError = true;
    }

    setAdTouched(newTouched);
    setAdFieldErrors(newErrors);

    if (hasError) {
      toast.error("Please fix errors before submitting.");
      return;
    }

    try {
      const uploadController = new AbortController();
      uploadControllerRef.current = uploadController;
      setIsUploadingR2(true);
      let uploadedPhotos = [];
      let uploadedVideos = [];

      if (["image_single", "image_carousel"].includes(adForm.creativeFormat)) {
        uploadedPhotos = (await Promise.all(imageFiles.map((file) => uploadFileDirectToR2(file, "ads/banners", "image", { signal: uploadController.signal }))))
          .filter(Boolean);
      }

      if (videoFile) {
        const videoAsset = await uploadFileDirectToR2(videoFile, "ads/videos", "video", { signal: uploadController.signal });
        if (videoAsset) uploadedVideos.push(videoAsset);
      }

      if (uploadController.signal.aborted) return;

      const payload = {
        campaignId: activeCampaign._id,
        placement: adForm.placement,
        status: "active",
        startDate: adForm.startDate,
        ...(adForm.endDate && { endDate: adForm.endDate }),
        ...(adForm.priority && { priority: Number(adForm.priority) }),
        ...(adForm.pricePaid && { pricePaid: Number(adForm.pricePaid) }),
        ...(adForm.maxImpressions && { maxImpressions: Number(adForm.maxImpressions) }),
        ...(adForm.frequencyCap && { frequencyCap: Number(adForm.frequencyCap) }),
        ...(adForm.dailyClickCap && { dailyClickCap: Number(adForm.dailyClickCap) }),
        ...(adForm.placement === "reel_native" && {
          repeatCooldownMinutes: Number(adForm.repeatCooldownMinutes) || 30,
          minReelGap: Number(adForm.minReelGap) || 20,
        }),
        content: {
          creativeFormat: adForm.creativeFormat,
          headline: adForm.headline,
          ...(adForm.bodyText && { bodyText: adForm.bodyText }),
          ...(adForm.ctaText && { ctaText: adForm.ctaText }),
          ...(adForm.linkUrl && { linkUrl: adForm.linkUrl }),
          photos: uploadedPhotos,
          videos: uploadedVideos,
        },
      };

      createAdMutation.mutate(payload, {
        onSuccess: (result) => {
          const processing = (result?.ad?.content?.videos || []).some((video) => ["queued", "processing"].includes(video.processingStatus));
          toast.success(processing
            ? "Ad saved as a draft. Video is processing; publish it from the folder when it is ready."
            : "Ad Placement created!");
          setShowAdModal(false);
          setImageFiles([]);
          setVideoFile(null);
          setAdTouched({});
          setAdFieldErrors({});
          setAdForm(CREATE_AD_DEFAULTS);
        },
        onError: (err) => toast.error(err?.userMessage || err?.response?.data?.message || err?.message || "Failed to create ad placement"),
      });
    } catch (err) {
      if (err?.code !== "ERR_CANCELED" && err?.name !== "CanceledError") {
        toast.error(err?.userMessage || err?.response?.data?.message || err?.message || "Failed to upload ad media");
      }
    } finally {
      uploadControllerRef.current = null;
      setIsUploadingR2(false);
    }
  };

  const campaigns = campaignsData?.campaigns || [];
  const allAds = adsData?.ads || [];
  
  // Filter ads for the active campaign
  const campaignAds = activeCampaign
    ? allAds.filter((ad) => String(ad.campaign?._id || ad.campaignId || ad.campaign || "") === String(activeCampaign._id))
    : [];

  if (!campaignsData && isLoadingCampaigns) {
    return (
      <div className="min-h-screen bg-gray-50 p-6">
        <div className="mx-auto max-w-7xl space-y-5 animate-pulse">
          <div className="h-9 w-56 rounded-lg bg-gray-200" />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="overflow-hidden rounded-2xl border bg-white">
                <div className="h-40 bg-gray-200" />
                <div className="space-y-3 p-4"><div className="h-4 w-2/3 rounded bg-gray-200" /><div className="h-3 w-1/2 rounded bg-gray-100" /></div>
              </div>
            ))}
          </div>
          <p className="text-center text-sm font-semibold text-gray-500">Loading campaigns…</p>
        </div>
      </div>
    );
  }
  const queryFailures = [
    campaignsQuery.isError && !campaignsData && `Campaigns request: ${campaignsQuery.error?.userMessage || campaignsQuery.error?.response?.data?.message || campaignsQuery.error?.message || "request failed"}`,
    activeCampaign && adsQuery.isError && !adsData && `Ads request: ${adsQuery.error?.userMessage || adsQuery.error?.response?.data?.message || adsQuery.error?.message || "request failed"}`,
  ].filter(Boolean);
  if (selectedAd) {
    const refreshedAd = allAds.find((ad) => ad._id === selectedAd._id) || selectedAd;
    return <AdDetails ad={refreshedAd} allAds={allAds} onBack={() => setSelectedAd(null)} />;
  }

  return (
    <div className="min-h-screen bg-gray-50 py-6 px-3 sm:px-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">

        {queryFailures.length > 0 && (
          <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between" role="status">
            <div>
              <p className="font-bold">Some Ads data did not load. You can keep using the data that is available.</p>
              <ul className="mt-1 text-xs">{queryFailures.map((failure) => <li key={failure}>{failure}</li>)}</ul>
            </div>
            <button type="button" onClick={() => { if (!campaignsData) campaignsQuery.refetch(); if (!adsData) adsQuery.refetch(); }} className="shrink-0 rounded-lg bg-amber-800 px-3 py-2 text-xs font-bold text-white">Retry failed request</button>
          </div>
        )}
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 bg-white p-4 sm:p-5 rounded-2xl border shadow-sm">
          <div className="flex items-center gap-3">
            {activeCampaign && (
              <button onClick={() => setActiveCampaign(null)} className="p-2 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors">
                <ArrowLeft size={20} className="text-gray-600" />
              </button>
            )}
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-gray-900">
                {activeCampaign ? displayText(activeCampaign.name, "Untitled Campaign") : "Ad Campaigns"}
              </h1>
              <p className="text-xs text-gray-500">
                {activeCampaign ? `Advertiser: ${displayText(activeCampaign.advertiser?.advertiserName, "Unknown")}` : "Manage digital promotions and advertiser folders"}
              </p>
            </div>
          </div>

          <button
            onClick={() => activeCampaign ? openAdModal() : setShowCampaignModal(true)}
            className="bg-purple-600 text-white px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 hover:bg-purple-700 shadow-md w-full sm:w-auto justify-center transition-colors"
          >
            <Plus size={16} /> {activeCampaign ? "Create Ad Placement" : "Create Campaign"}
          </button>
        </div>

        {/* Master View: List of Campaigns */}
        {!activeCampaign && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
            {campaigns.length === 0 && <div className="col-span-full text-center text-gray-500 font-bold py-10">No campaigns found. Create one!</div>}
            {campaigns.map((camp) => (
              <div
                key={camp._id}
                onClick={() => setActiveCampaign(camp)}
                className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 cursor-pointer hover:shadow-lg transition-all hover:-translate-y-1 group"
              >
                <div className="w-12 h-12 bg-purple-100 text-purple-600 rounded-xl flex items-center justify-center mb-4 group-hover:bg-purple-600 group-hover:text-white transition-colors">
                  <Folder size={24} fill="currentColor" />
                </div>
                <h3 className="font-extrabold text-lg text-gray-900 line-clamp-1">{displayText(camp.name, "Untitled Campaign")}</h3>
                <p className="font-bold text-xs text-gray-500 mt-1">Advertiser: {displayText(camp.advertiser?.advertiserName, "Unknown")}</p>
                
                <div className="mt-4 pt-4 border-t flex justify-between items-center text-xs font-bold">
                  <span className={`px-2 py-1 rounded-md ${camp.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>
                    {camp.status}
                  </span>
                  <span className="text-purple-600">Open Folder →</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* These placements represent one app-wide slot. Activating another pauses the current ad. */}
        {activeCampaign && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
            <p className="font-bold">Single active ad per placement</p>
            <p className="mt-1 text-xs">App open, top banner, bottom banner, and notification inbox each allow one active ad across all campaigns. Activating another ad in the same placement automatically pauses the current one. Feed native, reel native, and explore grid can have multiple active ads.</p>
          </div>
        )}

        {/* Detail View: Ads inside Active Campaign */}
        {activeCampaign && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5 sm:gap-6">
            {isLoadingAds && !adsData ? (
              <div className="col-span-full rounded-xl border bg-white p-8 text-center text-sm font-semibold text-gray-500">Loading this campaign’s ads…</div>
            ) : campaignAds.length === 0 ? (
              <div className="col-span-full text-center text-gray-500 font-bold py-10">No ads in this campaign yet. Create one!</div>
            ) : null}
            {campaignAds.map((ad) => (
              <div
                key={ad._id}
                onClick={() => setSelectedAd(ad)}
                className="bg-white rounded-2xl shadow-lg overflow-hidden border border-gray-100 transition-all duration-300 hover:shadow-2xl flex flex-col h-full cursor-pointer group"
              >
                <div className="relative min-h-48 max-h-[26rem] bg-gray-900 flex items-center justify-center overflow-hidden">
                  {ad.content?.creativeFormat === "text_only" ? (
                    <div className="w-full h-full bg-gradient-to-br from-indigo-100 to-purple-200 flex flex-col items-center justify-center p-6 text-center">
                      <Megaphone size={32} className="text-indigo-400 mb-2 opacity-50" />
                      <p className="text-indigo-900 font-black text-sm italic line-clamp-2">"{displayText(ad.content?.headline, "Untitled ad")}"</p>
                    </div>
                  ) : getVideoProcessingMedia(ad.content) ? (
                    <div className="flex h-full w-full items-center justify-center bg-slate-950 p-4">
                      <div className="w-full space-y-3 text-center text-white"><Film className="mx-auto text-amber-400" size={34} /><VideoProcessingStatus media={getVideoProcessingMedia(ad.content)} /></div>
                    </div>
                  ) : getCreativeMedia(ad.content, "video") && (
                    String(ad.content?.creativeFormat || "").toLowerCase().includes("video") ||
                    !getCreativeMedia(ad.content, "image")
                  ) ? (
                    <AdVideoPreview media={getCreativeMedia(ad.content, "video")} controls={false} autoPlay loop muted className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                  ) : getCreativeMedia(ad.content, "image") ? (
                    <AdImagePreview media={getCreativeMedia(ad.content, "image")} alt="Ad creative" fit="contain" adaptive className="w-full max-h-[26rem] group-hover:scale-[1.01] transition-transform" />
                  ) : (
                    <div className="w-full h-full bg-gray-800 flex items-center justify-center">
                      <Megaphone size={40} className="text-purple-400 opacity-50" />
                    </div>
                  )}

                  <div className="absolute top-3 left-3 bg-purple-600 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-md uppercase tracking-wider shadow">
                    {formatLabel(ad.placement)}
                  </div>
                  
                  <div className="absolute top-3 right-3 bg-blue-600/90 backdrop-blur-sm text-white text-[10px] font-extrabold px-2.5 py-1 rounded-md uppercase tracking-wider shadow">
                    {formatLabel(ad.content?.creativeFormat)}
                  </div>

                  <div className="absolute bottom-3 right-3 bg-black/70 backdrop-blur-md text-white text-xs px-2.5 py-1 rounded-lg font-bold capitalize">
                    {formatLabel(ad.status)}
                  </div>
                </div>

                <div className="p-4 flex flex-col flex-grow space-y-1">
                  <p className="font-extrabold text-sm text-gray-900 line-clamp-1">{displayText(ad.content?.headline, "Untitled ad")}</p>
                  <p className="text-gray-500 text-xs line-clamp-2 leading-relaxed flex-grow">{displayText(ad.content?.bodyText, "No copy provided.")}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Campaign Modal */}
      {showCampaignModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h2 className="text-xl font-bold">New Campaign Folder</h2>
              <button onClick={() => setShowCampaignModal(false)}><X size={20} /></button>
            </div>
            <RequiredNotice />
            
            <FormField label="Campaign Name" required
              error={campaignFieldErrors.name?.error} hint={campaignFieldErrors.name?.hint || "e.g. Summer Heritage 2026"}
              touched={campaignTouched.name} valid={campaignTouched.name && !campaignFieldErrors.name}>
              <input name="name" placeholder="e.g. Summer Heritage 2026"
                value={campaignForm.name} onChange={handleCampaignChange} onBlur={handleCampaignBlur}
                className="w-full p-2.5 rounded-xl text-sm" />
            </FormField>
            
            <FormField label="Advertiser Name" required
              error={campaignFieldErrors.advertiserName?.error} hint={campaignFieldErrors.advertiserName?.hint || "e.g. Jhansi Tourism Board"}
              touched={campaignTouched.advertiserName} valid={campaignTouched.advertiserName && !campaignFieldErrors.advertiserName}>
              <input name="advertiserName" placeholder="e.g. Jhansi Tourism Board"
                value={campaignForm.advertiserName} onChange={handleCampaignChange} onBlur={handleCampaignBlur}
                className="w-full p-2.5 rounded-xl text-sm" />
            </FormField>

            <button onClick={handleCampaignSubmit} disabled={createCampaignMutation.isPending} className="w-full bg-purple-600 text-white py-3 rounded-xl font-bold shadow-md mt-4">
              {createCampaignMutation.isPending ? "Creating..." : "Create Campaign"}
            </button>
          </div>
        </div>
      )}

      {/* Ad Modal */}
      {showAdModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl p-6 sm:p-8 max-h-[92vh] overflow-y-auto space-y-5">
            <div className="flex justify-between items-center border-b pb-3">
              <h2 className="text-xl font-bold">New Ad Placement</h2>
              <button type="button" onClick={closeAdModal} disabled={createAdMutation.isPending} aria-label={isUploadingR2 ? "Cancel upload and discard ad draft" : "Close and discard ad draft"} title={createAdMutation.isPending ? "Ad is being saved" : isUploadingR2 ? "Cancel upload and discard draft" : "Close and discard draft"} className="rounded-lg p-1 text-gray-500 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40"><X size={20} /></button>
            </div>

            <RequiredNotice />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Placement Slot" required hint="Where this ad appears in the app">
                <select name="placement" value={adForm.placement} onChange={handleAdChange}
                  className="w-full p-2.5 rounded-xl text-sm bg-white font-bold">
                  {PLACEMENTS.map((p) => <option key={p} value={p}>{formatLabel(p)}</option>)}
                </select>
              </FormField>
              <FormField label="Creative Format" required hint="Type of media this ad uses">
                <select name="creativeFormat" value={adForm.creativeFormat} onChange={handleAdChange}
                  className="w-full p-2.5 rounded-xl text-sm bg-white font-bold">
                  <option value="image_single">Single Image</option>
                  {!VIDEO_UNAVAILABLE_PLACEMENTS.has(adForm.placement) && <option value="video">Video</option>}
                  <option value="image_carousel">Carousel</option>
                  <option value="text_only">Text Only</option>
                </select>
              </FormField>
            </div>

            <FormField label="Headline" required={requiredAdFields.has("headline")} optional={!requiredAdFields.has("headline")}
              error={adFieldErrors.headline?.error} hint={adFieldErrors.headline?.hint || "Main message shown to the user"}
              touched={adTouched.headline} valid={adTouched.headline && !adFieldErrors.headline}>
              <input name="headline" placeholder="e.g. Discover the Heart of Jhansi"
                value={adForm.headline} onChange={handleAdChange} onBlur={handleAdBlur}
                className="w-full p-2.5 rounded-xl text-sm font-bold" />
            </FormField>

            <FormField label="Body Text" required={requiredAdFields.has("bodyText")} optional={!requiredAdFields.has("bodyText")} hint="Supporting copy shown below the headline">
              <textarea name="bodyText" placeholder="Ad copy describing your promotion..."
                value={adForm.bodyText} onChange={handleAdChange} rows={2}
                className="w-full p-2.5 rounded-xl text-sm resize-none" />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="CTA Button Label" required={requiredAdFields.has("ctaText")} optional={!requiredAdFields.has("ctaText")} hint="e.g. Learn More, Book Now, Shop">
                <input name="ctaText" placeholder="Learn More" value={adForm.ctaText}
                  onChange={handleAdChange} className="w-full p-2.5 rounded-xl text-sm" />
              </FormField>
              <FormField label="Target URL" required={requiredAdFields.has("linkUrl")} optional={!requiredAdFields.has("linkUrl")}
                error={adFieldErrors.linkUrl?.error} hint={adFieldErrors.linkUrl?.hint || "e.g. https://your-destination.com"}
                touched={adTouched.linkUrl} valid={adTouched.linkUrl && !adFieldErrors.linkUrl}>
                <input name="linkUrl" placeholder="https://your-destination.com"
                  value={adForm.linkUrl} onChange={handleAdChange} onBlur={handleAdBlur}
                  className="w-full p-2.5 rounded-xl text-sm text-blue-600" />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t pt-4 mt-2">
              <FormField label="Start Date" required
                error={adFieldErrors.startDate?.error} hint="Campaign goes live on this date"
                touched={adTouched.startDate} valid={adTouched.startDate && !adFieldErrors.startDate}>
                <input type="date" name="startDate" value={adForm.startDate}
                  onChange={handleAdChange} onBlur={handleAdBlur}
                  className="w-full p-2.5 rounded-xl text-sm" />
              </FormField>
              <FormField label="End Date" optional
                error={adFieldErrors.endDate?.error} hint={adFieldErrors.endDate?.hint || "Must be >= Start Date. Leave blank for unlimited run"}
                touched={adTouched.endDate} valid={adTouched.endDate && !adFieldErrors.endDate}>
                <input type="date" name="endDate" value={adForm.endDate}
                  onChange={handleAdChange} onBlur={handleAdBlur}
                  className="w-full p-2.5 rounded-xl text-sm" />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <FormField label="Priority Weight" optional
                error={adFieldErrors.priority?.error} hint="Higher number = more often shown"
                touched={adTouched.priority} valid={adTouched.priority && !adFieldErrors.priority}>
                <input type="number" name="priority" placeholder="1" value={adForm.priority}
                  onChange={handleAdChange} onBlur={handleAdBlur}
                  className="w-full p-2.5 rounded-xl text-sm font-mono" />
              </FormField>
              <FormField label="Price Paid (₹)" optional
                error={adFieldErrors.pricePaid?.error} hint="e.g. 5000"
                touched={adTouched.pricePaid} valid={adTouched.pricePaid && !adFieldErrors.pricePaid}>
                <input type="number" name="pricePaid" placeholder="e.g. 5000" value={adForm.pricePaid}
                  onChange={handleAdChange} onBlur={handleAdBlur}
                  className="w-full p-2.5 rounded-xl text-sm font-mono" />
              </FormField>
              <FormField label="Max Impressions" optional
                error={adFieldErrors.maxImpressions?.error} hint="e.g. 10000 total views"
                touched={adTouched.maxImpressions} valid={adTouched.maxImpressions && !adFieldErrors.maxImpressions}>
                <input type="number" name="maxImpressions" placeholder="e.g. 10000" value={adForm.maxImpressions}
                  onChange={handleAdChange} onBlur={handleAdBlur}
                  className="w-full p-2.5 rounded-xl text-sm font-mono" />
              </FormField>
              <FormField label="Daily Viewer Cap" optional error={adFieldErrors.frequencyCap?.error} hint="Maximum impressions per viewer per day; backend default is 3"
                touched={adTouched.frequencyCap} valid={adTouched.frequencyCap && !adFieldErrors.frequencyCap}>
                <input type="number" name="frequencyCap" min="1" max="3" value={adForm.frequencyCap}
                  onChange={handleAdChange} onBlur={handleAdBlur}
                  className="w-full p-2.5 rounded-xl text-sm font-mono" />
              </FormField>
              <FormField label="Daily Click Cap" optional error={adFieldErrors.dailyClickCap?.error} hint="Optional; suppresses this ad after this many viewer clicks today"
                touched={adTouched.dailyClickCap} valid={adTouched.dailyClickCap && !adFieldErrors.dailyClickCap}>
                <input type="number" name="dailyClickCap" min="1" value={adForm.dailyClickCap}
                  onChange={handleAdChange} onBlur={handleAdBlur}
                  className="w-full p-2.5 rounded-xl text-sm font-mono" />
              </FormField>
              {adForm.placement === "reel_native" && (
                <>
                  <FormField label="Same-Ad Cooldown (minutes)" optional error={adFieldErrors.repeatCooldownMinutes?.error} hint="Default: 30 minutes per viewer"
                    touched={adTouched.repeatCooldownMinutes} valid={adTouched.repeatCooldownMinutes && !adFieldErrors.repeatCooldownMinutes}>
                    <input type="number" name="repeatCooldownMinutes" min="1" value={adForm.repeatCooldownMinutes}
                      onChange={handleAdChange} onBlur={handleAdBlur}
                      className="w-full p-2.5 rounded-xl text-sm font-mono" />
                  </FormField>
                  <FormField label="Minimum Reel Gap" optional error={adFieldErrors.minReelGap?.error} hint="Default: 20 organic reels returned between impressions"
                    touched={adTouched.minReelGap} valid={adTouched.minReelGap && !adFieldErrors.minReelGap}>
                    <input type="number" name="minReelGap" min="1" value={adForm.minReelGap}
                      onChange={handleAdChange} onBlur={handleAdBlur}
                      className="w-full p-2.5 rounded-xl text-sm font-mono" />
                  </FormField>
                </>
              )}
            </div>

            {["image_single", "image_carousel"].includes(adForm.creativeFormat) && (
              <div className="space-y-3 rounded-xl border border-dashed bg-gray-50 p-4">
                <input
                  type="file"
                  accept="image/*"
                  multiple={adForm.creativeFormat === "image_carousel"}
                  id="adImageFile"
                  onChange={handleImageFilesChange}
                  className="hidden"
                />
                <label htmlFor="adImageFile" className="flex cursor-pointer items-center justify-center gap-2 text-xs font-bold text-purple-700">
                  <UploadCloud size={18} />
                  {adForm.creativeFormat === "image_carousel"
                    ? (imageFiles.length ? "Add carousel images" : "Choose 2–10 carousel images")
                    : (imageFiles.length ? "Replace image" : "Choose one image")}
                </label>
                {imageFiles.length > 0 && (
                  <ul className="space-y-2">
                    {imageFiles.map((file, index) => (
                      <li key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-xs text-gray-700">
                        <div className="flex min-w-0 items-center gap-3">
                          <LocalImagePreview file={file} alt={file.name} className="h-14 w-14 shrink-0 rounded-lg" />
                          <span className="truncate">{file.name}</span>
                        </div>
                        <button type="button" aria-label={`Remove ${file.name}`} onClick={() => { setImageFiles((files) => files.filter((_, fileIndex) => fileIndex !== index)); setAdFieldErrors((errors) => ({ ...errors, media: undefined })); }} className="shrink-0 rounded-md p-1 text-gray-500 hover:bg-red-50 hover:text-red-700">
                          <X size={15} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {adForm.creativeFormat === "video" && (
              <div className="border border-dashed p-4 rounded-xl text-center bg-purple-50">
                <input type="file" accept="video/*" id="adVideoFile" onChange={handleVideoFileChange} className="hidden" />
                <label htmlFor="adVideoFile" className="cursor-pointer text-xs font-bold text-purple-600 flex items-center justify-center gap-2">
                  <Film size={18} /> {videoFile ? "Replace video" : "Choose one video"}
                </label>
                {videoFile && (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-xs text-gray-700">
                    <span className="truncate">{videoFile.name}</span>
                    <button type="button" aria-label={`Remove ${videoFile.name}`} onClick={() => { setVideoFile(null); setAdFieldErrors((errors) => ({ ...errors, media: undefined })); }} className="shrink-0 rounded-md p-1 text-gray-500 hover:bg-red-50 hover:text-red-700"><X size={15} /></button>
                  </div>
                )}
              </div>
            )}

            {adFieldErrors.media?.error && <p role="alert" className="text-xs font-semibold text-red-600">{adFieldErrors.media.error}</p>}

            {(createAdMutation.isPending || isUploadingR2) && (
              <UploadProgressBar isUploading={true} />
            )}

            <button
              onClick={handleAdSubmit}
              disabled={createAdMutation.isPending || isUploadingR2}
              className="w-full bg-purple-600 hover:bg-purple-700 active:scale-98 text-white py-3 rounded-xl font-bold shadow-md transition disabled:bg-purple-300 flex items-center justify-center gap-2 cursor-pointer"
            >
              {createAdMutation.isPending || isUploadingR2 ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Uploading Ad Assets...</span>
                </>
              ) : (
                <span>{adForm.creativeFormat === "video" ? "Save Draft & Queue Video" : "Create Ad Placement"}</span>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Ads;
