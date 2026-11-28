import { useQuery } from "@tanstack/react-query";
import { getAds, getAdsByPlacement, getAdStats, getCampaigns } from "../api/ads.api.js";

const retryAdsRequest = (failureCount, error) => {
  const status = error?.response?.status;
  if (status && status < 500) return false;
  return failureCount < 5;
};

const retryDelay = (attempt) => Math.min(1000 * (2 ** attempt), 10000);

export const useCampaignsQuery = () => {
  return useQuery({
    queryKey: ["campaigns"],
    queryFn: getCampaigns,
    staleTime: 60_000,
    retry: retryAdsRequest,
    retryDelay,
  });
};

export const useAdsQuery = () => {
  return useQuery({
    queryKey: ["ads"],
    queryFn: getAds,
    staleTime: 60_000,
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
