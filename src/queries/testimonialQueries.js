

import { keepPreviousData, useQuery } from "@tanstack/react-query";

// import { getAds } from "../api/ads.api";
import { getTestimonials } from "../api/testimonial.api";

export const useTestimonialsQuery = (params = {}) => {
  return useQuery({
    queryKey: ["testimonials", params],
    queryFn: () => getTestimonials(params),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60,
  });
};
