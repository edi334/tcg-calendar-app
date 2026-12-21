import { useMemo, useState } from "react";
import { SafeAreaView, StyleSheet, Text, View } from "react-native";
import { useEvents } from "../../src/api/client";
import { DayEventsSheet } from "../../src/components/DayEventsSheet";
import { EventCalendar } from "../../src/components/EventCalendar";
import { FilterBar } from "../../src/components/FilterBar";
import { SearchInfoBanner } from "../../src/components/SearchInfoBanner";
import { useFilters } from "../../src/state/filters";
import { useTheme } from "../../src/theme/ThemeContext";
import { isOnDay } from "../../src/utils/eventDates";

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function CalendarScreen() {
  const { games, types, excludedCountries } = useFilters();
  const { data, isLoading, isError } = useEvents({ games, types });
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [sheetOpen, setSheetOpen] = useState(false);
  const { colors } = useTheme();

  // Dynamic, not hardcoded — whatever countries actually show up in the
  // currently loaded (game/type-filtered) events, sorted for a stable chip
  // order. Events with no known country (e.g. a store not yet geocoded)
  // are never excludable and always shown. Same for big events: they're
  // worldwide, and would bury the nearby countries under a dozen others.
  const countries = useMemo(
    () =>
      Array.from(
        new Set(
          (data ?? [])
            .filter((e) => e.eventType !== "big_event")
            .map((e) => e.country)
            .filter((c): c is string => !!c)
        )
      ).sort(),
    [data]
  );

  const filteredEvents = useMemo(
    () => (data ?? []).filter(
        (e) => e.eventType === "big_event" || e.country == null || !excludedCountries.includes(e.country)
      ),
    [data, excludedCountries]
  );

  const eventsForDay = useMemo(
    () => filteredEvents
        .filter((e) => isOnDay(e, selectedDate))
        .sort((a, b) => Number(b.eventType === "big_event") - Number(a.eventType === "big_event")),
    [filteredEvents, selectedDate]
  );

  function handleSelectDate(date: string) {
    setSelectedDate(date);
    setSheetOpen(true);
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <FilterBar countries={countries} />
      <SearchInfoBanner />
      {isLoading ? (
        <View style={styles.centered}>
          <Text style={{ color: colors.textSecondary }}>Loading events…</Text>
        </View>
      ) : isError ? (
        <View style={styles.centered}>
          <Text style={{ color: colors.textSecondary }}>Couldn't load events.</Text>
        </View>
      ) : (
        <EventCalendar events={filteredEvents} selectedDate={selectedDate} onSelectDate={handleSelectDate} />
      )}
      <DayEventsSheet visible={sheetOpen} date={selectedDate} events={eventsForDay} onClose={() => setSheetOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
});
