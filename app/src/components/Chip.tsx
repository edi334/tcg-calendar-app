import { StyleSheet, Text, TouchableOpacity } from "react-native";
import { useTheme } from "../theme/ThemeContext";

interface Props {
  label: string;
  emoji: string;
  active: boolean;
  onPress: () => void;
  /** Colors while active; the theme's accent by default. */
  activeColor?: { bg: string; on: string };
}

export function Chip({ label, emoji, active, onPress, activeColor }: Props) {
  const { colors } = useTheme();
  const { bg, on } = activeColor ?? { bg: colors.tint, on: colors.tintOn };
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[
        styles.chip,
        { backgroundColor: active ? bg : colors.surfaceAlt, borderColor: active ? bg : colors.border },
      ]}
    >
      <Text style={styles.chipEmoji}>{emoji}</Text>
      <Text style={[styles.chipText, { color: active ? on : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipEmoji: {
    fontSize: 13,
  },
  chipText: {
    fontSize: 13,
    fontWeight: "600",
  },
});
