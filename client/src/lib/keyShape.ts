/**
 * Whether a text looks like a key, a part of one or the digest of one, by the forms Athena-Backend refuses
 * (assurance/records/no_key_kept.py). It is asked before a form is sent, so what was pasted by mistake stays in the
 * browser. It knows the common forms and can miss one: the form says so, and the backend looks again.
 */
const FORMS = "(?:[spr]k[-_]|gh[opsur]_|github_pat_|glpat-|xox[abeprs]-|hf_|npm_|AKIA|ASIA|AIza|eyJ)", CUT = "(?:\\.{3}|…|\\*{2,})";
const A_VALUE = new RegExp([
  "-----BEGIN", `(?<![A-Za-z0-9])${FORMS}(?=[A-Za-z_-]*[0-9])[A-Za-z0-9_-]{12,}`,
  "(?<![A-Za-z0-9])(?=[A-Za-z0-9+_=-]*[a-z])(?=[A-Za-z0-9+_=-]*[A-Z])(?=[A-Za-z0-9+_=-]*[0-9])[A-Za-z0-9+_=]{20,}",
  "(?<![A-Za-z0-9])[0-9a-fA-F]{32,}", `(?<![A-Za-z0-9])${FORMS}[A-Za-z0-9_-]{0,40}${CUT}`,
  `${CUT}(?=[A-Za-z]{0,12}[0-9])[A-Za-z0-9]{2,12}(?![A-Za-z0-9])`, "(?<![A-Za-z0-9])(?:md5|sha-?[0-9]{1,3}):[0-9a-fA-F]{4,}",
].join("|"));

export const looksLikeAKey = (words: string): boolean => A_VALUE.test(words);
