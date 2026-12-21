import { useMemo, useState } from "react";
import { SafeAreaView, ScrollView, SectionList, StyleSheet, Text, View } from "react-native";
import { useEvents } from "../../src/api/client";
import { Chip } from "../../src/components/Chip";
import { EventCard } from "../../src/components/EventCard";
import { useTheme } from "../../src/theme/ThemeContext";
import { GAME_EMOJI } from "../../src/theme/palette";
import { BIG_EVENT_GROUPS, GAME_LABELS, type Game, type TcgEvent } from "../../src/types";
import { CONTINENT_EMOJI, CONTINENT_ORDER, continentOf, type Continent } from "../../src/utils/continents";
import { lastDay, startDay } from "../../src/utils/eventDates";

const GAMES: Game[] = ["mtg", "fab"];

function toggled<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

interface Section {
  key: string;
  label: string;
  data: TcgEvent[];
}

// Events arrive ordered by date, so both groupings keep that order inside
// each section.
function groupByType(events: TcgEvent[]): Section[] {
  return BIG_EVENT_GROUPS.map(({ game, type, label }) => ({
    key: `${game}-${type}`,
    label: `${GAME_EMOJI[game]} ${label}`,
    data: events.filter((e) => e.game === game && e.bigEventType === type),
  })).filter((s) => s.data.length > 0);
}

function groupByMonth(events: TcgEvent[]): Section[] {
  const sections: Section[] = [];
  for (const event of events) {
    const month = startDay(event).slice(0, 7);
    if (sections.at(-1)?.key !== month) {
      const label = new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
      sections.push({ key: month, label, data: [] });
    }
    sections.at(-1)!.data.push(event);
  }
  return sections;
}

export default function BigEventsScreen() {
  const { colors } = useTheme();
  const { data, isLoading, isError } = useEvents({ types: ["big_event"] });
  const [byDate, setByDate] = useState(false);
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
    return byDate ? groupByMonth(visible) : groupByType(visible);
  }, [upcoming, games, continents, byDate]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.filters, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <View style={styles.chipRow}>
          <Chip label="By type" emoji="🗂️" active={!byDate} onPress={() => setByDate(false)} />
          <Chip label="By date" emoji="📅" active={byDate} onPress={() => setByDate(true)} />
        </View>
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
              {section.label}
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
  chipRow: { flexDirection: "row", gap: 8, paddingHorizontal: 12 },
  list: { paddingHorizontal: 12, paddingBottom: 32 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", gap: 8, paddingTop: 18, paddingBottom: 8 },
  sectionTitle: { fontSize: 17, fontWeight: "800" },
  sectionCount: { fontSize: 14, fontWeight: "700" },
  empty: { paddingVertical: 48, textAlign: "center" },
});
