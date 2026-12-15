// Thin wrapper over fetch for the lilyqoo API. Errors carry the server's message and per-field errors.
export async function api(path, { method = 'GET', json, form } = {}) {
  const init = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' };
  if (json !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(json); }
  if (form) init.body = form;
  let res;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw Object.assign(new Error('Couldn’t reach lilyqoo. Check your connection.'), { status: 0 });
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status, fields: data?.fields });
  }
  return data;
}

// Shared, cached app state.
export const store = {
  user: null,
  catalog: null,
  verificationRequired: false,
  async loadUser() {
    const me = await api('/auth/me');
    this.user = me.user;
    this.verificationRequired = me.verificationRequired;
    return this.user;
  },
  async loadCatalog(force = false) {
    if (!this.catalog || force) this.catalog = await api('/catalog');
    return this.catalog;
  },
  // Signed in, but still has to confirm their email before posting or replying.
  get needsVerification() {
    return Boolean(this.user && !this.user.emailVerified && this.verificationRequired);
  },
  stateOf(college) {
    return this.catalog?.colleges.find((c) => c.name === college)?.state ?? null;
  }
};
