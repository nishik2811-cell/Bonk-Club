// What the visit counter may see of an address: which kind of page, never whose, and never what's after the "?" (sign-in and reset links carry a secret there).
export const plainPage = (url: string) => { const u = new URL(url); return u.origin + u.pathname.replace(/^\/(u|g)\/.*/, "/$1"); };
