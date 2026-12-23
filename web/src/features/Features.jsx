import { useMemo } from 'react';
import { Reveal } from '../motion/Reveal.jsx';
import { compilerDiagram, audienceDiagram, flaggedSentence } from './diagramModel.js';
import { CompilerDiagram } from './CompilerDiagram.jsx';
import { AudienceDiagram } from './AudienceDiagram.jsx';
import { RuntimeDiagram } from './RuntimeDiagram.jsx';
import { GateDiagram } from './GateDiagram.jsx';
import { Roles } from './Roles.jsx';
import { useDraw } from './useDraw.js';
import proof from '../proof.json';
import './features.css';

function BentoCard({ area, title, body, index, draw, children }) {
  return (
    <Reveal as="div" className={`bento-cell bento-${area}`} index={index}>
      <article
        ref={draw.ref}
        className="card bento-card"
        tabIndex={0}
        aria-labelledby={`bento-${area}-title`}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse') draw.replay(); }}
        onFocus={draw.replay}
      >
        <h3 className="type-panel" id={`bento-${area}-title`}>{title}</h3>
        <p className="bento-body">{body}</p>
        <div className="bento-art">{children}</div>
      </article>
    </Reveal>
  );
}

export default function Features({ r, openInDashboard }) {
  const compiler = useMemo(() => compilerDiagram(r.ast, r.result, r.firstReview), [r.ast, r.result, r.firstReview]);
  const audience = useMemo(() => audienceDiagram(r.result.audienceGap), [r.result]);
  const compilerDraw = useDraw();
  const audienceDraw = useDraw();
  const runtimeDraw = useDraw();
  const gateDraw = useDraw();

  return (
    <>
      <section className="section features" aria-labelledby="bento-title">
        <div className="wrap">
          <h2 className="type-section" id="bento-title">Built to be checked, not trusted.</h2>
          <div className="bento">
            <BentoCard
              area="compiler" index={0} draw={compilerDraw}
              title="Every word is read, or flagged"
              body="A sentence becomes a rule only from its exact words. What cannot be read is reported, never guessed."
            >
              <CompilerDiagram model={compiler} flagged={flaggedSentence(r.ast)} draw={compilerDraw} />
            </BentoCard>
            <BentoCard
              area="audience" index={1} draw={audienceDraw}
              title="See who the announcement misses"
              body="Everyone who asked for or approved a changed request, set against the team you plan to tell."
            >
              <AudienceDiagram model={audience} draw={audienceDraw} />
            </BentoCard>
            <BentoCard
              area="runtime" index={2} draw={runtimeDraw}
              title="It stays inside Atlassian"
              body={proof.externalHosts === 0
                ? 'The app is built on Atlassian Forge. Its manifest declares no external host.'
                : 'The app is built on Atlassian Forge. Its manifest lists the external hosts it may call.'}
            >
              <RuntimeDiagram hosts={proof.externalHosts} draw={runtimeDraw} />
            </BentoCard>
            <BentoCard
              area="gate" index={3} draw={gateDraw}
              title="An approval that holds only for what was approved"
              body={`In Jira, an approver signs one request at one amount under one rule. The workflow gate checks that signature and blocks anything it cannot check. ${proof.attacks.blocked} of ${proof.attacks.total} scripted attacks were blocked.`}
            >
              <GateDiagram draw={gateDraw} />
            </BentoCard>
          </div>
        </div>
      </section>
      <section className="features-roles" aria-labelledby="roles-title">
        <div className="wrap">
          <h2 className="type-section" id="roles-title">Built for every business team.</h2>
          <Roles openInDashboard={openInDashboard} />
        </div>
      </section>
    </>
  );
}
