import { motion } from 'framer-motion';
import { PRESS_SCALE, SPRING_PRESS } from './tokens.js';

/* A button or link that gives a little when pressed. Other props are passed through. */
export function Press({ as = 'button', disabled, children, ...rest }) {
  const Tag = motion[as];
  const button = as === 'button';
  return (
    <Tag
      {...(button ? { type: 'button', disabled } : null)}
      whileTap={disabled ? undefined : { scale: PRESS_SCALE }}
      transition={SPRING_PRESS}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export default Press;
