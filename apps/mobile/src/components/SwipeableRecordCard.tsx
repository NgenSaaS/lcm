import React, { useRef } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { Swipeable } from 'react-native-gesture-handler'
import { useTheme } from '../theme/ThemeProvider'
import { AppIcon } from './AppIcon'
import { RecordCard } from './RecordCard'
import type { AppIconName } from './AppIcon'

type Field = { label?: string; value: string }

type Props = {
  icon?: AppIconName
  badge?: string
  title: string
  fields: Field[]
  onEdit?: () => void
  onDelete?: () => void
  index?: number
  readOnly?: boolean
  viewOnlyHint?: string
}

const ACTION_W = 76

/**
 * Contextual swipes (§4.2):
 * RTL → red trash · LTR → blue pencil
 */
export function SwipeableRecordCard({
  icon,
  badge,
  title,
  fields,
  onEdit,
  onDelete,
  index,
  readOnly,
  viewOnlyHint,
}: Props) {
  const { tokens } = useTheme()
  const swipeRef = useRef<Swipeable>(null)

  if (readOnly) {
    return (
      <RecordCard
        icon={icon}
        badge={badge}
        title={title}
        fields={fields}
        index={index}
        readOnly
        footer={
          viewOnlyHint ? (
            <Text style={{ color: tokens.textMuted, fontSize: 12, fontWeight: '600' }}>
              {viewOnlyHint}
            </Text>
          ) : undefined
        }
      />
    )
  }

  const left = () =>
    onEdit ? (
      <Pressable
        onPress={() => {
          onEdit()
          swipeRef.current?.close()
        }}
        style={[styles.actionBtn, { backgroundColor: tokens.editAction }]}
        accessibilityRole="button"
        accessibilityLabel="Edit"
      >
        <AppIcon name="pencil" size={20} color="#fff" />
      </Pressable>
    ) : null

  const right = () =>
    onDelete ? (
      <Pressable
        onPress={() => {
          onDelete()
          swipeRef.current?.close()
        }}
        style={[styles.actionBtn, { backgroundColor: tokens.danger }]}
        accessibilityRole="button"
        accessibilityLabel="Delete"
      >
        <AppIcon name="trash" size={20} color="#fff" />
      </Pressable>
    ) : null

  return (
    <Swipeable
      ref={swipeRef}
      renderLeftActions={onEdit ? left : undefined}
      renderRightActions={onDelete ? right : undefined}
      overshootLeft={false}
      overshootRight={false}
      friction={2}
    >
      <RecordCard
        icon={icon}
        badge={badge}
        title={title}
        fields={fields}
        onEdit={onEdit}
        onDelete={onDelete}
        index={index}
      />
    </Swipeable>
  )
}

const styles = StyleSheet.create({
  actionBtn: {
    width: ACTION_W,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
