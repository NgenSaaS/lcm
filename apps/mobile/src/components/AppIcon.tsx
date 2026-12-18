import React from 'react'
import FontAwesome from '@expo/vector-icons/FontAwesome'

/** Font Awesome 5 names that ship with Expo 57 `@expo/vector-icons`. */
export type AppIconName =
  | 'briefcase'
  | 'tag'
  | 'truck'
  | 'line-chart'
  | 'bar-chart'
  | 'user'
  | 'pencil'
  | 'trash'
  | 'plus'
  | 'filter'
  | 'calendar'
  | 'inbox'
  | 'exclamation-circle'
  | 'envelope'
  | 'ship'
  | 'users'
  | 'lock'
  | 'unlock-alt'
  | 'check'
  | 'chevron-right'
  | 'sign-out'
  | 'refresh'
  | 'building'
  | 'eye'
  | 'sliders'
  | 'ban'

export function AppIcon({
  name,
  size = 18,
  color,
}: {
  name: AppIconName
  size?: number
  color: string
}) {
  return (
    <FontAwesome
      name={name as React.ComponentProps<typeof FontAwesome>['name']}
      size={size}
      color={color}
    />
  )
}
