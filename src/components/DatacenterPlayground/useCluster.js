import {useEffect, useRef, useState} from 'react';
import {translate} from '@docusaurus/Translate';
import {loadEngine} from '../CamusPlayground/runtime';
import {defaultSeedScript} from '../CamusPlayground';
import {recommendation} from './model';

export default function useCluster(active) {
  const [cluster, setCluster] = useState(null);
  const [busy, setBusy] = useState(true);
  const [startup, setStartup] = useState('loading');
  const [download, setDownload] = useState(null);
  const [message, setMessage] = useState(() =>
    translate({id: 'playground.datacenter.message.initial', message: 'Starting four real CamusDB servers in this tab…'}),
  );
  const [error, setError] = useState('');
  const [events, setEvents] = useState([]);
  const [auto, setAuto] = useState(false);
  const [traffic, setTraffic] = useState(14000);
  const [streak, setStreak] = useState(0);
  const api = useRef(null);
  const lock = useRef(false);
  const pendingPoll = useRef(null);
  const mounted = useRef(true);
  const previous = useRef(null);
  const nextEvent = useRef(0);
  const stabilization = useRef({direction: 0, ticks: 0});
  const [sql, setSql] = useState('SHOW DATABASES;');
  const [results, setResults] = useState([]);
  const [joiningNode, setJoiningNode] = useState(null);
  function log(text) {
    if (mounted.current)
      setEvents((old) =>
        [{id: ++nextEvent.current, text}, ...old].slice(0, 40),
      );
  }
  function accept(next) {
    if (!mounted.current) return;
    const old = previous.current;
    if (old) {
      if (old.membershipVersion !== next.membershipVersion)
        log(
          translate(
            {id: 'playground.datacenter.event.roster', message: 'Committed roster v{version}: {members}'},
            {version: next.membershipVersion, members: next.members.map((m) => `${m.endpoint} ${m.role}`).join(' · ')},
          ),
        );
      for (let p = 0; p < next.partitionCount; p++) {
        const leaders = (status) =>
          status.nodes
            .filter((n) => n.running && n.leads.includes(p))
            .map((n) => n.index)
            .join(',');
        if (leaders(old) !== leaders(next))
          log(
            translate(
              {id: 'playground.datacenter.event.leaderClaims', message: 'P{partition} leader claims → {leaders}'},
              {partition: p, leaders: leaders(next) || translate({id: 'playground.datacenter.event.electing', message: 'electing'})},
            ),
          );
      }
      for (const part of next.partitions || []) {
        const before = old.partitions?.find((p) => p.id === part.id);
        if (
          before &&
          JSON.stringify(before.replicas) !== JSON.stringify(part.replicas)
        )
          log(
            translate(
              {id: 'playground.datacenter.event.placement', message: 'P{partition} placement → {replicas}'},
              {partition: part.id, replicas: part.replicas.map((r) => `${r.index}:${r.role}`).join(', ')},
            ),
          );
      }
    }
    previous.current = next;
    setCluster(next);
  }
  async function action(text, work, isStartup = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMessage(text);
    try {
      await pendingPoll.current;
      await work();
      if (mounted.current)
        setMessage(
          translate({id: 'playground.datacenter.message.refreshed', message: 'Server state refreshed. CamusDB handles elections and placement.'}),
        );
    } catch (err) {
      if (mounted.current) {
        setError(err.message);
        if (isStartup) setStartup('error');
        log(err.message);
      }
      // A timeout may follow a committed membership change. Read the engine instead of
      // rolling the UI back to an invented topology.
      if (api.current)
        try {
          accept(JSON.parse(await api.current.ClusterStatusAsync()));
        } catch {}
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function start() {
    return action(
      translate({id: 'playground.datacenter.message.loading', message: 'Loading WebAssembly and starting four placed nodes…'}),
      async () => {
        setStartup('loading');
        setDownload(null);
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        api.current = await loadEngine((loaded, total) => {
          if (mounted.current) {
            setDownload({loaded, total});
            setMessage(
              translate(
                {id: 'playground.datacenter.message.downloading', message: 'Downloading WebAssembly · {loaded}/{total} resources'},
                {loaded, total},
              ),
            );
          }
        });
        if (!mounted.current) return;
        previous.current = null;
        setCluster(null);
        setResults([]);
        setAuto(false);
        setStartup('starting');
        setMessage(translate({id: 'playground.datacenter.message.starting', message: 'Starting four servers and electing partition leaders…'}));
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        accept(JSON.parse(await api.current.StartElasticClusterAsync(4)));
        if (mounted.current) {
          setStartup('seeding');
          setMessage(translate({id: 'playground.datacenter.message.seeding', message: 'Loading the sample books and authors…'}));
        }
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        const seeded = JSON.parse(await api.current.ExecuteOnNodeAsync(0, defaultSeedScript, 'playground'));
        const failure = seeded.find((outcome) => !outcome.ok);
        if (failure)
          throw new Error(
            translate(
              {id: 'playground.datacenter.message.seedFailed', message: 'Sample library could not load: {error}'},
              {error: failure.message},
            ),
          );
        const seededStatus = JSON.parse(await api.current.ClusterStatusAsync());
        // A server reads the database catalog when it first opens the database, and that read needs
        // the catalog's partition. Open it on every server now, so a later failure cannot block it.
        for (const node of seededStatus.nodes)
          await api.current.ExecuteOnNodeAsync(node.index, 'SELECT 1;', 'playground');
        accept(seededStatus);
        log(
          translate({id: 'playground.datacenter.event.started', message: 'Four real nodes started · eight data partitions · replication factor 3'}),
        );
        if (mounted.current) setStartup('ready');
      },
      true,
    );
  }
  function resize(direction) {
    return action(
      direction > 0
        ? translate({id: 'playground.datacenter.message.joining', message: 'Joining a new server as a learner; waiting for voter promotion…'})
        : translate({id: 'playground.datacenter.message.draining', message: 'Draining the highest ordinal and committing its removal…'}),
      async () => {
        // Check the latest snapshot after any pending status poll completes.
        if (!previous.current?.nodes.length || previous.current.nodes.some((node) => !node.running || node.role !== 'Voter')) {
          throw new Error(
            translate({id: 'playground.datacenter.message.resizeBlocked', message: 'Restart unavailable servers and wait for them to rejoin before changing cluster size.'}),
          );
        }
        if (direction > 0) {
          setJoiningNode(previous.current.nodes.length);
          // Paint the pending server before the engine begins its join operation.
          await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
        }
        try {
          accept(
            JSON.parse(
              await api.current[
                direction > 0 ? 'AddClusterNodeAsync' : 'RemoveClusterNodeAsync'
              ](),
            ),
          );
          log(
            direction > 0
              ? translate({id: 'playground.datacenter.event.joined', message: 'New server joined and promoted to voter'})
              : translate({id: 'playground.datacenter.event.removed', message: 'Node drained and removed from the committed roster'}),
          );
          stabilization.current = {direction: 0, ticks: 0};
          setStreak(0);
        } finally {
          if (mounted.current) setJoiningNode(null);
        }
      },
    );
  }
  function fault(id) {
    return action(translate({id: 'playground.datacenter.message.changingAvailability', message: 'Changing node availability…'}), async () => {
      const restarting = !cluster.nodes[id].running;
      if (restarting) {
        setJoiningNode(id);
        // Paint the starting server before the engine begins its restart.
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      }
      try {
        accept(
          JSON.parse(
            await api.current[restarting ? 'StartNodeAsync' : 'StopNodeAsync'](
              id,
            ),
          ),
        );
        log(
          restarting
            ? translate({id: 'playground.datacenter.event.restarted', message: '{node} restarted empty; server catches up from peers'}, {node: `camusdb-${id}`})
            : translate({id: 'playground.datacenter.event.stopped', message: '{node} stopped'}, {node: `camusdb-${id}`}),
        );
      } finally {
        if (mounted.current) setJoiningNode(null);
      }
    });
  }
  // The engine names servers by endpoint. The page names them by rack label.
  function withServerNames(text) {
    return (previous.current?.nodes ?? []).reduce(
      (named, node) => named.replaceAll(node.endpoint, `camusdb-${node.index}`),
      text ?? '',
    );
  }
  function query(id) {
    return action(translate({id: 'playground.datacenter.message.running', message: 'Running SQL through {node}…'}, {node: `camusdb-${id}`}), async () => {
      const outcomes = JSON.parse(
        await api.current.ExecuteOnNodeAsync(id, sql, 'playground'),
      );
      if (mounted.current)
        setResults(
          outcomes.map((outcome) => ({
            ...outcome,
            servedBy: id,
            ...(outcome.ok ? {} : {message: withServerNames(outcome.message)}),
          })),
        );
      log(
        outcomes.some((o) => !o.ok)
          ? translate({id: 'playground.datacenter.event.sqlError', message: '{node} returned a SQL error'}, {node: `camusdb-${id}`})
          : translate({id: 'playground.datacenter.event.queryResults', message: '{node} returned query results'}, {node: `camusdb-${id}`}),
      );
      accept(JSON.parse(await api.current.ClusterStatusAsync()));
    });
  }
  async function stop() {
    if (lock.current) return false;
    await action(translate({id: 'playground.datacenter.message.stopping', message: 'Stopping the data center servers…'}), async () => {
      if (api.current) await api.current.StopClusterAsync();
      previous.current = null;
      setCluster(null);
      setAuto(false);
      setResults([]);
    });
    return true;
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      api.current?.StopClusterAsync().catch(() => {});
    };
  }, []);
  // Start once on entry.
  // Failed starts remain visible for an explicit retry instead of looping downloads.
  useEffect(() => {
    if (active) start();
  }, [active]);
  useEffect(() => {
    if (!active || !cluster) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      if (lock.current || pendingPoll.current) return;
      pendingPoll.current = (async () => {
        try {
          const next = JSON.parse(await api.current.ClusterStatusAsync());
          if (!cancelled) accept(next);
        } catch (err) {
          if (!cancelled && mounted.current) setError(err.message);
        }
      })();
      await pendingPoll.current;
      pendingPoll.current = null;
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, !!cluster]);
  useEffect(() => {
    stabilization.current = {direction: 0, ticks: 0};
    setStreak(0);
    if (!active || !auto || !cluster || busy) return;
    const timer = setInterval(() => {
      const currentCluster = previous.current;
      if (!currentCluster) return;
      const healthy = currentCluster.nodes.every(
        (n) => n.running && n.role === 'Voter',
      );
      const target = recommendation(currentCluster.nodes.length, traffic);
      const direction = healthy
        ? Math.sign(target - currentCluster.nodes.length)
        : 0;
      const current = stabilization.current;
      current.ticks = direction
        ? direction === current.direction
          ? current.ticks + 1
          : 1
        : 0;
      current.direction = direction;
      setStreak(current.ticks);
      if (direction && current.ticks >= (direction > 0 ? 4 : 10))
        resize(direction);
    }, 1000);
    return () => clearInterval(timer);
  }, [active, auto, traffic, cluster?.nodes.length, busy]);
  return {
    cluster,
    startup,
    download,
    busy,
    message,
    error,
    events,
    auto,
    setAuto,
    traffic,
    setTraffic,
    streak,
    start,
    resize,
    fault,
    query,
    stop,
    sql,
    setSql,
    results,
    joiningNode,
  };
}
