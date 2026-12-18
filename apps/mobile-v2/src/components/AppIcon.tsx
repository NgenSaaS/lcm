import React from 'react'
import FontAwesome from '@expo/vector-icons/FontAwesome'

export type AppIconName =
  | 'briefcase'
  | 'tag'
  | 'truck'
  | 'user'
  | 'users'
  | 'pencil'
  | 'trash'
  | 'plus'
  | 'filter'
  | 'inbox'
  | 'exclamation-circle'
  | 'envelope'
  | 'ship'
  | 'lock'
  | 'unlock-alt'
  | 'check'
  | 'chevron-right'
  | 'sign-out'
  | 'refresh'
  | 'building'
  | 'file-text-o'
  | 'file-text'
  | 'map-marker'
  | 'sliders'
  | 'ban'
  | 'home'
  | 'folder-open'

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
