import { forwardRef } from 'react'

export const Select = forwardRef(function Select(
  { className = '', error, id, children, value, ...props },
  ref,
) {
  const valueProps = value !== undefined ? { value: value ?? '' } : {}
  return (
    <select
      ref={ref}
      id={id}
      aria-invalid={error ? true : undefined}
      className={`lcm-field ${className}`}
      {...props}
      {...valueProps}
    >
      {children}
    </select>
  )
})
