import React from 'react'
import { Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { AppIcon, AppIconName } from './AppIcon'

type Field = { label?: string; value: string }

type Props = {
  icon?: AppIconName
  badge?: string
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
  badge,
  title,
  fields,
  onEdit,
  onDelete,
  footer,
  style,
  readOnly,
}: Props) {
  const { tokens } = useTheme()
  const shown = fields.slice(0, 3)

  return (
    <View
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
      <View style={[styles.accent, { backgroundColor: tokens.primary }]} />
      <View style={styles.header}>
        {icon ? <AppIcon name={icon} size={16} color={tokens.secondary} /> : null}
        {badge ? (
          <Text style={[styles.badge, { color: tokens.secondary }]}>{badge}</Text>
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
              style={[styles.action, { backgroundColor: tokens.primarySoft }]}
              accessibilityRole="button"
              accessibilityLabel="Edit"
            >
              <AppIcon name="pencil" size={14} color={tokens.primary} />
              <Text style={{ color: tokens.primary, fontWeight: '700' }}>Edit</Text>
            </Pressable>
          ) : null}
          {!readOnly && onDelete ? (
            <Pressable
              onPress={onDelete}
              style={[styles.action, { borderColor: tokens.danger, borderWidth: 1 }]}
              accessibilityRole="button"
              accessibilityLabel="Delete"
            >
              <AppIcon name="trash" size={14} color={tokens.danger} />
              <Text style={{ color: tokens.danger, fontWeight: '700' }}>Delete</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  accent: { height: 2, width: '100%' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  badge: { fontSize: 13, fontWeight: '800' },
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
  },
})
