import React, { useRef } from 'react'
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { RecordCard } from './RecordCard'

type Field = { label?: string; value: string }

type Props = {
  icon?: string
  title: string
  fields: Field[]
  onEdit?: () => void
  onDelete?: () => void
  index?: number
  readOnly?: boolean
}

const ACTION_W = 76
const THRESHOLD = 56

/**
 * Contextual swipes (§4.2):
 * RTL → red trash · LTR → blue pencil
 */
export function SwipeableRecordCard({
  icon,
  title,
  fields,
  onEdit,
  onDelete,
  index,
  readOnly,
}: Props) {
  const { tokens } = useTheme()
  const tx = useRef(new Animated.Value(0)).current

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        !readOnly && Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: (_, g) => {
        const max = ACTION_W + 8
        let x = g.dx
        if (!onDelete && x < 0) x = 0
        if (!onEdit && x > 0) x = 0
        x = Math.max(-max, Math.min(max, x))
        tx.setValue(x)
      },
      onPanResponderRelease: (_, g) => {
        if (g.dx <= -THRESHOLD && onDelete) {
          Animated.timing(tx, { toValue: -ACTION_W, duration: 160, useNativeDriver: true }).start()
          return
        }
        if (g.dx >= THRESHOLD && onEdit) {
          Animated.timing(tx, { toValue: ACTION_W, duration: 160, useNativeDriver: true }).start()
          return
        }
        Animated.spring(tx, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start()
      },
    }),
  ).current

  if (readOnly) {
    return (
      <RecordCard
        icon={icon}
        title={title}
        fields={fields}
        index={index}
        readOnly
      />
    )
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.actions}>
        <View style={[styles.actionBtn, styles.left, { backgroundColor: tokens.editAction }]}>
          <Text
            style={styles.actionGlyph}
            onPress={() => {
              onEdit?.()
              Animated.spring(tx, { toValue: 0, useNativeDriver: true }).start()
            }}
          >
            ✎
          </Text>
        </View>
        <View style={[styles.actionBtn, styles.right, { backgroundColor: tokens.danger }]}>
          <Text
            style={styles.actionGlyph}
            onPress={() => {
              onDelete?.()
              Animated.spring(tx, { toValue: 0, useNativeDriver: true }).start()
            }}
          >
            🗑
          </Text>
        </View>
      </View>
      <Animated.View style={{ transform: [{ translateX: tx }] }} {...pan.panHandlers}>
        <RecordCard
          icon={icon}
          title={title}
          fields={fields}
          onEdit={onEdit}
          onDelete={onDelete}
          index={index}
        />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'relative', overflow: 'hidden' },
  actions: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'stretch',
  },
  actionBtn: {
    width: ACTION_W,
    alignItems: 'center',
    justifyContent: 'center',
  },
  left: { alignSelf: 'stretch' },
  right: { marginLeft: 'auto', alignSelf: 'stretch' },
  actionGlyph: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '700',
    padding: 12,
  },
})
