// Who is signed in (asked once per page load), and the site's sign-in address that names this page.
let asked = null;

/** The signed-in member {_id, username, ...} or null. */
export function currentMember() {
  asked ||= fetch('/api/auth/me', { credentials: 'include' })
    .then((res) => (res.ok ? res.json() : {}))
    .then((data) => data.user || null)
    .catch(() => { asked = null; return null; });
  return asked;
}

export const signInHref = () => `/login.html?redirect=${encodeURIComponent(location.pathname + location.hash)}`;
