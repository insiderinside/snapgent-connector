// Guards the Arena send path (report 2026-12-03): "kadang response-nya tidak
// terkirim, harus klik Send manual".
//
// Root causes pinned by this suite:
//  1. sendButton() used to require offsetParent !== null, which is null for a
//     position:fixed / transformed composer bar -> the click path silently did
//     nothing and only a manual click got the message out.
//  2. the button scan was page-wide and matched any aria-label containing
//     "send" (e.g. "Send feedback"), so the wrong control could be clicked.
//  3. a synthetic Enter with no confirmation could leave the composer filled
//     while typeAndSend reported nothing landed.
//  4. no native form.submit fallback existed for layouts with no reachable
//     submit button.
//
// Source-level assertions on purpose (providers are browser IIFEs that need the
// live page); the regex cases below are evaluated for real.
// Run: node test-arena-send.js
const fs = require("fs");

const src = fs.readFileSync(__dirname + "/providers/arena.js", "utf8");

let pass = 0;
let fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log("PASS  " + name); }
  else { fail++; console.log("FAIL  " + name); }
}

// ── 1. Visibility no longer depends on offsetParent alone ─────────────────
ok("send button visibility falls back to a positive box",
  /const isVisible = \(b\) => \{[\s\S]*?getBoundingClientRect\(\)[\s\S]*?r\.width > 0 && r\.height > 0[\s\S]*?\}/.test(src));
ok("sendButton() uses isVisible",
  /const pick = \(root\) =>[\s\S]*?isVisible\(b\)/.test(src));

// ── 2. The scan is scoped to the composer, not the whole page ────────────
ok("sendButton() prefers the editor's own form/parent scope",
  /const scope = \(ed && \(ed\.closest\("form"\) \|\| ed\.parentElement\)\) \|\| document/.test(src));
ok("page-wide scan is only the last-resort fallback",
  /return pick\(scope\) \|\| \(scope === document \? null : pick\(document\)\)/.test(src));

// ── 3. Anchored send label (no "Send feedback" hijack) ───────────────────
const m = src.match(/sendAria: (\/.*?\/i),/);
ok("sendAria regex is present", !!m);
if (m) {
  // eslint-disable-next-line no-eval
  const re = eval(m[1]);
  ok("matches 'Send message'", re.test("Send message"));
  ok("matches 'Send'", re.test("Send"));
  ok("matches 'Kirim'", re.test("Kirim"));
  ok("matches 'Envoyer'", re.test("Envoyer"));
  ok("rejects 'Send feedback'", !re.test("Send feedback"));
  ok("rejects 'Send invite'", !re.test("Send invite"));
  ok("rejects 'Send email'", !re.test("Send email"));
}

// ── 4. A click is a real pointer sequence, not just .click() ─────────────
ok("clickLikeUser dispatches pointer events",
  /\["pointerdown", "mousedown", "pointerup", "mouseup"\]/.test(src));
ok("clickLikeUser still ends in a native click",
  /b\.dispatchEvent\(new Ctor\(t, init\)\);[\s\S]*?b\.click\(\)/.test(src));

// ── 5. Enter + requestSubmit fallbacks ───────────────────────────────────
ok("Enter fallback dispatches keydown/keypress/keyup",
  /dispatchEvent\(new KeyboardEvent\("keydown", o\)\)[\s\S]*?dispatchEvent\(new KeyboardEvent\("keypress", o\)\)[\s\S]*?dispatchEvent\(new KeyboardEvent\("keyup", o\)\)/.test(src));
ok("form.requestSubmit() is the last-resort submit",
  /typeof form\.requestSubmit === "function"[\s\S]*?form\.requestSubmit\(\)/.test(src));

// ── 6. Send is confirmed, and by more than an empty editor ───────────────
ok("sendAccepted() treats Stop-button mount as accepted",
  /const sendAccepted = \(\) =>[\s\S]*?stopButton\(\)/.test(src));
ok("sendAccepted() treats a new assistant turn as accepted",
  /const sendAccepted = \(\) =>[\s\S]*?assistantCount\(\) > turnsBefore/.test(src));
ok("retry budget is at least 10 attempts",
  /for \(let i = 0; i < 10 && !sent; i\+\+\)/.test(src));
ok("each attempt is logged with its method",
  /diag\("arena\.tas\.attempt", \{ i, how, sent/.test(src));
ok("disabled role=button state (data-disabled) is respected",
  /b\.getAttribute\("data-disabled"\) !== "true"/.test(src));

// ── 7. A/B comparison is dismissed with the skip control ────────────────
// Report 2026-12-03: "kalau ada 2 response suruh milih A atau B, auto klik
// lewati". Skip is clicked first; committing A stays the fallback because a
// throttled skip returns "Failed to skip battle".
let skipRe = null;
try { skipRe = eval(src.match(/const SKIP_RE = (\/[^\n]*?\/i);/)[1]); } catch {}
ok("SKIP_RE is defined", !!skipRe);
ok("SKIP_RE matches 'Lewati'", !!skipRe && skipRe.test("Lewati"));
ok("SKIP_RE matches 'Ignorer'", !!skipRe && skipRe.test("Ignorer"));
ok("SKIP_RE matches 'Skip'", !!skipRe && skipRe.test("Skip"));
ok("SKIP_RE rejects a longer unrelated label", !!skipRe && !skipRe.test("Ignorer la visite"));
ok("resolveBattle prefers skip then falls back to committing A",
  src.includes("const target = skip && _skipClicks < MAX_SKIPS_PER_BATTLE ? skip : commitA;"));
ok("skip retries are capped", src.includes("const MAX_SKIPS_PER_BATTLE = 2;"));
ok("skip is searched on the battle bar, not page-wide",
  src.includes("let scope = barOf(commitA);") && src.includes("if (btns.length > 12) break;"));
ok("the battle bar is found by its vote buttons, not by copy",
  src.includes('const VOTE_BTN = \'button[data-perf-target="vote"]\';') && src.includes("function barOf(btn)"));
ok("skip never targets one of the two candidates",
  src.includes("if (b.matches && b.matches(VOTE_BTN)) continue;"));

let contARe = null;
try { contARe = eval(src.match(/const CONT_A_RE = (\/[^\n]*?\/i);/)[1]); } catch {}
ok("CONT_A_RE is defined", !!contARe);
ok("CONT_A_RE matches the id-ID bar 'Lanjutkan dengan A'", !!contARe && contARe.test("Lanjutkan dengan A"));
ok("CONT_A_RE matches the legacy 'Continuer avec A'", !!contARe && contARe.test("Continuer avec A"));
ok("CONT_A_RE does not match candidate B", !!contARe && !contARe.test("Lanjutkan dengan B"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
