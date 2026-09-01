import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { EventType, Game } from "../types";

interface FiltersState {
  games: Game[];
  types: EventType[];
  // Countries are tracked by exclusion, not inclusion: the full list isn't
  // known until events have loaded, so "nothing excluded" is exactly the
  // "everything checked by default" state the filter should start in —
  // no need to wait for data before initializing it.
  excludedCountries: string[];
  toggleGame: (game: Game) => void;
  toggleType: (type: EventType) => void;
  toggleCountry: (country: string) => void;
}

const FiltersContext = createContext<FiltersState | null>(null);

export function FiltersProvider({ children }: { children: ReactNode }) {
  const [games, setGames] = useState<Game[]>([]);
  const [types, setTypes] = useState<EventType[]>([]);
  const [excludedCountries, setExcludedCountries] = useState<string[]>([]);

  const value = useMemo<FiltersState>(
    () => ({
      games,
      types,
      excludedCountries,
      toggleGame: (game) =>
        setGames((prev) => (prev.includes(game) ? prev.filter((g) => g !== game) : [...prev, game])),
      toggleType: (type) =>
        setTypes((prev) => (prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type])),
      toggleCountry: (country) =>
        setExcludedCountries((prev) =>
          prev.includes(country) ? prev.filter((c) => c !== country) : [...prev, country]
        ),
    }),
    [games, types, excludedCountries]
  );

  return <FiltersContext.Provider value={value}>{children}</FiltersContext.Provider>;
}

export function useFilters(): FiltersState {
  const ctx = useContext(FiltersContext);
  if (!ctx) throw new Error("useFilters must be used within a FiltersProvider");
  return ctx;
}
