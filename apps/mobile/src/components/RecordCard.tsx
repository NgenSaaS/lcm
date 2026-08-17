import React from 'react'
import { Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useTheme } from '../theme/ThemeProvider'

type Field = { label?: string; value: string }

type Props = {
  /** Icon glyph / short emoji-free mark */
  icon?: string
  title: string
  /** Max 3 primary fields (card anatomy §4.1) */
  fields: Field[]
  onEdit?: () => void
  onDelete?: () => void
  footer?: React.ReactNode
  style?: ViewStyle
  index?: number
  readOnly?: boolean
}

export function RecordCard({
  icon,
  title,
  fields,
  onEdit,
  onDelete,
  footer,
  style,
  index = 0,
  readOnly,
}: Props) {
  const { tokens, motion } = useTheme()
  const shown = fields.slice(0, 3)

  return (
    <Animated.View
      entering={FadeInDown.delay(index * 50 * motion).springify().damping(18)}
      style={[
        styles.card,
        {
          backgroundColor: tokens.surface,
          borderColor: tokens.border,
          borderRadius: tokens.radius,
        },
        style,
      ]}
    >
      <View style={styles.header}>
        {icon ? (
          <Text style={[styles.icon, { color: tokens.secondary }]}>{icon}</Text>
        ) : null}
        <Text style={[styles.title, { color: tokens.text }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={styles.body}>
        {shown.map((f, i) => (
          <View key={`${f.label || ''}-${i}`} style={styles.field}>
            {f.label ? (
              <Text style={[styles.fieldLabel, { color: tokens.textMuted }]}>{f.label}</Text>
            ) : null}
            <Text style={[styles.fieldValue, { color: tokens.text }]} numberOfLines={2}>
              {f.value}
            </Text>
          </View>
        ))}
      </View>
      {footer || (!readOnly && (onEdit || onDelete)) ? (
        <View style={[styles.footer, { borderTopColor: tokens.border }]}>
          {footer}
          {!readOnly && onEdit ? (
            <Pressable
              onPress={onEdit}
              style={[styles.action, { borderColor: tokens.editAction }]}
              accessibilityRole="button"
              accessibilityLabel="Edit"
            >
              <Text style={{ color: tokens.editAction, fontWeight: '700' }}>Edit</Text>
            </Pressable>
          ) : null}
          {!readOnly && onDelete ? (
            <Pressable
              onPress={onDelete}
              style={[styles.action, { borderColor: tokens.danger }]}
              accessibilityRole="button"
              accessibilityLabel="Delete"
            >
              <Text style={{ color: tokens.danger, fontWeight: '700' }}>Delete</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  icon: { fontSize: 16, fontWeight: '800' },
  title: { flex: 1, fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  body: { paddingHorizontal: 16, paddingBottom: 14, gap: 10 },
  field: { gap: 2 },
  fieldLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  fieldValue: { fontSize: 18, fontWeight: '700', letterSpacing: -0.3 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  action: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 40,
    justifyContent: 'center',
  },
})
