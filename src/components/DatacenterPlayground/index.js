import {useEffect, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import Translate, {translate} from '@docusaurus/Translate';
import {defaultExamples, HighlightedSql, ResultCard} from '../CamusPlayground';
import {MAX, MIN, nodeName, recommendation} from './model';
import useCluster from './useCluster';
import styles from './styles.module.css';

export default function DatacenterPlayground() {
  const lab = useCluster(true);
  const highlightRef = useRef(null);
  const editorRef = useRef(null);
  useEffect(() => {
    if (highlightRef.current && editorRef.current) {
      highlightRef.current.style.transform = `translate(${-editorRef.current.scrollLeft}px, ${-editorRef.current.scrollTop}px)`;
    }
  }, [lab.sql]);
  const starting = !['ready', 'error'].includes(lab.startup);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  useEffect(() => {
    if (lab.startup !== 'ready' || noticeDismissed) return;
    const timer = setTimeout(() => setNoticeDismissed(true), 5000);
    return () => clearTimeout(timer);
  }, [lab.startup, noticeDismissed]);
  const {cluster, busy, auto, setAuto, traffic, setTraffic} = lab;
  const [selected, setSelected] = useState(0);
  const [rotation, setRotation] = useState(-30);
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState(null);
  const [layer, setLayer] = useState('traffic');
  const [motionPaused, setMotionPaused] = useState(false);
  const nodes = cluster?.nodes ?? [];
  const count = nodes.length;
  const failed = nodes.filter((n) => !n.running).map((n) => n.index);
  const inspect = Math.max(0, Math.min(selected, count - 1));
  const node = nodes[inspect];
  const selectedDown = !!node && !node.running;
  const selectedRestarting = selectedDown && lab.joiningNode === inspect;
  const alternative = nodes.find((n) => n.running && n.role === 'Voter');
  const partitions = (cluster?.partitions ?? [])
    .filter((p) => p.state !== 'Removed')
    .map((p) => {
      const leaders = nodes.filter((n) => n.running && n.leads.includes(p.id));
      return {
        ...p,
        replicaDetails: p.replicas,
        replicas: p.replicas.map((r) => r.index),
        leader: leaders.length === 1 ? leaders[0].index : null,
      };
    });
  const unavailable = partitions.filter((p) => p.leader === null).length;
  const online = nodes.filter((n) => n.running && n.role === 'Voter').length;
  const hosted = partitions.filter((p) => node?.hosts.includes(p.id));
  const desired = auto
    ? recommendation(count, traffic)
    : !cluster && busy
      ? MIN
      : count;
  const slots = Array.from({length: MAX}, (_, id) => ({
    id,
    x: 90 + (id % 3) * 150,
    // Fill the front row first; capacity expands toward the back.
    y: 390 - Math.floor(id / 3) * 150,
  }));
  const status = !cluster
    ? busy
      ? translate({id: 'playground.datacenter.status.startingServers', message: 'Starting servers…'})
      : translate({id: 'playground.datacenter.status.serversOffline', message: 'Servers offline'})
    : busy
      ? translate({id: 'playground.datacenter.status.operationInProgress', message: 'Server operation in progress'})
      : unavailable
        ? translate({id: 'playground.datacenter.status.converging', message: 'Election / placement converging'})
        : failed.length
          ? translate({id: 'playground.datacenter.status.degraded', message: 'Degraded · awaiting recovery'})
          : translate({id: 'playground.datacenter.status.online', message: 'Cluster online'});
  // The role keys stay in English: they are also data-role values for the CSS.
  const bladeStates = {
    leader: translate({id: 'playground.datacenter.blade.leader', message: 'leader'}),
    follower: translate({id: 'playground.datacenter.blade.follower', message: 'follower'}),
    offline: translate({id: 'playground.datacenter.blade.offline', message: 'offline'}),
    absent: translate({id: 'playground.datacenter.blade.absent', message: 'not hosted'}),
  };
  const startupSteps = [
    translate({id: 'playground.datacenter.startup.loadEngine', message: 'Load engine'}),
    translate({id: 'playground.datacenter.startup.startServers', message: 'Start servers'}),
    translate({id: 'playground.datacenter.startup.loadSampleData', message: 'Load sample data'}),
  ];
  const canResize = !!cluster && !busy && online === count;
  const resizeBlockedByRecovery = !!cluster && !starting && online < count;
  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <div>
          <span className={styles.brand}>
            CAMUSDB <span>/</span> PLAYGROUND
          </span>
          <h1>
            <Translate id="playground.datacenter.header.title">A distributed database you can play with</Translate>
          </h1>
        </div>
        <Link to="/docs/browser-playground">
          <Translate id="playground.datacenter.header.guideLink">Playground guide ↗</Translate>
        </Link>
      </header>
          <div className={styles.caption}>
            <span className={styles.badge}>
              <Translate id="playground.datacenter.caption.badge">REAL CAMUSDB via WASM</Translate>
            </span>{' '}
            <Translate
              id="playground.datacenter.caption.text"
              values={{
                link: (
                  <Link to="/docs/browser-playground#data-center">
                    <Translate id="playground.datacenter.caption.howItWorks">How it works ↗</Translate>
                  </Link>
                ),
              }}
            >
              {'Live membership, placement, and elections · in-memory servers in this tab {link}'}
            </Translate>
          </div>
          {!noticeDismissed && <section className={`${styles.sessionStatus} ${starting ? styles.sessionStarting : ''}`} aria-label={translate({id: 'playground.datacenter.session.ariaLabel', message: 'Cluster session status'})}>
            <div className={styles.sessionHeading} role="status">
              <span className={busy ? styles.spinner : styles.statusMark} aria-hidden="true">{busy ? '' : lab.error ? '!' : '✓'}</span>
              <div>
                <strong>{starting
                  ? translate({id: 'playground.datacenter.session.preparing', message: 'Preparing your cluster'})
                  : lab.startup === 'error'
                    ? translate({id: 'playground.datacenter.session.startupFailed', message: 'Cluster startup failed'})
                    : busy
                      ? translate({id: 'playground.datacenter.session.working', message: 'Working…'})
                      : lab.error
                        ? translate({id: 'playground.datacenter.session.operationFailed', message: 'Operation failed'})
                        : translate({id: 'playground.datacenter.session.ready', message: 'Cluster ready'})}</strong>
                <p>{starting || busy ? lab.message : lab.error || translate({id: 'playground.datacenter.session.serversOnline', message: '{count} servers online · SQL is ready to run'}, {count: online})}</p>
              </div>
              {lab.startup === 'error'
                ? <button disabled={busy} onClick={lab.start}><Translate id="playground.datacenter.retryStartup">Retry startup</Translate></button>
                : <span className={styles.sessionHint}>{starting
                  ? translate({id: 'playground.datacenter.session.hintStarting', message: 'You can edit SQL and explore examples while you wait.'})
                  : translate({id: 'playground.datacenter.session.hintReady', message: 'Select a server to choose your query coordinator.'})}</span>}
            </div>
            {starting && <ol className={styles.startupSteps} aria-label={translate({id: 'playground.datacenter.startup.ariaLabel', message: 'Startup progress'})}>
              {['loading', 'starting', 'seeding'].map((step, i) => {
                const current = ['loading', 'starting', 'seeding'].indexOf(lab.startup);
                return <li key={step} aria-current={current === i ? 'step' : undefined} data-complete={current > i}>
                  <span>{current > i ? '✓' : i + 1}</span>
                  {startupSteps[i]}
                  {step === 'loading' && current === 0 && lab.download && <small>{translate({id: 'playground.datacenter.startup.files', message: '{loaded}/{total} files'}, {loaded: lab.download.loaded, total: lab.download.total})}</small>}
                </li>;
              })}
            </ol>}
          </section>}
          <div className={styles.workspace}>
          <section className={styles.console} aria-label={translate({id: 'playground.datacenter.console.ariaLabel', message: 'Data center SQL'})}>
            <div className={styles.panelTitle}>
              <div><h2><Translate id="playground.datacenter.console.title">SQL console</Translate></h2><span className={styles.note}>playground / {nodeName(inspect)}</span></div>
              <button
                className={styles.primaryAction}
                disabled={busy || lab.startup !== 'ready' || !node?.running || !lab.sql.trim()}
                aria-describedby={selectedDown ? 'console-server-notice' : undefined}
                onClick={() => lab.query(inspect)}
              >
                {starting
                  ? translate({id: 'playground.datacenter.run.startingCluster', message: 'Starting cluster…'})
                  : selectedRestarting
                    ? translate({id: 'playground.datacenter.run.restarting', message: 'Restarting…'})
                    : selectedDown
                      ? translate({id: 'playground.datacenter.run.serverDown', message: 'Server down'})
                      : translate({id: 'playground.datacenter.run.runQuery', message: 'Run query'})}
              </button>
            </div>
            {selectedDown && <div id="console-server-notice" className={styles.serverNotice} role="status">
              {selectedRestarting
                ? <p><strong>{translate({id: 'playground.datacenter.notice.restarting', message: '{node} is restarting.'}, {node: nodeName(inspect)})}</strong>{' '}<Translate id="playground.datacenter.notice.restartingDetail">You can run queries on it after it rejoins the cluster.</Translate></p>
                : <>
                  <p><strong>{translate({id: 'playground.datacenter.notice.down', message: '{node} is down, so it cannot run queries.'}, {node: nodeName(inspect)})}</strong>{' '}<Translate id="playground.datacenter.notice.downDetail">Use a running server, or restart this one.</Translate></p>
                  <div>
                    {alternative && <button onClick={() => setSelected(alternative.index)}>{translate({id: 'playground.datacenter.notice.useServer', message: 'Use {node}'}, {node: nodeName(alternative.index)})}</button>}
                    <button disabled={busy} onClick={() => lab.fault(inspect)}>{translate({id: 'playground.datacenter.notice.restartServer', message: 'Restart {node}'}, {node: nodeName(inspect)})}</button>
                  </div>
                </>}
            </div>}
            <div className={styles.examples}>
              <span><Translate id="playground.datacenter.examples.label">SQL examples</Translate></span>
              {defaultExamples.map((example) => (
                <button key={example.label} aria-pressed={lab.sql === example.sql} onClick={() => lab.setSql(example.sql)}>{example.label}</button>
              ))}
              <button onClick={() => lab.setSql("CREATE TABLE quick_notes (id INT64 PRIMARY KEY, message STRING);\nINSERT INTO quick_notes (id, message) VALUES (1, 'Hello, CamusDB!');\nSELECT * FROM quick_notes;")}><Translate id="playground.datacenter.examples.createTable">Create a table</Translate></button>
              <button onClick={() => lab.setSql('SELECT * FROM quick_notes;')}><Translate id="playground.datacenter.examples.readRows">Read rows</Translate></button>
            </div>
            <p className={styles.note}><Translate id="playground.datacenter.examples.sampleLibrary">Sample library: 15 books · 7 authors. Choose an example, then run it.</Translate></p>
            <div className={styles.sqlEditor}>
            <HighlightedSql code={lab.sql} highlightRef={highlightRef} light />
            <textarea
              className={styles.sql}
              ref={editorRef}
              aria-label={translate({id: 'playground.datacenter.console.ariaLabel', message: 'Data center SQL'})}
              value={lab.sql}
              onChange={(e) => lab.setSql(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  if (!busy && lab.startup === 'ready' && node?.running && lab.sql.trim()) lab.query(inspect);
                }
              }}
              onScroll={(e) => {
                if (highlightRef.current) highlightRef.current.style.transform = `translate(${-e.currentTarget.scrollLeft}px, ${-e.currentTarget.scrollTop}px)`;
              }}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
            </div>
            <p className={styles.note}>
              <Translate id="playground.datacenter.console.shortcut">Cmd/Ctrl + Enter to run · Select a server to route your query.</Translate>
            </p>
            <div className={styles.queryResults} role="region" aria-label={translate({id: 'playground.datacenter.results.ariaLabel', message: 'Query results'})}>
              {!lab.results.length && <div className={styles.empty}><strong>{starting
                ? translate({id: 'playground.datacenter.results.gettingReady', message: 'Getting ready to run your SQL…'})
                : translate({id: 'playground.datacenter.results.emptyTitle', message: 'Your results appear here'})}</strong><p>{starting
                ? translate({id: 'playground.datacenter.results.emptyStarting', message: 'Choose an example now. Run query will activate when startup completes.'})
                : translate({id: 'playground.datacenter.results.emptyReady', message: 'Run SQL, change the cluster, and see what happens.'})}</p></div>}
              {lab.results.map((outcome, i) => (
                <div key={i} className={styles.queryResponse}>
                  <div className={styles.responseSource}>
                    <strong>{translate({id: 'playground.datacenter.results.servedBy', message: 'Served by {node}'}, {node: nodeName(outcome.servedBy)})}</strong>
                    <span><Translate id="playground.datacenter.results.coordinator">Query coordinator</Translate></span>
                  </div>
                  <ResultCard outcome={outcome} />
                </div>
              ))}
            </div>
          </section>

            <section className={styles.scenePanel} aria-label={translate({id: 'playground.datacenter.scene.ariaLabel', message: 'Data center'})}>
              <div className={styles.sceneTop}>
                <span className={unavailable ? styles.danger : styles.healthy}>
                  ● {status}
                </span>
                <span>
                  RF 3 <b> / </b> {translate({id: 'playground.datacenter.scene.dataPartitions', message: '{count} DATA PARTITIONS'}, {count: partitions.length})}
                </span>
              </div>
              <div className={styles.stats}>
                <div>
                  <small><Translate id="playground.datacenter.stats.voters">VOTERS</Translate></small>
                  <strong>
                    {online}
                    <span> / {count}</span>
                  </strong>
                </div>
                <div>
                  <small><Translate id="playground.datacenter.stats.rosterVersion">ROSTER VERSION</Translate></small>
                  <strong>{cluster?.membershipVersion ?? '—'}</strong>
                </div>
                <div>
                  <small><Translate id="playground.datacenter.stats.partitionsWithLeader">PARTITIONS WITH A LEADER</Translate></small>
                  <strong>
                    {partitions.length - unavailable}
                    <span> / {partitions.length}</span>
                  </strong>
                </div>
                <div>
                  <small><Translate id="playground.datacenter.stats.desiredSize">DESIRED SIZE</Translate></small>
                  <strong>
                    {desired}
                    <span>{' '}<Translate id="playground.datacenter.stats.nodes">nodes</Translate></span>
                  </strong>
                </div>
              </div>
              <div
                className={styles.scene}
                data-motion-paused={motionPaused}
                aria-label={translate({id: 'playground.datacenter.scene.racksAriaLabel', message: 'Interactive 3D server racks'})}
                onPointerDown={(e) => {
                  if (e.target.closest('button')) return;
                  setDrag({x: e.clientX, rotation});
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (drag) setRotation(Math.max(-75, Math.min(30, drag.rotation + (e.clientX - drag.x) / 4)));
                }}
                onPointerUp={() => setDrag(null)}
                onPointerCancel={() => setDrag(null)}
                style={{'--orbit': `${rotation}deg`, '--counter-orbit': `${-rotation}deg`, '--zoom': zoom}}
              >
                <div className={styles.world}>
                  <div className={styles.floor} />
                  <svg className={styles.connections} viewBox="0 0 540 540" aria-hidden="true">
                    {slots.filter((p) => p.id < count).flatMap((p) =>
                      layer === 'traffic' ? [
                        <path key={p.id} d={`M270 20 Q${p.x} 20 ${p.x + 30} ${p.y + 30}`} className={!failed.includes(p.id) ? styles.flow : undefined} />,
                      ] : slots.filter((q) => q.id > p.id && q.id < count && partitions.some((part) => part.replicas.includes(p.id) && part.replicas.includes(q.id))).map((q) =>
                        <path key={`${p.id}-${q.id}`} d={`M${p.x + 30} ${p.y + 30} L${q.x + 30} ${q.y + 30}`} className={!failed.includes(p.id) && !failed.includes(q.id) ? styles.flow : undefined} />
                      )
                    )}
                  </svg>
                  {slots.map((p) => {
                    const joining = lab.joiningNode === p.id || (nodes[p.id]?.running && nodes[p.id]?.role !== 'Voter');
                    const preparing = starting && p.id < MIN;
                    const visible = preparing || joining || p.id < count;
                    const down = failed.includes(p.id) && !joining;
                    return <div key={p.id} className={styles.serverPosition} style={{left: p.x, top: p.y, '--bounce-delay': `${-p.id * 230}ms`}}>
                      {visible ? <>
                        {(joining || preparing) && <span className={styles.startingPad} aria-hidden="true" />}
                        <button
                          className={`${styles.server} ${inspect === p.id && !preparing ? styles.selectedServer : ''} ${down ? styles.failedServer : ''} ${joining ? styles.joiningServer : ''} ${preparing ? styles.preparingServer : ''} ${joining || preparing ? styles.startingServer : ''}`}
                          data-preparing={preparing || undefined}
                          style={{'--reveal-delay': `${p.id * 70}ms`}}
                          data-joining={joining || undefined}
                          aria-label={joining
                            ? translate({id: 'playground.datacenter.server.joiningAriaLabel', message: '{node} joining cluster'}, {node: nodeName(p.id)})
                            : translate({id: 'playground.datacenter.server.inspectAriaLabel', message: 'Inspect {node}'}, {node: nodeName(p.id)})}
                          aria-pressed={inspect === p.id}
                          disabled={!cluster || joining || preparing}
                          onClick={() => setSelected(p.id)}
                        >
                          <span className={styles.serverTop}><span>{preparing
                            ? translate({id: 'playground.datacenter.server.topPreparing', message: 'PREPARING'})
                            : down
                              ? translate({id: 'playground.datacenter.server.topDown', message: 'DOWN'})
                              : joining
                                ? translate({id: 'playground.datacenter.server.topJoining', message: 'JOINING'})
                                : inspect === p.id
                                  ? translate({id: 'playground.datacenter.server.topSelected', message: 'SELECTED'})
                                  : 'CAMUS'}</span></span>
                          <span className={styles.serverSide} />
                          <span className={styles.serverBack} />
                          <span className={styles.serverLeft} />
                          <span className={styles.serverFront}>
                            <span className={styles.serverName}>{nodeName(p.id)}</span>
                            {(partitions.length ? partitions : Array.from({length: 8}, (_, id) => ({id, replicas: [], leader: null}))).map((part) => {
                              const role = preparing ? 'absent' : down ? 'offline' : part.leader === p.id ? 'leader' : part.replicas.includes(p.id) ? 'follower' : 'absent';
                              const label = translate({id: 'playground.datacenter.blade.label', message: 'P{partition}: {state}'}, {partition: part.id, state: bladeStates[role]});
                              return <span className={styles.drive} data-role={role} key={part.id} title={label} aria-label={label}><i /><span>P{part.id}</span><b>{role === 'leader' ? 'L' : role === 'follower' ? 'F' : '–'}</b></span>;
                            })}
                          </span>
                        </button>
                        {down && <div className={styles.fire} role="img" aria-label={translate({id: 'playground.datacenter.server.downAriaLabel', message: '{node} is down'}, {node: nodeName(p.id)})}>
                          <span className={styles.firePlume} aria-hidden="true">
                            {Array.from({length: 5}, (_, flame) => <i className={styles.flame} key={`flame-${flame}`} style={{'--offset': `${(flame - 2) * 7}px`, '--height': `${[24, 37, 46, 31, 22][flame]}px`, '--delay': `${-flame * .17}s`, '--duration': `${.32 + (flame % 3) * .13}s`}} />)}
                            {Array.from({length: 9}, (_, spark) => <i className={styles.ember} key={`ember-${spark}`} style={{'--offset': `${(spark * 7) % 30 - 15}px`, '--drift': `${(spark % 3 - 1) * 12}px`, '--delay': `${-spark * .23}s`, '--duration': `${1 + (spark % 4) * .23}s`}} />)}
                          </span>
                        </div>}
                      </> : <div className={styles.expansion}>0{p.id + 1}</div>}
                    </div>;
                  })}
                </div>
              </div>
              <div className={styles.bladeLegend} aria-label={translate({id: 'playground.datacenter.legend.ariaLabel', message: 'Partition blade colors'})}>
                <span><i data-role="leader" /> <Translate id="playground.datacenter.legend.leader">Leader · L</Translate></span>
                <span><i data-role="follower" /> <Translate id="playground.datacenter.legend.follower">Follower · F</Translate></span>
                <span><i data-role="absent" /> <Translate id="playground.datacenter.legend.absent">Not hosted · –</Translate></span>
                <span><i data-role="offline" /> <Translate id="playground.datacenter.legend.offline">Down</Translate></span>
              </div>
              {lab.joiningNode !== null && <p className={styles.joiningNotice} role="status"><span className={styles.spinner} aria-hidden="true" />{translate({id: 'playground.datacenter.scene.joiningNotice', message: '{node} is joining · catching up before becoming available'}, {node: nodeName(lab.joiningNode)})}</p>}
              <div className={styles.selectedNode} aria-live="polite">
                <strong>{nodeName(inspect)}</strong>
                <span>{!cluster
                  ? translate({id: 'playground.datacenter.selected.starting', message: 'Starting…'})
                  : failed.includes(inspect)
                    ? translate({id: 'playground.datacenter.selected.unreachable', message: 'Unreachable'})
                    : node?.role !== 'Voter'
                      ? translate({id: 'playground.datacenter.selected.joining', message: 'Joining…'})
                      : translate({id: 'playground.datacenter.selected.summary', message: '{leaders} leaders · {partitions} partitions'}, {leaders: partitions.filter((part) => part.leader === inspect).length, partitions: node?.hosts.length ?? 0})}</span>
                <span><Translate id="playground.datacenter.selectedServer">Selected server</Translate></span>
              </div>
              <div className={styles.sceneBottom}>
                <div className={styles.modes}>
                  <button
                    aria-pressed={layer === 'traffic'}
                    onClick={() => setLayer('traffic')}
                  >
                    <Translate id="playground.datacenter.layer.traffic">Traffic</Translate>
                  </button>
                  <button
                    aria-pressed={layer === 'replication'}
                    onClick={() => setLayer('replication')}
                  >
                    <Translate id="playground.datacenter.layer.replication">Replication</Translate>
                  </button>
                </div>
                <div>
                  <button aria-label={translate({id: 'playground.datacenter.camera.rotateLeft', message: 'Rotate scene left'})} onClick={() => setRotation((r) => Math.max(-75, r - 15))}>↶</button>
                  <button aria-label={translate({id: 'playground.datacenter.camera.rotateRight', message: 'Rotate scene right'})} onClick={() => setRotation((r) => Math.min(30, r + 15))}>↷</button>
                  <button
                    aria-label={translate({id: 'playground.datacenter.camera.zoomOut', message: 'Zoom out'})}
                    onClick={() => setZoom((z) => Math.max(.8, z - .1))}
                  >
                    −
                  </button>
                  <button
                    aria-label={translate({id: 'playground.datacenter.camera.reset', message: 'Reset camera'})}
                    onClick={() => { setRotation(-30); setZoom(1); }}
                  >
                    ⌖
                  </button>
                  <button
                    aria-label={translate({id: 'playground.datacenter.camera.zoomIn', message: 'Zoom in'})}
                    onClick={() => setZoom((z) => Math.min(1.3, z + .1))}
                  >
                    +
                  </button>
                </div>
                <button aria-pressed={motionPaused} onClick={() => setMotionPaused((paused) => !paused)}>{motionPaused
                  ? translate({id: 'playground.datacenter.animation.resume', message: 'Resume animation'})
                  : translate({id: 'playground.datacenter.animation.pause', message: 'Pause animation'})}</button>
                <span><Translate id="playground.datacenter.scene.dragHint">Drag to orbit · Click a server to inspect</Translate></span>
              </div>
              <p className={styles.sceneNote}>
                {layer === 'traffic'
                  ? translate({id: 'playground.datacenter.scene.trafficNote', message: 'Paths illustrate client routing, not measured packets. Select a server to see its leaders and hosted partitions.'})
                  : translate({id: 'playground.datacenter.scene.replicationNote', message: 'Links connect nodes sharing committed replicas. Placement and leadership come from the servers.'})}
              </p>
            </section>
          </div>
            <aside className={styles.sidebar}>
              <section className={styles.panel}>
                <div className={styles.panelTitle}>
                  <h2><Translate id="playground.datacenter.controls.title">Cluster controls</Translate></h2>
                  <span className={styles.healthy}>WebAssembly</span>
                </div>
                {!cluster ? (
                  <button
                    className={styles.recover}
                    disabled={busy}
                    onClick={lab.start}
                  >
                    {busy
                      ? translate({id: 'playground.datacenter.controls.startingDataCenter', message: 'Starting data center…'})
                      : translate({id: 'playground.datacenter.retryStartup', message: 'Retry startup'})}
                  </button>
                ) : (
                  <>
                    <div className={styles.manual}>
                      <button
                        aria-label={translate({id: 'playground.datacenter.controls.removeNode', message: 'Remove one node'})}
                        disabled={!canResize || count <= MIN}
                        onClick={() => lab.resize(-1)}
                      >
                        −
                      </button>
                      <span>{translate({id: 'playground.datacenter.controls.serverCount', message: '{count} servers'}, {count})}</span>
                      <button
                        aria-label={translate({id: 'playground.datacenter.controls.addNode', message: 'Add one node'})}
                        aria-describedby={resizeBlockedByRecovery ? 'cluster-resize-notice' : undefined}
                        disabled={!canResize || count >= MAX}
                        onClick={() => lab.resize(1)}
                      >
                        +
                      </button>
                    </div>
                    {resizeBlockedByRecovery && <div id="cluster-resize-notice" className={styles.decision} role="status">
                      <strong><Translate id="playground.datacenter.controls.resizePaused">Adding servers is paused for safety.</Translate></strong>{' '}
                      {failed.length
                        ? translate({id: 'playground.datacenter.controls.resizePausedFailed', message: 'Restart unavailable servers and wait for them to rejoin. This playground requires every server to be healthy before changing cluster size.'})
                        : translate({id: 'playground.datacenter.controls.resizePausedJoining', message: 'Wait for all servers to finish joining or recovering before changing cluster size.'})}
                    </div>}
                    <p className={styles.note}>
                      <Translate id="playground.datacenter.controls.resizeNote">New servers join as learners and catch up. Removal asks CamusDB to drain the highest ordinal before stopping it.</Translate>
                    </p>
                    <div className={styles.toggle}>
                      <span><Translate id="playground.datacenter.controls.followDemand">Follow simulated demand</Translate></span>
                      <button
                        disabled={busy}
                        aria-pressed={auto}
                        onClick={() => setAuto(!auto)}
                      >
                        {auto
                          ? translate({id: 'playground.datacenter.controls.autoEnabled', message: 'Enabled'})
                          : translate({id: 'playground.datacenter.controls.autoManual', message: 'Manual'})}
                      </button>
                    </div>
                    {auto && (
                      <>
                        <label className={styles.sliderLabel} htmlFor="traffic">
                          <Translate id="playground.datacenter.controls.syntheticDemand">Synthetic demand</Translate>{' '}
                          <strong>{translate({id: 'playground.datacenter.controls.unitsPerSecond', message: '{traffic} units/s'}, {traffic: traffic.toLocaleString()})}</strong>
                        </label>
                        <input
                          id="traffic"
                          type="range"
                          min="2000"
                          max="48000"
                          step="1000"
                          value={traffic}
                          onChange={(e) => setTraffic(Number(e.target.value))}
                        />
                        <div className={styles.presets}>
                          {[
                            ['quiet', translate({id: 'playground.datacenter.controls.presetQuiet', message: 'Quiet'}), 6000],
                            ['steady', translate({id: 'playground.datacenter.controls.presetSteady', message: 'Steady'}), 16000],
                            ['spike', translate({id: 'playground.datacenter.controls.presetSpike', message: 'Traffic spike'}), 40000],
                          ].map(([key, name, value]) => (
                            <button
                              key={key}
                              onClick={() => setTraffic(value)}
                            >
                              {name}
                            </button>
                          ))}
                        </div>
                        <p className={styles.note}>
                          <Translate id="playground.datacenter.controls.demandNote">Synthetic demand only chooses the requested size (4–9 nodes, target 4,000 units/node). Every join and leave runs in the real engine. Wait: 4s up / 10s down, then engine convergence.</Translate>
                        </p>
                        <p className={styles.note}>
                          {translate({id: 'playground.datacenter.controls.recommended', message: 'Recommended: {count} nodes · stabilization {seconds}s'}, {count: desired, seconds: lab.streak})}
                        </p>
                      </>
                    )}
                  </>
                )}
                <div className={styles.decision} role="status">
                  {lab.message}
                </div>
                {lab.error && (
                  <p className={styles.danger} role="alert">
                    {lab.error}
                  </p>
                )}
                <p className={styles.note}>
                  <Translate id="playground.datacenter.controls.partitionNote">Eight placed data partitions · replication factor 3 · metadata replicated across the committed roster. Data resets on reload.</Translate>
                </p>
              </section>
              <section className={`${styles.panel} ${styles.selectedPanel}`} data-down={selectedDown || undefined} aria-label={translate({id: 'playground.datacenter.inspector.ariaLabel', message: 'Node inspector'})}>
                <div className={styles.panelTitle}>
                  <div>
                    <span className={styles.selectedBadge}><Translate id="playground.datacenter.selectedServer">Selected server</Translate></span>
                    <h2>{nodeName(inspect)}</h2>
                  </div>
                  <span
                    className={
                      failed.includes(inspect) ? styles.danger : styles.healthy
                    }
                  >
                    {node?.role ?? (busy
                      ? translate({id: 'playground.datacenter.inspector.starting', message: 'Starting'})
                      : translate({id: 'playground.datacenter.inspector.offline', message: 'Offline'}))}
                  </span>
                </div>
                <span className={styles.note}><Translate id="playground.datacenter.inspector.hint">Click another server in the scene to inspect it.</Translate></span>
                <span className={styles.note}><Translate id="playground.datacenter.inspector.reportedState">SERVER-REPORTED STATE</Translate></span>
                <dl>
                  <div>
                    <dt><Translate id="playground.datacenter.inspector.endpoint">Node / endpoint</Translate></dt>
                    <dd>
                      {inspect} / {node?.endpoint ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt><Translate id="playground.datacenter.inspector.localLayout">Local layout</Translate></dt>
                    <dd><Translate id="playground.datacenter.inspector.localLayoutValue">In-memory KV + Raft log</Translate></dd>
                  </div>
                  <div>
                    <dt><Translate id="playground.datacenter.inspector.metadataMembership">Metadata membership</Translate></dt>
                    <dd>
                      {translate({id: 'playground.datacenter.inspector.votersVersion', message: '{count} voters · v{version}'}, {count: cluster?.members.filter((m) => m.role === 'Voter').length ?? 0, version: cluster?.membershipVersion ?? 0})}
                    </dd>
                  </div>
                  <div>
                    <dt><Translate id="playground.datacenter.inspector.replicasHosted">Data replicas hosted</Translate></dt>
                    <dd>
                      {translate({id: 'playground.datacenter.inspector.hostedPartitions', message: '{hosted} / {total} partitions'}, {hosted: hosted.length, total: partitions.length})}
                    </dd>
                  </div>
                </dl>
                <div className={styles.partitionGrid}>
                  {partitions.map((p) => (
                    <span
                      key={p.id}
                      className={
                        p.replicas.includes(inspect)
                          ? p.leader === inspect
                            ? styles.leader
                            : styles.replica
                          : styles.absent
                      }
                      title={translate({id: 'playground.datacenter.inspector.partitionTitle', message: 'P{partition}: replicas {replicas}; leader {leader}'}, {partition: p.id, replicas: p.replicas.join(', '), leader: p.leader ?? translate({id: 'playground.datacenter.inspector.leaderUnavailable', message: 'unavailable'})})}
                    >
                      P{p.id}
                    </span>
                  ))}
                </div>
                <p className={styles.legend}>
                  <i /> <Translate id="playground.datacenter.inspector.legendLeader">Leader</Translate> <i /> <Translate id="playground.datacenter.inspector.legendFollower">Follower</Translate> <i /> <Translate id="playground.datacenter.inspector.legendAbsent">Not hosted</Translate>
                </p>
                <button
                  className={
                    `${styles.primaryAction} ${failed.includes(inspect) ? styles.recover : styles.fault}`
                  }
                  disabled={busy || !cluster}
                  onClick={() => lab.fault(inspect)}
                >
                  {failed.includes(inspect)
                    ? translate({id: 'playground.datacenter.inspector.restartNode', message: 'Restart node'})
                    : translate({id: 'playground.datacenter.inspector.simulateFailure', message: 'Simulate node failure'})}
                </button>
                <p className={styles.note}>
                  <Translate id="playground.datacenter.inspector.faultNote">Stop a node to exercise real failover. Restart brings back an empty server to recover from peers. Stopping a majority can make queries unavailable; restart servers or reset the data center.</Translate>
                </p>
              </section>
            </aside>
          <section className={styles.eventPanel} aria-label={translate({id: 'playground.datacenter.events.ariaLabel', message: 'Engine events'})}>
            <div className={styles.panelTitle}>
              <h2>
                <Translate id="playground.datacenter.events.title">Engine journal</Translate> <span> / <Translate id="playground.datacenter.events.live">LIVE</Translate></span>
              </h2>
              <button
                disabled={busy}
                onClick={() => {
                  lab.start();
                  setSelected(0);
                }}
              >
                <Translate id="playground.datacenter.events.reset">Reset data center</Translate>
              </button>
            </div>
            <div className={styles.events} role="log" aria-live="polite">
              {lab.events.length ? (
                lab.events.map((e, i) => (
                  <div key={e.id}>
                    <span>
                      {String(lab.events.length - i).padStart(2, '0')}
                    </span>
                    <span>{e.text}</span>
                  </div>
                ))
              ) : (
                <p>
                  <Translate id="playground.datacenter.events.empty">Membership, leadership, and placement changes appear here.</Translate>
                </p>
              )}
            </div>
          </section>
          <footer className={styles.footer}>
            <Translate id="playground.datacenter.footer.text">Real CamusDB + Raft · browser WebAssembly · in-memory transport. Animations illustrate topology, not measured packets.</Translate>{' '}
            <a href="https://github.com/camusdb/camusdb">
              <Translate id="playground.datacenter.footer.engineLink">Explore the engine ↗</Translate>
            </a>
          </footer>
    </div>
  );
}
