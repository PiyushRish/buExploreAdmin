import axios from "axios";
import axiosClient, { notifyUploadProgress } from "../api/axiosClient.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const retryBackendRequest = async (request, onRetry, maxAttempts = 4) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      const status = error.response?.status;
      const canRetry = !status || status >= 500;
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
const uploadFileDirectToR2Internal = async (file, category, mediaType = "image") => {
  if (!file) return null;

  // 1. Request short-lived presigned URL from backend
  let presignRes;
  try {
    presignRes = await retryBackendRequest(
      () => axiosClient.post("/media/r2/presign", {
        fileName: file.name,
        contentType: file.type || (mediaType === "video" ? "video/mp4" : "image/jpeg"),
        mediaType,
        category,
      }, { skipErrorToast: true }),
      (attempt) => notifyUploadProgress({ active: true, status: `Backend temporarily unavailable. Retrying upload setup (${attempt}/3)...` })
    );
  } catch (error) {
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
      onUploadProgress: (progressEvent) => {
        const total = progressEvent.total || file.size;
        const loaded = progressEvent.loaded || 0;
        const percent = total > 0 ? Math.min(100, Math.round((loaded * 100) / total)) : 0;
        notifyUploadProgress({
          active: true,
          percent,
          loaded,
          total,
          status: `Uploading directly to Cloudflare R2 (${percent}%)...`,
        });
      },
    });
  } catch (error) {
    const message = error.response
      ? `R2 rejected the direct upload (HTTP ${error.response.status}).`
      : "The browser could not reach Cloudflare R2. Check the R2 bucket CORS rule allows PUT from https://buexploreadminportal.netlify.app with the Content-Type header.";
    notifyUploadProgress({ active: false, error: true, status: message });
    console.error("[R2 upload] direct PUT failed", { status: error.response?.status, message: error.message });
    throw new Error(message);
  }

  // 3. Images still finalize immediately. Videos are queued so FFmpeg does
  // not hold an API request open; keep polling until the compatible asset is
  // fully ready before returning it to existing create/update forms.
  notifyUploadProgress({
    active: true,
    percent: 100,
    loaded: file.size,
    total: file.size,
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
        }, { timeout: 30000, skipErrorToast: true }),
        (attempt) => notifyUploadProgress({ active: true, percent: 100, status: `R2 upload is complete. Retrying backend processing request (${attempt}/3)...` })
      );
    } catch (error) {
      throw new Error(`R2 received the video, but the backend could not queue processing: ${error.userMessage || error.response?.data?.message || error.message}`);
    }

    let job = queuedRes.data?.job;
    if (job?.status === "ready" && job.data) {
      notifyUploadProgress({ active: false, finished: true, percent: 100, status: "Video processing complete." });
      return job.data;
    }
    if (!job?.id) {
      throw new Error("The backend did not return a video processing job ID.");
    }

    const pollStartedAt = Date.now();
    const maxWaitMs = 4 * 60 * 60 * 1000;
    while (Date.now() - pollStartedAt < maxWaitMs) {
      if (job.status === "failed") {
        const message = job.message || "Video processing failed. Retry the upload or contact an administrator.";
        notifyUploadProgress({ active: false, error: true, status: message });
        throw new Error(message);
      }
      notifyUploadProgress({
        active: true,
        percent: 100,
        loaded: file.size,
        total: file.size,
        status: job.status === "processing"
          ? "Video is processing on the server. You can keep this page open."
          : "Video is queued for processing. You can keep this page open.",
      });

      if (job.status === "ready" && job.data) {
        notifyUploadProgress({ active: false, finished: true, percent: 100, status: "Upload and video processing complete." });
        return job.data;
      }

      await new Promise((resolve) => setTimeout(resolve, 5000));
      let statusRes;
      try {
        statusRes = await retryBackendRequest(
          () => axiosClient.get(`/media/r2/jobs/${job.id}`, { timeout: 30000, skipErrorToast: true }),
          (attempt) => notifyUploadProgress({ active: true, percent: 100, status: `Checking video processing status (${attempt}/3)...` })
        );
      } catch (error) {
        throw new Error(`The video is processing, but the status request failed: ${error.userMessage || error.response?.data?.message || error.message}`);
      }
      job = statusRes.data?.job;
      if (!job) throw new Error("The backend returned an invalid video processing status.");
    }

    const message = "Video processing is still running. The source remains in R2; retry checking the upload later.";
    notifyUploadProgress({ active: false, error: true, status: message });
    throw new Error(message);
  }

  let completeRes;
  try {
    completeRes = await retryBackendRequest(
      () => axiosClient.post("/media/r2/complete", {
        key,
        mediaType,
        category,
      }, { timeout: 30000, skipErrorToast: true }),
      (attempt) => notifyUploadProgress({ active: true, percent: 100, status: `Image upload is complete. Retrying backend verification (${attempt}/3)...` })
    );
  } catch (error) {
    throw new Error(`R2 upload finished, but the backend could not verify the image: ${error.userMessage || error.response?.data?.message || error.message}`);
  }

  notifyUploadProgress({
    active: false,
    finished: true,
    percent: 100,
    status: "Upload complete!",
  });

  return completeRes.data?.data || completeRes.data;
};

export const uploadFileDirectToR2 = async (file, category, mediaType = "image") => {
  try {
    return await uploadFileDirectToR2Internal(file, category, mediaType);
  } catch (error) {
    // Every started upload must leave the global progress UI in a terminal state,
    // including presign, processing-queue, and polling failures.
    notifyUploadProgress({
      active: false,
      error: true,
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
export const uploadMultipleFilesDirectToR2 = async (files = [], category, mediaType = "image") => {
  if (!files || !files.length) return [];
  const validFiles = Array.from(files).filter((f) => f instanceof File);
  if (!validFiles.length) return [];

  const results = await Promise.all(
    validFiles.map((file) => uploadFileDirectToR2(file, category, mediaType))
  );

  return results.filter(Boolean);
};
