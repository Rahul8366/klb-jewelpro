"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

/** Settings → Item → "Stone fields": when off (the default), stone weight / stone charge are hidden on bills and items. */
export function useStoneFields(): boolean {
  return useQuery(api.appPreferences.get)?.items.stoneFields ?? false;
}
