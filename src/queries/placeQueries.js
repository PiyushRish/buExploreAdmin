import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  getPlaces,
  getReelsFeed,
  getPlacesByCategory,
  searchPlaces,
} from "../api/places.api";

// 1. All Places Query (Passes params like { includeDeleted: true })
export const usePlacesQuery = (params = {}) => {
  return useQuery({
    queryKey: ["places", params],
    queryFn: () => getPlaces(params),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const places = query.state.data?.places || [];
      return places.some((place) =>
        place.videos?.some((video) => ["queued", "processing"].includes(video?.processingStatus))
      ) ? 5000 : false;
    },
  });
};

// Reels feed pages load as the admin scrolls. Stop after the API reports a wrap,
// so previewing a circular production feed does not keep appending the same reels.
export const useInfiniteReelsFeedQuery = (categoryId = "", limit = 10, adInterval = 4) => {
  return useInfiniteQuery({
    queryKey: ["reels", "infinite", categoryId, limit, adInterval],
    initialPageParam: null,
    queryFn: ({ pageParam }) => getReelsFeed(categoryId, 1, limit, adInterval, pageParam),
    getNextPageParam: (lastPage) => {
      if (!lastPage?.hasMore || lastPage?.wrapped || !lastPage?.lastId) return undefined;
      return lastPage.lastId;
    },
    retry: false,
  });
};

// 3. Category Places Query (Updated to accept params including includeDeleted)
export const usePlacesByCategory = (categoryId, params = {}) => {
  return useQuery({
    queryKey: ["places", "category", categoryId, params],
    queryFn: async () => {
      // Fetch places by category and pass query params if provided
      const data = await getPlacesByCategory(categoryId);
      return data;
    },
    enabled: !!categoryId,
  });
};

// 4. Search Places Query
export const useSearchPlacesQuery = (keyword) => {
  return useQuery({
    queryKey: ["places", "search", keyword],
    queryFn: () => searchPlaces(keyword),
    enabled: !!keyword && keyword.trim().length > 0,
  });
};
