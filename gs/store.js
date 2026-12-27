// Les données d'un compte : une copie sur l'appareil (l'application marche sans connexion)
// et leur synchronisation avec le serveur, sans que deux appareils s'écrasent.
import { emptyData, normalize, merge } from "./model.js";

const OLD = "gs-data"; // saisi avant l'ajout de la connexion
const OLD_ACCOUNT = "gs-compte-"; // saisi avec l'ancien compte, partagé avec T3AZILA : jamais reçu par un serveur
export const cacheKey = (uid) => `ms-compte-${uid}`;
// ce que cet appareil garde d'avant le compte « Mon salaire »
export const oldCopies = () => Object.keys(localStorage)
  .filter((k) => k === OLD || (k.startsWith(OLD_ACCOUNT) && !k.includes("-illisible-")));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clean = (d) => normalize(JSON.parse(JSON.stringify(d))); // copie indépendante

function read(key) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try { return JSON.parse(raw); }
  catch {
    localStorage.setItem(`${key}-illisible-${Date.now()}`, raw);
    return null;
  }
}

// onChange() : quelque chose à réafficher ; onError() : l'appareil refuse d'enregistrer
export function openStore(account, uid, { onChange, onError }) {
  const key = cacheKey(uid);
  let data = emptyData();
  let base = null; // dernière version connue du serveur (null : jamais synchronisé)
  let problem = ""; // "denied" (règles non publiées) ou "error"
  let loaded = false;
  let closed = false;
  let stop = null; // écoute du serveur
  let busy = false;

  function persist() {
    try { localStorage.setItem(key, JSON.stringify({ data, base })); return true; }
    catch { onError(); return false; }
  }
  function reload() {
    const cache = read(key);
    if (!cache) return false;
    try {
      data = normalize(cache.data);
      base = cache.base ? normalize(cache.base) : null;
      return true;
    } catch { return false; }
  }

  loaded = reload();
  // repris dans ce compte, qui l'enverra au serveur ; l'ancienne copie n'est effacée qu'une fois réécrite
  for (const oldKey of oldCopies()) {
    const old = read(oldKey);
    if (!old) continue;
    try {
      // « gs-data » est le contenu lui-même, une copie de compte le range sous « data »
      data = clean(merge(emptyData(), normalize(oldKey === OLD ? old : old.data), data));
      if (persist()) localStorage.removeItem(oldKey);
      loaded = true;
    } catch { /* fichier d'une autre forme : on le laisse où il est */ }
  }

  // ce que le serveur dit, plus ce que cet appareil a changé depuis `from`
  function apply(from, remote) {
    data = clean(merge(from, clean(data), remote));
    base = remote;
    persist();
  }
  function failed(error) {
    const before = loaded ? problem : null;
    // "unavailable" : pas de connexion, l'envoi reste simplement en attente
    problem = error?.code === "permission-denied" ? "denied" : error?.code === "unavailable" ? "" : "error";
    loaded = true;
    if (problem !== before) onChange(); // un nouvel essai raté ne change rien à l'écran
  }

  function listen() {
    if (closed || stop) return;
    stop = account.watch(uid, (json) => {
      if (closed) return;
      try {
        if (json === null) base = emptyData(); // rien sur le serveur : on y enverra ce qu'on a
        else apply(base ?? emptyData(), normalize(JSON.parse(json)));
      } catch { return failed(); }
      problem = "";
      loaded = true;
      persist();
      onChange();
      if (!same(clean(data), base)) sync();
    }, (error) => {
      stop = null; // l'écoute s'arrête après une erreur : retry() la relance
      if (!closed) failed(error);
    });
  }

  async function sync() {
    if (closed || busy) return;
    busy = true;
    const sent = clean(data);
    const known = base ?? emptyData();
    let done = false;
    try {
      const json = await account.update(uid, (server) =>
        JSON.stringify(server === null ? sent : clean(merge(known, sent, normalize(JSON.parse(server))))));
      if (!closed) {
        apply(sent, normalize(JSON.parse(json)));
        problem = "";
        done = true;
        listen();
        onChange();
      }
    } catch (error) {
      if (!closed) failed(error);
    }
    busy = false;
    if (done && !same(clean(data), base)) sync(); // changements faits pendant l'envoi
  }

  return {
    start: listen,
    get data() { return data; },
    set data(next) { data = next; },
    get loaded() { return loaded; },
    get live() { return Boolean(stop); }, // le serveur prévient cet appareil de chaque changement
    // "ok", "pending", "denied" ou "error"
    get status() { return problem || (base && same(clean(data), base) ? "ok" : "pending"); },
    showAnyway() { loaded = true; },
    reload,
    commit() {
      const saved = persist();
      sync();
      return saved;
    },
    retry() {
      listen();
      if (!base || !same(clean(data), base)) sync();
    },
    // à la déconnexion : la copie de l'appareil n'est effacée que si le serveur a tout reçu
    close() {
      if (closed) return;
      closed = true;
      stop?.();
      if (base && same(clean(data), base)) localStorage.removeItem(key);
    },
  };
}
