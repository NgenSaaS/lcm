import { motion, useReducedMotion } from 'framer-motion'

const VIEWPORT = { once: true, margin: '0px 0px -12%', amount: 0.35 }

const FADE_UP = {
  hidden: { opacity: 0, y: 72, scale: 0.96 },
  show: { opacity: 1, y: 0, scale: 1 },
}

const FADE = {
  hidden: { opacity: 0 },
  show: { opacity: 1 },
}

const STAGGER_CONTAINER = {
  hidden: {},
  show: {
    transition: { staggerChildren: 0.16, delayChildren: 0.12 },
  },
}

/**
 * Fexo-like scroll reveal — stronger slide/fade so motion is clearly visible.
 */
export function MarketingReveal({
  children,
  className = '',
  as = 'div',
  variant = 'fadeUp',
  delay = 0,
  ...rest
}) {
  const reduce = useReducedMotion()
  const MotionTag = motion[as] || motion.div
  const variants = variant === 'fade' ? FADE : FADE_UP

  if (reduce) {
    const Tag = as === 'ul' ? 'ul' : as === 'li' ? 'li' : 'div'
    return (
      <Tag className={className} {...rest}>
        {children}
      </Tag>
    )
  }

  return (
    <MotionTag
      className={className}
      variants={variants}
      initial="hidden"
      whileInView="show"
      viewport={VIEWPORT}
      transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1], delay }}
      {...rest}
    >
      {children}
    </MotionTag>
  )
}

/**
 * Parent for staggered children — wrap grid/list; children use MarketingRevealItem.
 */
export function MarketingRevealStagger({ children, className = '', as = 'div', ...rest }) {
  const reduce = useReducedMotion()
  const MotionTag = motion[as] || motion.div

  if (reduce) {
    const Tag = as === 'ul' ? 'ul' : as === 'ol' ? 'ol' : 'div'
    return (
      <Tag className={className} {...rest}>
        {children}
      </Tag>
    )
  }

  return (
    <MotionTag
      className={className}
      variants={STAGGER_CONTAINER}
      initial="hidden"
      whileInView="show"
      viewport={VIEWPORT}
      {...rest}
    >
      {children}
    </MotionTag>
  )
}

export function MarketingRevealItem({ children, className = '', as = 'div', ...rest }) {
  const reduce = useReducedMotion()
  const MotionTag = motion[as] || motion.div

  if (reduce) {
    const Tag = as === 'li' ? 'li' : 'div'
    return (
      <Tag className={className} {...rest}>
        {children}
      </Tag>
    )
  }

  return (
    <MotionTag
      className={className}
      variants={FADE_UP}
      transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
      {...rest}
    >
      {children}
    </MotionTag>
  )
}
