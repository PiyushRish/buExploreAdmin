import React, { useEffect, useRef, useState } from "react";
import Hls from "hls.js";

const resolveApiOrigin = () => {
  const configured = import.meta.env?.VITE_BACKEND_URL;
  if (configured) {
    try {
      return new URL(configured, window.location.origin).origin;
    } catch {
      // Fall through to the same production/local defaults as axiosClient.
    }
  }
  if (typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname)) {
    return "http://localhost:5000";
  }
  return "https://api.explorebundelkhand.com";
};

const API_ORIGIN = resolveApiOrigin();
const R2_PUBLIC_BASE = (
  import.meta.env?.VITE_R2_PUBLIC_URL || "https://media.r2.explorebundelkhand.com"
).replace(/\/+$/, "");

const resolveMediaUrl = (value) => {
  const text = value.trim();
  if (!text) return null;
  if (/^(?:data:|blob:)/i.test(text)) return text;
  try {
    const url = new URL(text, `${API_ORIGIN}/`);
    if (url.protocol === "http:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      url.protocol = "https:";
    }
    return url.toString();
  } catch {
    return null;
  }
};

export const firstMedia = (media) => Array.isArray(media) ? media[0] ?? null : media ?? null;

const getR2KeyUrl = (media, depth = 0) => {
  if (depth > 3 || media == null || typeof media !== "object") return null;
  if (Array.isArray(media)) {
    for (const item of media) {
      const url = getR2KeyUrl(item, depth + 1);
      if (url) return url;
    }
    return null;
  }

  const mediaKey = media.key || media.storageKey || media.objectKey || media.r2Key || (
    media.storageProvider === "r2" ? media.public_id || media.publicId : null
  );
  if (
    typeof mediaKey === "string" &&
    (media.storageProvider === "r2" || /^(?:media|incoming)\//.test(mediaKey)) &&
    !/^https?:\/\//i.test(mediaKey)
  ) {
    const key = mediaKey.replace(/^\/+/, "");
    return `${R2_PUBLIC_BASE}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }

  const variants = Array.isArray(media.qualities)
    ? media.qualities
    : Array.isArray(media.variants) ? media.variants : [];
  for (const quality of variants) {
    const url = getR2KeyUrl(quality, depth + 1);
    if (url) return url;
  }
  for (const key of ["asset", "media", "file", "data", "image", "images", "photo", "video", "source", "original", "legacyCloudinary"]) {
    const url = getR2KeyUrl(media[key], depth + 1);
    if (url) return url;
  }
  return null;
};

export const VideoProcessingStatus = ({ media, compact = false }) => {
  const status = media?.processingStatus;
  if (!status || status === "ready") return null;
  const failed = status === "failed";
  const label = status === "processing" ? "Video processing" : failed ? "Video processing failed" : "Video queued";
  return (
    <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${failed ? "border-red-200 bg-red-50 text-red-700" : "border-amber-200 bg-amber-50 text-amber-800"}`} role="status">
      {!failed && <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" aria-hidden="true" />}
      <span>{label}</span>
      {!compact && media?.processingError && <span className="ml-auto truncate font-normal" title={media.processingError}>{media.processingError}</span>}
    </div>
  );
};

const CP1252 = [
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
  0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178,
];
const CP1252_BYTE = new Map(CP1252.map((codePoint, index) => [codePoint, index + 0x80]));
const MOJIBAKE_MARKERS = /(?:Ã.|Â.|â€|ðŸ|ï¿½)/gu;

const mojibakeScore = (text) => [...text.matchAll(MOJIBAKE_MARKERS)].length;
const decodeMojibakeOnce = (text) => {
  const bytes = [];
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0xff) bytes.push(codePoint);
    else if (CP1252_BYTE.has(codePoint)) bytes.push(CP1252_BYTE.get(codePoint));
    else return null;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
};

export const displayText = (value, fallback = "") => {
  if (typeof value !== "string") {
    if (typeof value === "number") return String(value);
    if (value && typeof value === "object") {
      for (const key of ["text", "value", "name", "label", "title", "description", "headline"]) {
        if (typeof value[key] === "string") return displayText(value[key], fallback);
      }
      return fallback;
    }
    return fallback;
  }

  let repaired = value;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const score = mojibakeScore(repaired);
    if (!score) break;
    const next = decodeMojibakeOnce(repaired);
    if (!next || mojibakeScore(next) >= score) break;
    repaired = next;
  }
  return repaired;
};

export const formatLabel = (value, fallback = "—") => {
  const text = displayText(value, "").trim();
  if (!text) return fallback;
  return text.replace(/[_-]+/g, " ").replace(/\s+/g, " ");
};

export const getMediaUrl = (media, type = "image", depth = 0) => {
  if (depth > 3 || media == null) return null;
  if (typeof media === "string") {
    const value = media.trim();
    if ((value.startsWith("{") && value.endsWith("}")) || (value.startsWith("[") && value.endsWith("]"))) {
      try {
        return getMediaUrl(JSON.parse(value), type, depth + 1);
      } catch {
        // Treat invalid JSON-looking text as a URL below.
      }
    }
    if (/^(?:media|incoming)\//.test(value)) {
      return resolveMediaUrl(`${R2_PUBLIC_BASE}/${value.split("/").map(encodeURIComponent).join("/")}`);
    }
    return resolveMediaUrl(value);
  }
  if (Array.isArray(media)) {
    for (const item of media) {
      const url = getMediaUrl(item, type, depth + 1);
      if (url) return url;
    }
    return null;
  }
  if (typeof media !== "object") return null;

  const keys = type === "video"
    ? ["mp4_url", "mp4Url", "preroll_url", "prerollUrl", "url", "hls_url", "hlsUrl", "secure_url", "secureUrl", "video_url", "videoUrl", "src", "playbackUrl", "playback_url"]
    : ["url", "secure_url", "secureUrl", "src", "imageUrl", "image_url", "asset_url", "assetUrl", "photoUrl", "image_url", "thumbnail"];
  for (const key of keys) {
    if (typeof media[key] === "string" && media[key].trim()) return resolveMediaUrl(media[key]);
  }
  const r2KeyUrl = getR2KeyUrl(media, depth + 1);
  if (r2KeyUrl) return resolveMediaUrl(r2KeyUrl);
  for (const key of ["asset", "media", "file", "data", "image", "images", "photo", "video", "source", "original", "legacyCloudinary"]) {
    const nested = getMediaUrl(media[key], type, depth + 1);
    if (nested) return nested;
  }
  const qualities = media.qualities || media.variants;
  if (type === "video" && Array.isArray(qualities)) {
    const quality = [...qualities].sort((a, b) => Number(b.height) - Number(a.height))[0];
    return getMediaUrl(quality, "video", depth + 1);
  }
  return null;
};

const getMediaUrlCandidates = (media, type = "image", depth = 0, candidates = []) => {
  if (depth > 4 || media == null) return candidates;
  const add = (url) => {
    const resolved = typeof url === "string" ? resolveMediaUrl(url) : null;
    if (resolved && !candidates.includes(resolved)) candidates.push(resolved);
  };

  if (typeof media === "string") {
    const value = media.trim();
    if ((value.startsWith("{") && value.endsWith("}")) || (value.startsWith("[") && value.endsWith("]"))) {
      try {
        return getMediaUrlCandidates(JSON.parse(value), type, depth + 1, candidates);
      } catch {
        // Keep malformed JSON-looking values as a final URL candidate.
      }
    }
    if (/^(?:media|incoming)\//.test(value)) {
      add(`${R2_PUBLIC_BASE}/${value.split("/").map(encodeURIComponent).join("/")}`);
    } else {
      add(value);
    }
    return candidates;
  }
  if (Array.isArray(media)) {
    media.forEach((item) => getMediaUrlCandidates(item, type, depth + 1, candidates));
    return candidates;
  }
  if (typeof media !== "object") return candidates;

  // Prefer the exact URL returned by the API. The configured R2 base can differ
  // between local, staging, and production; use the stable R2 key as fallback.
  const keys = type === "video"
    ? ["mp4_url", "mp4Url", "preroll_url", "prerollUrl", "url", "hls_url", "hlsUrl", "secure_url", "secureUrl", "video_url", "videoUrl", "src", "playbackUrl", "playback_url"]
    : ["url", "secure_url", "secureUrl", "src", "imageUrl", "image_url", "asset_url", "assetUrl", "photoUrl", "thumbnail", "path"];
  for (const key of keys) add(media[key]);

  const r2KeyUrl = getR2KeyUrl(media, depth + 1);
  if (r2KeyUrl) add(r2KeyUrl);

  if (Array.isArray(media.qualities || media.variants)) {
    const variants = [...(media.qualities || media.variants)];
    if (type === "video") variants.sort((a, b) => Number(b.height) - Number(a.height));
    variants.forEach((variant) => getMediaUrlCandidates(variant, type, depth + 1, candidates));
  }
  for (const key of ["asset", "media", "file", "data", "image", "images", "photo", "video", "source", "original", "legacyCloudinary"]) {
    getMediaUrlCandidates(media[key], type, depth + 1, candidates);
  }
  return candidates;
};

export const LocalImagePreview = ({ file, alt = "Selected ad image", className = "", fit = "cover" }) => {
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!file) {
      setSrc("");
      return undefined;
    }
    const objectUrl = URL.createObjectURL(file);
    setSrc(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  if (!src) return <div className={`animate-pulse bg-slate-200 ${className}`} aria-label="Preparing image preview" />;
  return <img src={src} alt={alt} className={`${fit === "contain" ? "object-contain" : "object-cover"} ${className}`} />;
};

export const AdImagePreview = ({ media, alt = "Ad creative", className = "", fit = "cover", adaptive = false }) => {
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [dimensions, setDimensions] = useState(null);
  const candidates = getMediaUrlCandidates(media, "image");
  const candidateSignature = candidates.join("|");
  const src = candidates[candidateIndex];
  useEffect(() => {
    setCandidateIndex(0);
    setLoaded(false);
    setDimensions(null);
  }, [candidateSignature]);

  if (!src) {
    return (
      <div className={`flex items-center justify-center bg-gray-800 text-xs font-semibold text-gray-300 ${className}`}>
        Image preview unavailable
      </div>
    );
  }
  return (
    <div
      className={`relative overflow-hidden ${adaptive ? "min-h-48" : ""} ${className}`}
      style={adaptive ? { aspectRatio: dimensions ? `${dimensions.width} / ${dimensions.height}` : "4 / 3" } : undefined}
    >
      {!loaded && <div aria-hidden="true" className="absolute inset-0 animate-pulse bg-slate-700/70" />}
      <img
        src={src}
        alt={alt}
        onLoad={(event) => {
          setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
          setLoaded(true);
        }}
        onError={() => {
          setLoaded(false);
          setCandidateIndex((index) => index + 1);
        }}
        className={`absolute inset-0 h-full w-full ${fit === "contain" ? "object-contain" : "object-cover"} ${loaded ? "opacity-100" : "opacity-0"} transition-opacity duration-200`}
        loading={adaptive ? "eager" : "lazy"}
      />
    </div>
  );
};

export const AdVideoPreview = ({ media, className = "", controls = true, autoPlay = false, loop = false, muted = false }) => {
  const videoRef = useRef(null);
  const [failed, setFailed] = useState(false);
  const src = getMediaUrl(media, "video");

  useEffect(() => {
    setFailed(false);
    const video = videoRef.current;
    if (!video || !src) return undefined;
    let hls;
    const isHls = /\.m3u8(?:$|[?#])/i.test(src);
    if (isHls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, maxBufferLength: 30 });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) setFailed(true);
      });
    } else if (isHls && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = src;
    } else if (!isHls) {
      video.src = src;
    } else {
      setFailed(true);
    }

    return () => {
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
    };
  }, [src]);

  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center bg-gray-900 text-xs font-semibold text-gray-300 ${className}`}>
        Video preview unavailable
      </div>
    );
  }
  return (
    <video
      ref={videoRef}
      controls={controls}
      autoPlay={autoPlay}
      loop={loop}
      muted={muted}
      playsInline
      preload="metadata"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
