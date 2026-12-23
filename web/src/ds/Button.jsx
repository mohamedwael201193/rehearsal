import './ds.css';

/* variant: primary (cobalt) | dark | secondary | ghost | light (white, for dark grounds) | glass (outline, for dark grounds). size: md | sm | lg */
export function Button({ variant = 'secondary', size = 'md', href, className = '', children, ...rest }) {
  const cls = `ds-btn ds-btn-${variant} ds-btn-${size} ${className}`.trim();
  return href ? <a className={cls} href={href} {...rest}>{children}</a> : <button type="button" className={cls} {...rest}>{children}</button>;
}
