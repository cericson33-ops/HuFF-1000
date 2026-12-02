// Liten koppling mot HuFF Parlay 149 (Supabase) utan extra paket.
// Adressen och den publika nyckeln är avsedda att ligga i appen.
// Det är säkerhetsreglerna i databasen som skyddar uppgifterna.
// Lägg ALDRIG in nyckeln som heter "secret" eller "service_role" här.
const URL = "https://wiricjyzmygyagmwmpjr.supabase.co";
const KEY = "sb_publishable_cMsAyRVDuDvClZCOWLHGOg_s81HtkbV";
const STORE = "huff1000:parlay-session";
const TEAM_KEY = "huff1000:url-team";

// Plattformen öppnar appen med ?lag=<id>&ald=<åldersgrupp>. Det läses här när appen startar:
// åldersgruppen läggs som senaste val (som appen redan läser in) och laget sparas så att det hamnar först i lagväljaren.
(function readPlatformLink() {
  try {
    const q = new URLSearchParams(window.location.search);
    const lag = q.get("lag");
    if (lag) localStorage.setItem(TEAM_KEY, lag);
    const n = parseInt(q.get("ald"), 10);
    if (n) {
      const ageId = n <= 7 ? "6-7" : n <= 9 ? "8-9" : "10";
      let v = {};
      try {
        v = JSON.parse(localStorage.getItem("huff1000:last-selection") || "{}") || {};
      } catch (e) {
        v = {};
      }
      v.ageId = ageId;
      localStorage.setItem("huff1000:last-selection", JSON.stringify(v));
    }
  } catch (e) {
    // ingen länk från plattformen
  }
})();

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORE) || "null");
  } catch (e) {
    return null;
  }
}

function save(s) {
  try {
    if (s) localStorage.setItem(STORE, JSON.stringify(s));
    else localStorage.removeItem(STORE);
  } catch (e) {
    // ignorera lagringsfel
  }
}

async function authRequest(grant, body) {
  const r = await fetch(`${URL}/auth/v1/token?grant_type=${grant}`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.msg || "Inloggningen misslyckades");
  const s = {
    access_token: j.access_token,
    refresh_token: j.refresh_token,
    expires_at: Date.now() + (j.expires_in - 60) * 1000,
    user_id: j.user.id,
    email: j.user.email,
  };
  save(s);
  return s;
}

export const signIn = (email, password) => authRequest("password", { email, password });

export function signOut() {
  save(null);
}

export function currentUser() {
  const s = load();
  return s ? { id: s.user_id, email: s.email } : null;
}

// Ger en giltig session, och förnyar den om den har gått ut.
async function session() {
  let s = load();
  if (!s) throw new Error("Du är inte inloggad.");
  if (Date.now() > s.expires_at) {
    try {
      s = await authRequest("refresh_token", { refresh_token: s.refresh_token });
    } catch (e) {
      save(null);
      throw new Error("Inloggningen har gått ut. Logga in igen.");
    }
  }
  return s;
}

async function rest(path, options = {}) {
  const s = await session();
  const r = await fetch(`${URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${s.access_token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!r.ok) {
    let msg = "";
    try {
      msg = (await r.json()).message;
    } catch (e) {
      // ingen text i svaret
    }
    throw new Error(msg || `Något gick fel (${r.status})`);
  }
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

// Lagen som den inloggade tränaren tillhör.
export async function myTeams() {
  const s = await session();
  const rows = await rest(`team_members?select=teams(id,name,archived)&user_id=eq.${s.user_id}`);
  const teams = (rows || []).map((r) => r.teams).filter((t) => t && !t.archived);
  let wanted = null;
  try {
    wanted = localStorage.getItem(TEAM_KEY);
  } catch (e) {
    // ingen sparad
  }
  // Laget från plattformens länk först, så att det är förvalt när passet skickas in.
  return wanted ? [...teams.filter((t) => t.id === wanted), ...teams.filter((t) => t.id !== wanted)] : teams;
}

// Sparar ett träningspass som inskick i plattformens inkorg.
export async function submitSession({ teamId, title, theme, sessionDate, payload }) {
  const s = await session();
  await rest("submissions", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      team_id: teamId,
      author_id: s.user_id,
      kind: "training",
      title,
      theme,
      session_date: sessionDate,
      source_app: "HuFF-1000",
      payload,
    }),
  });
}
