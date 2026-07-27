import { forwardRef } from 'react'

export const Textarea = forwardRef(function Textarea(
  { className = '', error, id, rows = 4, value, ...props },
  ref,
) {
  const valueProps = value !== undefined ? { value: value ?? '' } : {}
  return (
    <textarea
      ref={ref}
      id={id}
      rows={rows}
      aria-invalid={error ? true : undefined}
      className={`lcm-field ${className}`}
      {...props}
      {...valueProps}
    />
  )
})
