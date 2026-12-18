import React from 'react'
import { Pressable, Text, View } from 'react-native'
import { QuoteItem, emptyQuoteItem } from '../domain/quotation'
import { useTheme } from '../theme/ThemeProvider'
import { FormInput, FormLabel } from './FormControls'

export function DocLineEditor({
  items,
  onChange,
}: {
  items: QuoteItem[]
  onChange: (next: QuoteItem[]) => void
}) {
  const { tokens } = useTheme()
  return (
    <View>
      <FormLabel>LINE ITEMS</FormLabel>
      {items.map((it, idx) => (
        <View
          key={`${idx}-${it.name}`}
          style={{ borderWidth: 1, borderColor: tokens.border, padding: 10, marginTop: 8 }}
        >
          <FormInput
            value={it.name}
            onChangeText={(name) => {
              const next = [...items]
              next[idx] = { ...next[idx], name }
              onChange(next)
            }}
            placeholder="Item name"
          />
          {it.priceOptionLabel ? (
            <Text style={{ color: tokens.textMuted, fontSize: 12, marginTop: 6 }}>{it.priceOptionLabel}</Text>
          ) : null}
          <FormInput
            value={String(it.quantity)}
            onChangeText={(quantity) => {
              const next = [...items]
              next[idx] = { ...next[idx], quantity: Number(quantity) || 0 }
              onChange(next)
            }}
            keyboardType="decimal-pad"
            placeholder="Qty"
            style={{ marginTop: 8 }}
          />
          <FormInput
            value={String(it.price)}
            onChangeText={(price) => {
              const next = [...items]
              next[idx] = { ...next[idx], price: Number(price) || 0 }
              onChange(next)
            }}
            keyboardType="decimal-pad"
            placeholder="Price"
            style={{ marginTop: 8 }}
          />
          <FormInput
            value={String(it.taxPercent)}
            onChangeText={(taxPercent) => {
              const next = [...items]
              next[idx] = { ...next[idx], taxPercent: Number(taxPercent) || 0 }
              onChange(next)
            }}
            keyboardType="decimal-pad"
            placeholder="Tax %"
            style={{ marginTop: 8 }}
          />
          {items.length > 1 ? (
            <Pressable
              onPress={() => onChange(items.filter((_, i) => i !== idx))}
              style={{ minHeight: 40, justifyContent: 'center' }}
            >
              <Text style={{ color: tokens.danger, fontWeight: '700' }}>Remove item</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
      <Pressable
        onPress={() => onChange([...items, emptyQuoteItem()])}
        style={{ minHeight: 44, justifyContent: 'center' }}
      >
        <Text style={{ color: tokens.primary, fontWeight: '700' }}>Add item</Text>
      </Pressable>
    </View>
  )
}
