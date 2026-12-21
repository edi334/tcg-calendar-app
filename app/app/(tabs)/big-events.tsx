import { useMemo, useState } from "react";
import { SafeAreaView, ScrollView, SectionList, StyleSheet, Text, View } from "react-native";
import { useEvents } from "../../src/api/client";
import { Chip } from "../../src/components/Chip";
import { EventCard } from "../../src/components/EventCard";
import { useTheme } from "../../src/theme/ThemeContext";
import { GAME_EMOJI } from "../../src/theme/palette";
import { BIG_EVENT_GROUPS, GAME_LABELS, type Game } from "../../src/types";
import { CONTINENT_EMOJI, CONTINENT_ORDER, continentOf, type Continent } from "../../src/utils/continents";
import { lastDay } from "../../src/utils/eventDates";

const GAMES: Game[] = ["mtg", "fab"];

function toggled<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export default function BigEventsScreen() {
  const { colors } = useTheme();
  const { data, isLoading, isError } = useEvents({ types: ["big_event"] });
  // As on the calendar: nothing picked means everything is shown.
  const [games, setGames] = useState<Game[]>([]);
  const [continents, setContinents] = useState<Continent[]>([]);

  const upcoming = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return (data ?? []).filter((e) => lastDay(e) >= today);
  }, [data]);

  const availableContinents = useMemo(() => {
    const present = new Set(upcoming.map((e) => continentOf(e.country)));
    return CONTINENT_ORDER.filter((c) => present.has(c));
  }, [upcoming]);

  const sections = useMemo(() => {
    const visible = upcoming.filter((e) => {
      const continent = continentOf(e.country);
      return (
        (games.length === 0 || games.includes(e.game)) &&
        (continents.length === 0 || (continent != null && continents.includes(continent)))
      );
    });
    return BIG_EVENT_GROUPS.map(({ game, type, label }) => ({
      key: `${game}-${type}`,
      game,
      label,
      data: visible.filter((e) => e.game === game && e.bigEventType === type),
    })).filter((s) => s.data.length > 0);
  }, [upcoming, games, continents]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.filters, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {GAMES.map((g) => (
            <Chip
              key={g}
              label={GAME_LABELS[g]}
              emoji={GAME_EMOJI[g]}
              active={games.includes(g)}
              onPress={() => setGames((prev) => toggled(prev, g))}
            />
          ))}
        </ScrollView>
        {availableContinents.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {availableContinents.map((c) => (
              <Chip
                key={c}
                label={c}
                emoji={CONTINENT_EMOJI[c]}
                active={continents.includes(c)}
                onPress={() => setContinents((prev) => toggled(prev, c))}
              />
            ))}
          </ScrollView>
        )}
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <EventCard event={item} />}
        renderSectionHeader={({ section }) => (
          <View style={[styles.sectionHeader, { backgroundColor: colors.background }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              {GAME_EMOJI[section.game]} {section.label}
            </Text>
            <Text style={[styles.sectionCount, { color: colors.textSecondary }]}>{section.data.length}</Text>
          </View>
        )}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.textSecondary }]}>
            {isLoading
              ? "Loading big events…"
              : isError
                ? "Couldn't load big events."
                : upcoming.length === 0
                  ? "No big events announced yet."
                  : "No big events match these filters."}
          </Text>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  filters: { gap: 8, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  chipRow: { gap: 8, paddingHorizontal: 12 },
  list: { paddingHorizontal: 12, paddingBottom: 32 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", gap: 8, paddingTop: 18, paddingBottom: 8 },
  sectionTitle: { fontSize: 17, fontWeight: "800" },
  sectionCount: { fontSize: 14, fontWeight: "700" },
  empty: { paddingVertical: 48, textAlign: "center" },
});
