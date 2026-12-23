"use client";
import { useQuery } from "@tanstack/react-query";

/** An image ready to be drawn on a canvas; undefined until it has loaded. */
export function usePicture(url: string): ImageBitmap | undefined {
  const { data } = useQuery({
    queryKey: ["picture", url],
    queryFn: async ({ signal }) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return createImageBitmap(await response.blob());
    },
  });
  return data;
}
