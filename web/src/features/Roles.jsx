import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { rolesModel } from './rolesModel.js';
import { Mark } from './Mark.jsx';
import { money } from '../format.js';
import { Press } from '../motion/Press.jsx';
import { SPRING_UI } from '../motion/tokens.js';

const ROW_QUERY = '(max-width: 1080px)';

function useRowTabs() {
  const [row, setRow] = useState(() => typeof matchMedia === 'function' && matchMedia(ROW_QUERY).matches);
  useEffect(() => {
    const query = matchMedia(ROW_QUERY);
    const update = () => setRow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return row;
}

export function Roles({ openInDashboard }) {
  const roles = useMemo(() => rolesModel(), []);
  const [active, setActive] = useState(roles[0].id);
  const tabs = useRef({});
  const row = useRowTabs();

  const onKeyDown = (event) => {
    const at = roles.findIndex((r) => r.id === active);
    const to = {
      ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: roles.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = roles[(to + roles.length) % roles.length].id;
    setActive(next);
    tabs.current[next].focus();
    tabs.current[next].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <div className="card roles">
      <div className="roles-tabs" role="tablist" aria-label="Business team" aria-orientation={row ? 'horizontal' : 'vertical'}>
        {roles.map((role) => (
          <button
            key={role.id}
            ref={(el) => { tabs.current[role.id] = el; }}
            type="button"
            role="tab"
            id={`role-tab-${role.id}`}
            aria-controls={`role-panel-${role.id}`}
            aria-selected={role.id === active}
            tabIndex={role.id === active ? 0 : -1}
            className="roles-tab"
            onClick={(event) => {
              setActive(role.id);
              event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }}
            onKeyDown={onKeyDown}
          >
            {role.id === active && <motion.span className="roles-pill" layoutId="roles-pill" transition={SPRING_UI} />}
            <span className="roles-name">{role.name}</span>
          </button>
        ))}
      </div>
      <div className="roles-panels">
        {roles.map((role) => (
          <div
            key={role.id}
            className={role.id === active ? 'roles-panel is-active' : 'roles-panel'}
            role="tabpanel"
            id={`role-panel-${role.id}`}
            aria-labelledby={`role-tab-${role.id}`}
            tabIndex={0}
            inert={role.id !== active}
          >
            <div className="roles-story">
              <p className="roles-source">{`Sample data, ${role.policyTitle}`}</p>
              <p className="roles-one">{role.sentenceLabel}</p>
              <blockquote className="roles-sentence">{role.sentence}</blockquote>
              <p className="roles-figure">{role.figure}</p>
              <p className="roles-caption">{role.caption}</p>
              {role.note && <p className="roles-note">{role.note}</p>}
              <Press className="button button-primary roles-open" onClick={() => openInDashboard({ policyId: role.policyId, requestId: role.requestId })}>
                Open in dashboard
              </Press>
            </div>
            <div className="roles-requests">
              <p className="roles-source">
                {role.listLabel}
              </p>
              {role.rows.length ? (
                <ul>
                  {role.rows.map((row_) => (
                    <li key={row_.id}>
                      <span className="roles-key">{row_.key}</span>
                      <span className="roles-summary">{row_.summary}</span>
                      <span className="roles-amount">{money(row_.amount)}</span>
                      <span className="roles-change">
                        <span className="roles-before">{row_.before}</span>
                        <span aria-hidden="true">→</span><span className="visually-hidden"> to </span>
                        <Mark kind={row_.kind} />
                        <strong>{row_.after}</strong>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">No request changes for this team.</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default Roles;
