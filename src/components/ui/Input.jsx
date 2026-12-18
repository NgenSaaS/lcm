import { forwardRef } from 'react'

export const Input = forwardRef(function Input(
  { className = '', error, id, value, ...props },
  ref,
) {
  // Controlled callers often pass `null` from the API; React wants '' instead.
  const valueProps = value !== undefined ? { value: value ?? '' } : {}
  return (
    <input
      ref={ref}
      id={id}
      aria-invalid={error ? true : undefined}
      className={`lcm-field ${className}`}
      {...props}
      {...valueProps}
    />
  )
})
