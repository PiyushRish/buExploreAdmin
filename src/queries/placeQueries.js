import { keepPreviousData, useQuery } from "@tanstack/react-query";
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

// 2. Reels Feed Query
export const useReelsFeedQuery = (categoryId = "", page = 1, limit = 10, adInterval = 4, lastId = null) => {
  return useQuery({
    queryKey: ["reels", categoryId, page, limit, adInterval, lastId],
    queryFn: () => getReelsFeed(categoryId, page, limit, adInterval, lastId),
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
