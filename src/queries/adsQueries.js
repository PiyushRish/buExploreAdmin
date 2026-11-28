import { useQuery } from "@tanstack/react-query";
import { getAds, getAdsByPlacement, getAdStats, getCampaigns } from "../api/ads.api.js";

const retryAdsRequest = (failureCount, error) => {
  const status = error?.response?.status;
  if (status && status < 500) return false;
  return failureCount < 1;
};

const retryDelay = () => 750;

export const useCampaignsQuery = () => {
  return useQuery({
    queryKey: ["campaigns"],
    queryFn: getCampaigns,
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    retry: retryAdsRequest,
    retryDelay,
  });
};

export const useAdsQuery = ({ enabled = true } = {}) => {
  return useQuery({
    queryKey: ["ads"],
    queryFn: getAds,
    enabled,
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    refetchInterval: (query) => {
      const ads = query.state.data?.ads || [];
      const hasWorkInProgress = ads.some((ad) =>
        (ad.content?.videos || []).some((video) => ["queued", "processing"].includes(video.processingStatus))
      );
      return hasWorkInProgress ? 5000 : false;
    },
    retry: retryAdsRequest,
    retryDelay,
  });
};

export const useAdsByPlacementQuery = (placement, limit = 1) => {
  return useQuery({
    queryKey: ["ads", placement, limit],
    queryFn: () => getAdsByPlacement(placement, limit),
    enabled: !!placement,
  });
};

export const useAdStatsQuery = (adId) => {
  return useQuery({
    queryKey: ["adStats", adId],
    queryFn: () => getAdStats(adId),
    enabled: !!adId,
    staleTime: 60_000,
    retry: false,
  });
};
