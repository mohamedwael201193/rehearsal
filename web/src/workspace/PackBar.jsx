/* Multi-department Business Policy Pack switcher: Finance, RevOps, Operations, People Ops. */
export default function PackBar({ r }) {
  const packs = r.packs ?? [];
  if (!packs.length) return null;

  return (
    <div className="ws-packs" role="group" aria-label="Department policy pack" data-testid="pack-bar">
      {packs.map((pack) => {
        const on = pack.id === r.packId && (r.run?.mode === 'ledger' || r.run?.source === 'DEMO_LEDGER');
        return (
          <button
            key={pack.id}
            type="button"
            className={`ws-pack-btn${on ? ' is-active' : ''}`}
            aria-pressed={on}
            data-pack={pack.id}
            title={`${pack.shortName}, ${pack.department}`}
            onClick={() => r.selectPack(pack.id)}
          >
            <span className="ws-pack-name">{pack.shortName}</span>
            {on && <span className="ws-pack-dept">{pack.department}</span>}
          </button>
        );
      })}
    </div>
  );
}
