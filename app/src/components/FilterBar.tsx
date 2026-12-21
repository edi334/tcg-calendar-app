import { ScrollView, StyleSheet, View } from "react-native";
import { useFilters } from "../state/filters";
import { useTheme } from "../theme/ThemeContext";
import { EVENT_TYPE_COLORS, EVENT_TYPE_EMOJI, EVENT_TYPE_ORDER, GAME_EMOJI } from "../theme/palette";
import { EVENT_TYPE_LABELS, GAME_LABELS, type Game } from "../types";
import { countryFlag, countryName } from "../utils/countryDisplay";
import { Chip } from "./Chip";

const GAMES: Game[] = ["mtg", "fab"];

interface FilterBarProps {
  countries: string[];
}

export function FilterBar({ countries }: FilterBarProps) {
  const { games, types, excludedCountries, toggleGame, toggleType, toggleCountry } = useFilters();
  const { colors } = useTheme();

  return (
    <View style={[styles.container, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {GAMES.map((g) => (
          <Chip
            key={g}
            label={GAME_LABELS[g]}
            emoji={GAME_EMOJI[g]}
            active={games.includes(g)}
            onPress={() => toggleGame(g)}
          />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {EVENT_TYPE_ORDER.map((t) => (
          <Chip
            key={t}
            label={EVENT_TYPE_LABELS[t]}
            emoji={EVENT_TYPE_EMOJI[t]}
            active={types.includes(t)}
            onPress={() => toggleType(t)}
            activeColor={EVENT_TYPE_COLORS[t]}
          />
        ))}
      </ScrollView>
      {countries.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {countries.map((c) => (
            <Chip
              key={c}
              label={countryName(c)}
              emoji={countryFlag(c)}
              active={!excludedCountries.includes(c)}
              onPress={() => toggleCountry(c)}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    gap: 8,
    paddingHorizontal: 12,
  },
});
