import axios from "axios";
import axiosClient, { notifyUploadProgress } from "../api/axiosClient.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const emitUploadProgress = (options, event) => {
  try {
    options?.onProgress?.(event);
  } catch (error) {
    console.error("Upload progress callback failed:", error);
  }
  if (!options?.suppressGlobalProgress) notifyUploadProgress(event);
};

const retryBackendRequest = async (request, onRetry, maxAttempts = 4) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      const status = error.response?.status;
      const isCancelled = error.code === "ERR_CANCELED" || error.name === "CanceledError";
      const canRetry = !isCancelled && (!status || status >= 500);
      if (!canRetry || attempt >= maxAttempts - 1) throw error;
      onRetry?.(attempt + 1, error);
      await sleep(Math.min(1000 * (2 ** attempt), 8000));
    }
  }
};

/**
 * Upload a single file directly to Cloudflare R2 using a short-lived presigned PUT URL.
 * Bypasses the backend server completely (0 bytes through Node/Workers).
 *
 * @param {File} file - Browser File object
 * @param {string} category - e.g. "testimonials", "places", "services/hotels", "emergency", "events/surprise"
 * @param {"image" | "video"} [mediaType="image"]
 * @returns {Promise<Object>} Verified R2 asset descriptor { url, public_id, storageProvider: "r2", key, mediaType }
 */
const uploadFileDirectToR2Internal = async (file, category, mediaType = "image", options = {}) => {
  if (!file) return null;
  const { signal } = options;
  const reportProgress = (event) => emitUploadProgress(options, event);
  reportProgress({ active: true, phase: "preparing", percent: 0, loaded: 0, total: file.size, fileName: file.name, status: `Preparing ${file.name}...` });

  // 1. Request short-lived presigned URL from backend
  let presignRes;
  try {
    presignRes = await retryBackendRequest(
      () => axiosClient.post("/media/r2/presign", {
        fileName: file.name,
        contentType: file.type || (mediaType === "video" ? "video/mp4" : "image/jpeg"),
        mediaType,
        category,
      }, { skipErrorToast: true, signal }),
      (attempt) => reportProgress({ active: true, phase: "preparing", status: `Retrying upload setup (${attempt}/3)...`, fileName: file.name })
    );
  } catch (error) {
    if (error.code === "ERR_CANCELED" || error.name === "CanceledError") throw error;
    throw new Error(`Backend could not start the R2 upload: ${error.userMessage || error.response?.data?.message || error.message}`);
  }

  const { uploadUrl, key, headers } = presignRes.data?.data || presignRes.data;

  // 2. Direct HTTP PUT to Cloudflare R2 storage
  // Standalone axios is used so the absolute Cloudflare URL is called directly,
  // without baseURL or Authorization headers that R2 would reject.
  try {
    await axios.put(uploadUrl, file, {
      headers: {
        "Content-Type": file.type || headers?.["Content-Type"] || "application/octet-stream",
      },
      signal,
      onUploadProgress: (progressEvent) => {
        const total = progressEvent.total || file.size;
        const loaded = progressEvent.loaded || 0;
        const percent = total > 0 ? Math.min(100, Math.round((loaded * 100) / total)) : 0;
        reportProgress({
          active: true,
          phase: "uploading",
          percent,
          loaded,
          total,
          fileName: file.name,
          status: `Uploading directly to Cloudflare R2 (${percent}%)...`,
        });
      },
    });
  } catch (error) {
    if (error.code === "ERR_CANCELED" || error.name === "CanceledError") throw error;
    const message = error.response
      ? `R2 rejected the direct upload (HTTP ${error.response.status}).`
      : "The browser could not reach Cloudflare R2. Check the R2 bucket CORS rule allows PUT from https://buexploreadminportal.netlify.app with the Content-Type header.";
    reportProgress({ active: false, error: true, phase: "error", status: message, fileName: file.name });
    console.error("[R2 upload] direct PUT failed", { status: error.response?.status, message: error.message });
    throw new Error(message);
  }

  // 3. Images finalize immediately. Videos return as soon as the background
  // worker accepts the job; the Admin UI tracks the persisted ad status.
  reportProgress({
    active: true,
    phase: mediaType === "video" ? "queueing" : "verifying",
    percent: 100,
    loaded: file.size,
    total: file.size,
    fileName: file.name,
    status: mediaType === "video"
      ? "Upload complete. The backend is verifying and processing the video..."
      : "Upload complete. The backend is verifying the image...",
  });
  if (mediaType === "video") {
    let queuedRes;
    try {
      queuedRes = await retryBackendRequest(
        () => axiosClient.post("/media/r2/complete-async", {
          key,
          mediaType,
          category,
        }, { timeout: 30000, skipErrorToast: true, signal }),
        (attempt) => reportProgress({ active: true, phase: "queueing", percent: 100, fileName: file.name, status: `R2 upload is complete. Retrying backend processing request (${attempt}/3)...` })
      );
    } catch (error) {
      if (error.code === "ERR_CANCELED" || error.name === "CanceledError") throw error;
      throw new Error(`R2 received the video, but the backend could not queue processing: ${error.userMessage || error.response?.data?.message || error.message}`);
    }

    const job = queuedRes.data?.job;
    if (job?.status === "ready" && job.data) {
      reportProgress({ active: false, finished: true, phase: "complete", percent: 100, fileName: file.name, status: "Video processing complete." });
      return job.data;
    }
    if (!job?.id || !["queued", "processing"].includes(job.status)) {
      if (job?.status === "failed") throw new Error(job.message || "Video processing failed. Please upload the video again.");
      throw new Error("The backend did not return a video processing job ID.");
    }
    reportProgress({
      active: false,
      finished: true,
      phase: job.status,
      percent: 100,
      fileName: file.name,
      status: job.status === "processing"
        ? "Video uploaded. Processing continues in the background."
        : "Video uploaded and queued for background processing.",
    });
    return {
      ...(job.pendingAsset || {}),
      key,
      url: job.pendingAsset?.url,
      public_id: job.pendingAsset?.public_id || key,
      storageProvider: "r2",
      mediaType: "video",
      category: job.pendingAsset?.category || category,
      processingJobId: String(job.id),
      processingStatus: job.status,
    };
  }

  let completeRes;
  try {
    completeRes = await retryBackendRequest(
      () => axiosClient.post("/media/r2/complete", {
        key,
        mediaType,
        category,
      }, { timeout: 30000, skipErrorToast: true, signal }),
      (attempt) => reportProgress({ active: true, phase: "verifying", percent: 100, fileName: file.name, status: `Image upload is complete. Retrying backend verification (${attempt}/3)...` })
    );
  } catch (error) {
    if (error.code === "ERR_CANCELED" || error.name === "CanceledError") throw error;
    throw new Error(`R2 upload finished, but the backend could not verify the image: ${error.userMessage || error.response?.data?.message || error.message}`);
  }

  reportProgress({
    active: false,
    finished: true,
    phase: "complete",
    percent: 100,
    fileName: file.name,
    status: "Upload complete!",
  });

  return completeRes.data?.data || completeRes.data;
};

export const uploadFileDirectToR2 = async (file, category, mediaType = "image", options = {}) => {
  try {
    return await uploadFileDirectToR2Internal(file, category, mediaType, options);
  } catch (error) {
    if (error.code === "ERR_CANCELED" || error.name === "CanceledError") {
      emitUploadProgress(options, { active: false, phase: "cancelled" });
      throw error;
    }
    // Every started upload must leave the global progress UI in a terminal state,
    // including presign, processing-queue, and polling failures.
    emitUploadProgress(options, {
      active: false,
      error: true,
      phase: "error",
      fileName: file.name,
      status: error?.message || "Upload failed",
    });
    throw error;
  }
};

/**
 * Upload multiple files directly to Cloudflare R2 in parallel.
 *
 * @param {File[]} files
 * @param {string} category
 * @param {"image" | "video"} [mediaType="image"]
 * @returns {Promise<Object[]>} Array of verified R2 asset descriptors
 */
export const uploadMultipleFilesDirectToR2 = async (files = [], category, mediaType = "image", options = {}) => {
  if (!files || !files.length) return [];
  const validFiles = Array.from(files).filter((f) => f instanceof File);
  if (!validFiles.length) return [];

  const totalBytes = validFiles.reduce((total, file) => total + (file.size || 0), 0);
  let completedBytes = 0;
  const results = [];
  const uploadOne = async (file) => {
    const result = await uploadFileDirectToR2(file, category, mediaType, {
      ...options,
      onProgress: (event) => {
      const completedPhase = ["queueing", "verifying", "queued", "processing", "complete"].includes(event.phase);
      const currentBytes = Math.min(completedPhase ? (file.size || 0) : (event.loaded || 0), file.size || 0);
        const loaded = Math.min(totalBytes, completedBytes + currentBytes);
        options.onProgress?.({
          ...event,
          fileName: file.name,
          fileIndex: results.length + 1,
          fileCount: validFiles.length,
          loaded,
          total: totalBytes,
          percent: totalBytes ? Math.min(100, Math.round((loaded / totalBytes) * 100)) : 0,
        });
      },
    });
    completedBytes += file.size || 0;
    results.push(result);
  };
  if (options.sequential) {
    for (const file of validFiles) await uploadOne(file);
  } else {
    await Promise.all(validFiles.map(uploadOne));
  }

  return results.filter(Boolean);
};
