/**
 * Full-width grid row for quotation / invoice line items.
 * @param {{ children: import('react').ReactNode, className?: string }} props
 */
export function DocumentLineItemsRow({ children, className = '' }) {
  return <div className={`doc-line-items-row ${className}`.trim()}>{children}</div>
}

/** @param {{ children: import('react').ReactNode, className?: string }} props */
export function DocumentLineItemField({ children, className = '' }) {
  return <div className={`doc-line-items-row__field ${className}`.trim()}>{children}</div>
}

/** Aligns remove icon with sibling input controls. @param {{ children: import('react').ReactNode }} props */
export function DocumentLineItemRemove({ children }) {
  return <div className="doc-line-items-row__remove">{children}</div>
}
