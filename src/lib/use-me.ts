import { queryOptions, useQuery } from "@tanstack/react-query";
import { getMe } from "./ops.functions";

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: () => getMe(),
  staleTime: 60_000,
});

export function useMe() {
  return useQuery(meQuery);
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useStateSafe(value);
  useEffectSafe(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

import { useEffect as useEffectSafe, useState as useStateSafe } from "react";
