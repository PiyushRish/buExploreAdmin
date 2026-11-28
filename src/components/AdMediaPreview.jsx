import React, { useEffect, useRef, useState } from "react";
import Hls from "hls.js";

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
  if (typeof media === "string") return media.trim() || null;
  if (Array.isArray(media)) return getMediaUrl(media[0], type, depth + 1);
  if (typeof media !== "object") return null;

  const keys = type === "video"
    ? ["mp4_url", "preroll_url", "url", "hls_url", "secure_url", "src", "playbackUrl", "playback_url"]
    : ["url", "secure_url", "src", "imageUrl", "image_url"];
  for (const key of keys) {
    if (typeof media[key] === "string" && media[key].trim()) return media[key].trim();
  }
  for (const key of ["asset", "media", "file", "data", "legacyCloudinary"]) {
    const nested = getMediaUrl(media[key], type, depth + 1);
    if (nested) return nested;
  }
  if (type === "video" && Array.isArray(media.qualities)) {
    const quality = [...media.qualities].sort((a, b) => Number(b.height) - Number(a.height))[0];
    return getMediaUrl(quality, "video", depth + 1);
  }
  return null;
};

export const AdImagePreview = ({ media, alt = "Ad creative", className = "" }) => {
  const [failed, setFailed] = useState(false);
  const src = getMediaUrl(media, "image");
  useEffect(() => setFailed(false), [src]);

  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center bg-gray-800 text-xs font-semibold text-gray-300 ${className}`}>
        Image preview unavailable
      </div>
    );
  }
  return <img src={src} alt={alt} onError={() => setFailed(true)} className={className} loading="lazy" />;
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
